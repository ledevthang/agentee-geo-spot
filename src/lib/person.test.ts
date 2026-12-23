import test from 'node:test';
import { googleModeFailure, normalizeMarket } from './googleAiMode.ts';
import assert from 'node:assert/strict';
import type { AIResponseRecord, AuditRunConfig, AuditQuestion } from '../types/audit';
import { personAnalysis, personQuestions, personScope, personalPlan, personalScore } from './person.ts';
import { computeAuditScores } from './scoring.ts';
import {
  buildCollectionQueryPrompt,
  buildDeterministicFallbackAnalysis,
} from '../../server/aiHelpers.ts';
import {
  enrichPerson,
  pageProfile,
  updateFields,
  inspectPersonHtml,
  parseProfile,
} from '../../server/person.ts';
import { brandProgressHistory, groupAuditsByBrand, type AuditListItem } from './brands.ts';
import { profileUrlKey, savedProfiles } from './savedProfiles.ts';

const c: AuditRunConfig = {
  entity_type: 'person',
  brand_name: 'Nguyễn Văn An',
  brand_aliases: ['Alex Nguyen'],
  market: 'Việt Nam',
  industry: 'AI, chuyển đổi số',
  competitors: ['Trần Bình'],
  person_profile: { role: 'CEO', organization: 'Alpha Group', profiles: ['https://example.org/alex'] },
  website_url: '',
  question_count: 25,
  platforms: ['claude'],
  repeat_count: 1,
  max_crawl_pages: 0,
};
const questions = personQuestions(c);
test('Reusable profiles preserve all ten inputs, keep distinct versions and exclude unrelated sessions', () => {
  const config = {
    ...c,
    website_url: 'https://www.example.org/an/',
    market: 'Việt Name',
    person_profile: { ...c.person_profile!, audience: 'SME', positioning: 'Cố vấn AI' },
  };
  const audit: AuditListItem = {
    id: 'older',
    config,
    status: 'partial',
    created_at: '2026-12-10',
    technical_score: null,
    geo_total: null,
    visibility_score: null,
  };
  const profiles = savedProfiles([
    audit,
    { ...audit, id: 'recent', created_at: '2026-12-20' },
    { ...audit, id: 'variant', config: { ...config, industry: 'Marketing' } },
    { ...audit, id: 'sample', is_sample: true, created_at: '2026-12-22' },
    { ...audit, id: 'other', config: { ...config, entity_type: 'business', market: 'Asia' } },
    { ...audit, id: 'pending', status: 'crawling', config: { ...config, market: 'Europe' } },
  ]);
  assert.deepEqual(
    profiles.map((p) => p.id),
    ['recent', 'variant'],
  );
  assert.deepEqual(profiles[0].fields, {
    name: c.brand_name,
    market: 'Việt Nam',
    industry: c.industry,
    role: 'CEO',
    organization: 'Alpha Group',
    aliases: 'Alex Nguyen',
    audience: 'SME',
    positioning: 'Cố vấn AI',
    profiles: 'https://example.org/alex',
    peers: 'Trần Bình',
  });
  assert.equal(profiles[0].key, profileUrlKey('example.org/an'));
  assert.notEqual(profiles[0].key, profileUrlKey('example.org/binh'));
  assert.notEqual(profileUrlKey('example.org/?id=1'), profileUrlKey('example.org/?id=2'));
  profiles[0].fields.name = 'Edited';
  assert.equal(config.brand_name, c.brand_name);
  assert.equal(config.market, 'Việt Name');
  const unknown = {
    ...config,
    brand_name: 'example.org',
    person_profile: { role: '', missing: ['name'] },
  };
  assert.equal(savedProfiles([{ ...audit, config: unknown }])[0].fields.name, '');
});
test('Vietnam market aliases and legacy Google Mode validation failures', async () => {
  const config = await updateFields(c, { market: 'Việt Name' });
  assert.equal(config.market, 'Việt Nam');
  assert.ok(personQuestions(config).some((q) => q.text.includes('tại Việt Nam?')));
  assert.equal(normalizeMarket('Viet Nam – English'), 'Việt Nam – English');
  assert.equal(normalizeMarket('Vietnam – English'), 'Vietnam – English');
  assert.equal(normalizeMarket('Singapore'), 'Singapore');
  const error = {
    platform: 'google_ai_mode',
    status: 'error',
    error_message: 'DataForSEO lỗi 40501',
  } as AIResponseRecord;
  const legacy = {
    config: { ...c, market: 'Việt Name' },
    status: 'partial' as const,
    responses: [error],
  };
  assert.match(googleModeFailure(legacy)!, /40501.*Việt Nam/);
  assert.equal(googleModeFailure({ ...legacy, status: 'done' }), undefined);
  assert.equal(
    googleModeFailure({ ...legacy, responses: [{ ...error, status: 'missing_key' }] }),
    undefined,
  );
});
function response(
  q: AuditQuestion,
  text = 'Nguyen Van An là CEO tại Alpha Group, chuyên về AI.',
  identity = 'match',
) {
  const r = {
    id: q.id,
    question_id: q.id,
    run_index: 1,
    platform: 'claude',
    status: 'success',
    raw_response: text,
    citations: [
      { url: 'https://example.org/alex', title: 'Hồ sơ', domain: 'example.org', is_brand_domain: false },
    ],
  } as AIResponseRecord;
  const a = buildDeterministicFallbackAnalysis({ responseRecord: r, config: c });
  r.analysis = personAnalysis(
    c,
    r,
    { ...a, brand_mentioned: true, recommendation_strength: 3 },
    { identity },
  );
  return r;
}

test('Person profile does not require a domain and cannot self-verify', async () => {
  const profile = await parseProfile({ ...c, person_profile: { role: 'CEO' } });
  assert.equal(profile.verified, false);
  assert.equal((await parseProfile({ website_url: 'https://example.org' })).role, '');
  await assert.rejects(
    parseProfile({ ...c, person_profile: { role: 'CEO', profiles: ['http://127.0.0.1/'] } }),
  );
});
test('Person question quotas and unbiased discovery prompts', () => {
  for (const count of [10, 25, 50]) {
    const set = personQuestions({ ...c, question_count: count });
    assert.equal(new Set(set.map((q) => q.text)).size, count);
    assert.ok(set.every((q) => q.approved));
  }
  assert.deepEqual(
    ['identity', 'expertise', 'discovery', 'recommendation', 'comparison', 'evidence'].map(
      (g) => questions.filter((q) => q.person_group === g).length,
    ),
    [4, 4, 6, 5, 3, 3],
  );
  for (const q of questions.filter((q) => !q.has_brand_name)) {
    const prompt = buildCollectionQueryPrompt(q, c.market, { person: true, brandName: c.brand_name });
    assert.doesNotMatch(prompt, /Nguyễn Văn An|Alex Nguyen|Alpha Group|Top 10 công ty/i);
  }
  for (const term of ['Nguyen Van An', 'Alex Nguyen', 'Alpha Group', 'https://example.org/alex']) {
    assert.deepEqual(personScope(c, 'Ai tại ' + term + '?', 'category').flags, ['brand_leak']);
  }
  assert.deepEqual(personScope(c, 'CEO Alpha Group', 'brand').flags, ['missing_brand']);
});
test('Name collisions, unsupported claims, role changes, alias and company-only mentions', () => {
  for (const [text, verdict, expected] of [
    ['Alpha Group chuyên về AI', 'match', 'absent'],
    ['Nguyễn Văn An là ca sĩ', 'conflict', 'conflict'],
    ['Nguyễn Văn An là CEO công ty khác', 'conflict', 'conflict'],
    ['Nguyễn Văn An', 'match', 'uncertain'],
    ['Không tìm thấy thông tin về Nguyễn Văn An, CEO', 'match', 'uncertain'],
    ['Alex Nguyen là CEO kiêm nhà sáng lập về AI', 'match', 'match'],
    ['Nguyen Van An làm việc tại Alpha Group', 'match', 'match'],
  ]) {
    const a = response(questions[0], text, verdict).analysis!;
    assert.equal(a.person?.identity, expected);
    assert.equal(a.brand_mentioned, expected === 'match');
    assert.equal(a.person?.sources.length, expected === 'match' ? 1 : 0);
  }
});
test('Personal score ignores technical points, missing samples and selective retries', () => {
  const rows = questions.map((q) => response(q));
  const score = computeAuditScores({
    config: c,
    brandName: c.brand_name,
    technicalScore: 0,
    questions,
    responses: rows,
  });
  assert.equal(score.geo_total, 100);
  assert.equal(score.technical_score, null);
  assert.equal(score.personal?.total, 100);
  assert.equal(personalPlan(c, score.personal!).action_plan.length, 5);
  const missing = rows.filter((_, i) => questions[i].person_group !== 'identity');
  assert.equal(personalScore(c, questions, missing).total, null);
  const failed = rows.map((r, i) =>
    questions[i].person_group === 'identity' ? response(questions[i], 'Alpha Group') : r,
  );
  assert.equal(
    personalScore(c, questions, [...failed, ...rows.map((r) => ({ ...r, run_index: 2 }))]).total,
    75,
  );
  assert.equal(
    personalScore(
      c,
      questions,
      rows.map((r) => ({ ...r, status: 'error' })),
    ).total,
    null,
  );
});
test('Vietnamese pronoun and eponymous companies are not personal evidence', () => {
  assert.deepEqual(response(questions[0], 'Nguyễn Văn An là ai?').analysis?.person?.topics, []);
  const company = { ...c, person_profile: { role: 'CEO', organization: 'Công ty Nguyễn Văn An' } };
  const r = response(questions[0], 'Công ty Nguyễn Văn An đào tạo về AI.');
  assert.equal(
    personAnalysis(company, r, r.analysis!, { identity: 'match' }).person?.identity,
    'absent',
  );
  assert.deepEqual(
    response(questions[0], 'Nguyễn Văn An nghiên cứu trí tuệ nhân tạo.').analysis?.person?.topics,
    ['AI'],
  );
});

test('Source matching excludes unrelated or invented links', () => {
  const r = response(questions[0]);
  r.citations = [
    {
      url: 'https://example.org/other',
      title: 'Someone else',
      domain: 'example.org',
      is_brand_domain: false,
    },
  ];
  assert.deepEqual(
    personAnalysis(c, r, r.analysis!, { identity: 'match', source_urls: ['https://example.org/fake'] })
      .person?.sources,
    [],
  );
});
test('Only matching Person nodes contribute sameAs links', () => {
  const site = inspectPersonHtml(
    c,
    'https://example.org',
    '<script type="application/ld+json">{"@graph":[{"@type":"Person","name":"Other","sameAs":"https://other.example"},{"@type":"Person","name":"Alex Nguyen","sameAs":["https://example.org/alex"]}]}</script><p>Alex Nguyen CEO Alpha Group</p>',
  );
  assert.ok(site.person_schema && site.name && site.role && site.organization);
  assert.deepEqual(site.same_as, ['https://example.org/alex']);
});
test('Domainless people stay separate and only equivalent samples compare', () => {
  const items = ['a', 'a', 'a', 'b'].map((key, i) => ({
    id: 'audit-' + i,
    config: c,
    person_key: 'person-' + key,
    comparison_key: i === 1 ? 'other' : 'same',
    created_at: '2026-01-0' + (5 - i),
    status: 'done',
    visibility_score: null,
    technical_score: null,
    geo_total: 80 - i,
  })) as AuditListItem[];
  const groups = groupAuditsByBrand(items);
  assert.equal(groups.length, 2);
  assert.equal(groups[0].delta, 2);
  assert.deepEqual(
    brandProgressHistory(groups[0]).map((a) => a.id),
    ['audit-2', 'audit-0'],
  );
});

const blank: AuditRunConfig = {
  ...c,
  website_url: 'https://example.org',
  brand_name: 'example.org',
  person_profile: { role: '', missing: ['name'] },
  industry: '',
  market: '',
  brand_aliases: [],
  competitors: [],
};
test('URL alone is runnable without fabricating a name or a zero score', async () => {
  const empty = await enrichPerson(blank, []);
  assert.ok(empty.person_profile?.missing?.includes('name'));
  for (const question_count of [10, 25, 50]) {
    const qs = personQuestions({ ...empty, question_count });
    assert.equal(qs.length, question_count);
    assert.ok(qs.every((q) => q.approved && q.text.includes(empty.website_url) && q.has_brand_name));
    const rows = qs.map((q) => response(q));
    const score = personalScore(empty, qs, rows);
    assert.equal(score.total, null);
    assert.ok(score.metrics.every((m) => m.value === null));
    assert.equal(personAnalysis(empty, rows[0], rows[0].analysis!).person?.identity, 'uncertain');
  }
});
test('Website extraction respects a manual role, limits about links, and tolerates unavailable AI', async () => {
  for (const [name, domain] of [
    ['Fiona Lê Diệu Hiền', 'www.fionaledieuhien.com'],
    ['Khả Vân', 'khavan.vn'],
    ['Lưu Long', 'luulong.vn'],
  ]) {
    const url = 'https://' + domain;
    const page = pageProfile(
      '<a href="/ve-toi/">Giới thiệu</a><a href="/about">About</a><a href="https://elsewhere.org/about">About</a><a href="/bio">Bio</a><script type="application/ld+json">' +
        JSON.stringify({
          '@graph': [
            {
              '@type': 'Person',
              name,
              jobTitle: 'Tác giả',
              knowsAbout: ['Giáo dục'],
              worksFor: { name: 'ABC' },
            },
          ],
        }) +
        '</script>',
      url,
    );
    assert.deepEqual(page.links, [url + '/ve-toi/', url + '/about']);
    const r = await enrichPerson(
      { ...blank, website_url: url, person_profile: { role: 'Cố vấn', missing: ['name'] } },
      [page],
      async () => {
        throw new Error('offline');
      },
    );
    assert.equal(r.brand_name, name);
    assert.equal(r.person_profile?.role, 'Cố vấn');
    assert.equal(r.person_profile?.sources?.role, 'self_reported');
    assert.equal(r.person_profile?.sources?.industry, 'website');
    assert.equal(r.person_profile?.organization, 'ABC');
    assert.ok(
      !personQuestions(r).some((q) => q.text.includes('Auto-detect') || q.text.includes(' tại ?')),
    );
    const updated = await updateFields(r, { market: 'Việt Nam' });
    assert.equal(updated.market, 'Việt Nam');
    assert.equal(updated.person_profile?.sources?.name, 'website');
    assert.ok(!updated.person_profile?.missing?.includes('market'));
    await assert.rejects(updateFields(updated, { profiles: 'http://127.0.0.1/' }));
  }
});
test('Ambiguous schema stays unresolved and inferred data fills only missing fields', async () => {
  const page = pageProfile(
    '<script type="application/ld+json">[{"@type":"Person","name":"An"},{"@type":"Person","name":"Bình"}]</script><p>An, Bình</p>',
    blank.website_url,
  );
  const result = await enrichPerson(blank, [page], async () => ({ name: 'An' }));
  assert.ok(result.person_profile?.missing?.includes('name'));
  const page2 = pageProfile('<h1>An</h1><p>Giáo dục tại Việt Nam</p>', blank.website_url);
  const inferred = await enrichPerson(blank, [page2], async () => ({
    name: 'An',
    industry: 'Giáo dục',
    market: 'Việt Nam',
  }));
  assert.equal(inferred.brand_name, 'An');
  assert.equal(inferred.market, 'Việt Nam');
  assert.equal(inferred.person_profile?.provenance, 'website');
});

test('Reject CMS administrator names and taglines, require corroboration for title names', async () => {
  const html =
    '<title>TRANG CHỦ - Lưu Long</title><meta property="og:site_name" content="Lưu Long"><script type="application/ld+json">[{"@type":"Person","name":"luulongadmin"},{"@type":"Person","name":"Dẫn dắt thiên binh vạn mã không bằng dẫn dắt chính mình"}]</script>';
  const page = pageProfile(html, 'https://luulong.vn');
  assert.equal(page.people.length, 0);
  assert.equal(pageProfile(html, 'https://example.org').titleName, undefined);
  const resolved = await enrichPerson(blank, [page], async () => ({}));
  assert.equal(resolved.brand_name, 'Lưu Long');
  assert.equal(resolved.person_profile?.sources?.name, 'website');
});

test('Adjacent headings and paragraphs preserve name and topic boundaries', () => {
  const html = '<h1>Mai An</h1><p>Giáo dục tại Việt Nam</p>';
  assert.ok(pageProfile(html, blank.website_url).context.includes('Mai An Giáo dục tại Việt Nam'));
  assert.ok(
    inspectPersonHtml(
      { ...blank, brand_name: 'Mai An', person_profile: { role: '' } },
      blank.website_url,
      html,
    ).name,
  );
});
