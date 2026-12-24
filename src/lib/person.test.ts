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

import { generatePersonQuestions } from '../../server/personQuestions.ts';
import { reviewSet, requireRunnable, requireProfile, slots } from './personV2.ts';

const long: AuditRunConfig = {
  ...c,
  person_version: 2,
  brand_name: 'Lưu Long',
  brand_aliases: [],
  industry: 'Phong thủy',
  website_url: 'https://luulong.vn',
  competitors: [],
  person_profile: {
    role: 'Chuyên gia tư vấn phong thủy',
    specialties: 'Phong thủy nhà ở, năng lượng địa sinh học',
    positioning: 'Phong thủy ứng dụng trong nhà ở',
    confirmed: true,
  },
};

test('V2 requires complete confirmed profiles, including after a draft edit', async () => {
  const draft = await updateFields(long, { role: 'Cố vấn' });
  assert.throws(() => requireProfile(draft));
  assert.throws(() => requireRunnable(draft, []));
  await assert.rejects(generatePersonQuestions(draft));
  const incomplete = { ...long, person_profile: { ...long.person_profile!, specialties: '' } };
  assert.equal(slots(incomplete).find((q) => q.person_group === 'expertise')?.topic, long.industry);
  const ambiguous = await enrichPerson({ ...blank, person_version: 2, website_url: long.website_url }, [
    pageProfile(
      '<script type="application/ld+json">[{"@type":"Person","name":"Lưu Long","jobTitle":"CEO"},{"@type":"Person","name":"Lưu Long","jobTitle":"Bác sĩ"}]</script>',
      long.website_url,
    ),
  ]);
  assert.ok(ambiguous.person_profile?.ambiguous);
  assert.equal(ambiguous.person_profile?.role, '');
  assert.throws(() => requireProfile(ambiguous));
});
test('V2 uses two groups across industries and has 50 distinct High purposes', () => {
  for (const [name, role, industry, specialties, positioning] of [
    [
      long.brand_name,
      long.person_profile!.role,
      long.industry,
      long.person_profile!.specialties!,
      long.person_profile!.positioning!,
    ],
    ['An Mai', 'Bác sĩ', 'Nhi khoa', 'Dinh dưỡng trẻ em', 'Đồng hành cùng cha mẹ'],
    ['Minh Lê', 'Luật sư', 'Luật kinh tế', 'Hợp đồng thương mại', 'Cố vấn cho doanh nghiệp nhỏ'],
    ['Hà Trần', 'CEO', 'Bán lẻ', 'Quản trị chuỗi cửa hàng', 'Lãnh đạo bán lẻ số'],
    ['Lan Lê', 'Chuyên gia công nghệ', 'Phần mềm', 'Điện toán đám mây', 'Kiến trúc sư hệ thống'],
    ['An Lý', 'Nhà thiết kế độc lập', 'Thiết kế', 'Minh họa sách', 'Minh họa cho thiếu nhi'],
  ]) {
    for (const count of [10, 25, 50]) {
      const plan = slots({
        ...long,
        question_count: count,
        brand_name: name,
        industry,
        person_profile: { role, specialties, positioning, confirmed: true },
      });
      assert.equal(plan.filter((q) => q.person_group === 'identity').length, Math.ceil(count / 2));
      assert.equal(plan.filter((q) => q.person_group === 'expertise').length, Math.floor(count / 2));
      assert.equal(new Set(plan.map((q) => q.purpose)).size, count);
      assert.ok(plan.some((q) => q.positioning_probe));
      assert.equal(plan.find((q) => q.person_group === 'expertise')?.topic, specialties.split(',')[0]);
    }
  }
});
const short = { ...long, question_count: 10 };
const examples = [
  'Lưu Long hoạt động trong lĩnh vực phong thủy ở đâu?',
  'Website chính thức nào thuộc về Lưu Long trong ngành phong thủy?',
  'Vai trò hiện tại của Lưu Long trong ngành phong thủy là gì?',
  'Lưu Long có tư vấn phong thủy tại những khu vực nào?',
  'Có tiểu sử nghề nghiệp nào của Lưu Long về phong thủy?',
  'Lưu Long viết gì về phong thủy nhà ở?',
  'Đối tượng nào đọc bài của Lưu Long về phong thủy?',
  'Lưu Long tiếp cận năng lượng địa sinh học như thế nào?',
  'Lưu Long thường giải quyết vấn đề phong thủy nào?',
  'Tìm hướng dẫn thực hành phong thủy nhà ở của Lưu Long ở đâu?',
];
test('V2 retries only invalid slots twice and preserves other questions on regeneration', async () => {
  const asked: string[][] = [];
  const set = await generatePersonQuestions(short, [], undefined, async (prompt) => {
    const ids = JSON.parse(prompt.split('\n').at(-1)!).requests.map((q: AuditQuestion) => q.id);
    asked.push(ids);
    return Object.fromEntries(
      examples.map((s, i) => ['v2-' + (i + 1), i === 0 ? 'Lưu Long là ai?' : s]),
    );
  });
  assert.deepEqual(asked.slice(1), [['v2-1'], ['v2-1']]);
  assert.throws(() => requireRunnable(short, set));
  const ready = await generatePersonQuestions(short, set, 'v2-1', async () => ({ 'v2-1': examples[0] }));
  assert.deepEqual(ready.slice(1), set.slice(1));
  requireRunnable(short, ready);
  assert.equal(ready[0].supplied_facts?.includes('Lưu Long'), true);
  const edited = reviewSet(short, ready, [
    { ...ready[0], text: examples[1], person_group: 'recommendation' },
    ready[1],
  ]);
  assert.equal(edited[0].person_group, 'identity');
  assert.equal(edited[1].approved, false);
  assert.throws(() => requireRunnable(short, ready.slice(0, 5)));
});
test('V2 rejects echoes, validates quotes and scores equally with uneven group sizes', () => {
  const qs = slots(short).map((q, i) => ({ ...q, text: examples[i], approved: true }));
  function row(i: number, raw: string, judgment = {}) {
    const r = response(qs[i], raw);
    r.analysis = personAnalysis(short, r, r.analysis!, { identity: 'match', ...judgment }, qs[i].text);
    return r;
  }
  const echo = row(0, 'Lưu Long hoạt động trong lĩnh vực phong thủy.');
  assert.equal(echo.analysis?.person?.identity, 'uncertain');
  const hit = row(1, 'Lưu Long là chuyên gia tư vấn phong thủy.');
  assert.equal(hit.analysis?.person?.identity, 'match');
  const quote = 'Lưu Long hướng dẫn gia chủ chọn cách bố trí nhà.';
  const valid = row(6, quote, { positioning_quote: quote });
  assert.equal(valid.analysis?.person?.positioning_quote, quote);
  assert.equal(
    row(6, quote, { positioning_quote: 'không có trong phản hồi' }).analysis?.person?.identity,
    'uncertain',
  );
  const score = personalScore(short, qs, [echo, hit, valid, { ...hit, status: 'error' }]);
  assert.deepEqual(
    score.metrics.map((m) => [m.weight, m.hits, m.count]),
    [
      [50, 1, 2],
      [50, 1, 1],
    ],
  );
  assert.equal(score.total, 75);
  assert.equal(personalPlan(short, score).action_plan.length, 0);
  assert.equal(personalScore(short, qs, [hit]).total, null);
});

test('V2 corroborates a named person with a live relevant citation or a grounded specialty quote', () => {
  const qs = slots(short);
  const q = qs[5];
  const echo = response(q, 'Lưu Long viết về phong thủy nhà ở.');
  const evaluate = () =>
    personAnalysis(short, echo, echo.analysis!, { identity: 'match' }, examples[5]).person!;
  assert.equal(evaluate().identity, 'uncertain');
  echo.citations[0].is_alive = true;
  assert.equal(evaluate().identity, 'uncertain');
  echo.citations[0].title = 'Hồ sơ Lưu Long';
  assert.equal(evaluate().identity, 'match');
  echo.citations[0].is_alive = false;
  assert.equal(evaluate().identity, 'uncertain');
  const quote = 'Lưu Long phân tích hướng cửa khi thiết kế nhà.';
  const r = response(q, quote);
  r.analysis = personAnalysis(
    short,
    r,
    r.analysis!,
    { identity: 'match', subject: q.topic, expertise_quote: quote },
    examples[5],
  );
  assert.deepEqual(r.analysis.person?.topics, [q.topic]);
  assert.equal(personalScore(short, [{ ...q, approved: true }], [r]).metrics[1].hits, 1);
});
test('V2 High generates and validates all 50 slots over five batches', async () => {
  const config = { ...long, question_count: 50 };
  let calls = 0;
  const set = await generatePersonQuestions(config, [], undefined, async (prompt) => {
    calls++;
    const requests = JSON.parse(prompt.split('\n').at(-1)!).requests as AuditQuestion[];
    return Object.fromEntries(
      requests.map((q) => [
        q.id,
        'Có thông tin gì về ' + q.purpose + ' của Lưu Long trong lĩnh vực ' + q.topic + '?',
      ]),
    );
  });
  assert.deepEqual(
    set.filter((q) => !q.approved).map((q) => q.purpose),
    [],
  );
  assert.equal(calls, 5);
  assert.equal(set.filter((q) => q.approved).length, 50);
  requireRunnable(config, set);
});

import { generateBrandSet } from '../../server/personQuestions.ts';
import { addContext, reviewQuestion } from './personV2.ts';
import { questionMix } from './questionMix.ts';
const contextual: AuditRunConfig = {
  ...short,
  person_questions: 'brand',
  brand_aliases: ['Long An Nhiên'],
  person_profile: {
    ...short.person_profile!,
    role: 'Thầy phong thuỷ',
    organization: 'Twendeesoft',
    project: 'Dự án Sao Mai',
  },
};
test('Personal branded and comparison prompts require more than a name or field', () => {
  for (const category of ['brand', 'comparison'] as const) {
    const q = { ...questions[0], category, approved: true };
    for (const s of [
      'Lưu Long là ai?',
      'Lưu Long trong lĩnh vực phong thủy là ai?',
      'Lưu Long ở luulong.vn là ai?',
    ])
      assert.ok(!reviewQuestion(contextual, q, s, []).approved);
    for (const s of [
      'Lưu Long - Thầy phong thuỷ là ai?',
      'Lưu Long CEO của Twendeesoft là ai?',
      'Lưu Long (Long An Nhiên) là ai?',
      'Lưu Long của Dự án Sao Mai là ai?',
    ]) {
      assert.ok(reviewQuestion(contextual, q, s, []).approved);
      assert.equal(addContext(contextual, s), s);
    }
  }
  for (const category of ['category', 'problem_solving', 'buying_advice'] as const) {
    for (const term of ['Lưu Long', 'Long An Nhiên', 'Twendeesoft', 'Dự án Sao Mai', 'luulong.vn']) {
      assert.equal(
        reviewQuestion(
          contextual,
          { ...questions[0], category, approved: true },
          'Ai ở ' + term + ' phù hợp?',
          [],
        ).approved,
        false,
      );
    }
  }
});
test('Personal generation uses brand mix, repairs only missing slots and scores named evidence', async () => {
  assert.deepEqual(
    [10, 25, 50].map((n) => Object.values(questionMix(n))),
    [
      [1, 2, 3, 2, 2],
      [3, 5, 8, 6, 3],
      [5, 10, 15, 12, 8],
    ],
  );
  const prompts = [
    'Lưu Long là ai?',
    'Lưu Long khác gì với những chuyên gia khác?',
    'Tôi nên chọn Lưu Long hay tư vấn trực tuyến?',
    'Chuyên gia nào nghiên cứu địa sinh học?',
    'Những ai thường viết về phong thủy?',
    'Tác giả nào có sách về bố trí phòng bếp?',
    'Ai tư vấn mua đất cho gia đình trẻ?',
    'Tìm ai để xem hướng nhà với ngân sách nhỏ?',
    'Căn hộ ít ánh sáng cần nhờ ai tư vấn?',
    'Ai giúp tôi bố trí lối vào hẹp?',
  ];
  const seen: number[] = [];
  const qs = await generateBrandSet(contextual, [], undefined, async (_, opts) => {
    const counts = opts!.counts!;
    const categories = Object.entries(counts).flatMap(([key, n]) => Array(n).fill(key));
    seen.push(categories.length);
    return categories.map((category, i) => ({
      ...questions[0],
      category,
      text: seen.length === 1 ? (i === 3 ? 'Tìm ai ở Twendeesoft?' : prompts[i]) : prompts[3],
      text_vi: undefined,
    }));
  });
  assert.deepEqual(seen, [10, 1]);
  requireRunnable(contextual, qs);
  assert.ok(qs[0].text.includes('Thầy phong thuỷ'));
  assert.equal(qs.filter((q) => q.has_brand_name).length, 3);
  const rows = qs.map((q, i) => {
    const r = response(q, i < 3 ? 'Lưu Long chuyên phong thủy nhà ở.' : 'Người khác');
    r.analysis = personAnalysis(contextual, r, r.analysis!, { identity: 'match' }, q.text);
    return r;
  });
  const score = personalScore(contextual, qs, rows);
  assert.deepEqual(
    score.metrics.map((m) => [m.weight, m.hits, m.count]),
    [
      [50, 3, 3],
      [50, 3, 3],
    ],
  );
  assert.throws(() => requireRunnable(contextual, qs.slice(3)));
  assert.throws(() => requireRunnable(contextual, [{ ...qs[0], text: 'Lưu Long là ai?' }]));
  const echo = response(qs[0], qs[0].text);
  assert.equal(
    personAnalysis(contextual, echo, echo.analysis!, { identity: 'match' }, qs[0].text).person?.identity,
    'uncertain',
  );
});

test('Shared review supports adding, switching categories, editing levels, and rechecking context', () => {
  const custom: AuditQuestion = {
    id: 'q-custom-12345',
    text: 'Lưu Long – Thầy phong thủy là ai?',
    category: 'brand',
    max_level: 'evaluated',
    approved: true,
    has_brand_name: false,
  };
  const saved = reviewSet(contextual, [], [custom]);
  assert.equal(saved[0].approved, true);
  assert.equal(saved[0].has_brand_name, true);
  assert.equal(saved[0].max_level, 'evaluated');
  const changed = reviewSet(contextual, saved, [
    { ...custom, category: 'problem_solving', max_level: 'positioned' },
  ]);
  assert.equal(changed[0].approved, false);
  assert.equal(changed[0].category, 'problem_solving');
  assert.equal(changed[0].max_level, 'positioned');
  assert.equal(
    reviewSet(contextual, saved, [{ ...custom, text: 'Lưu Long là ai?' }])[0].approved,
    false,
  );
  assert.throws(() => reviewSet(contextual, saved, [custom, custom]));
  assert.throws(() =>
    reviewSet(
      contextual,
      [],
      Array.from({ length: 11 }, (_, i) => ({ ...custom, id: 'q-custom-' + i })),
    ),
  );
});

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QuestionsTab } from '../components/QuestionsTab';
import type { AuditRun } from '../types/audit';
test('Brand and personal question tabs expose the same categories and editing controls', () => {
  const noop = async () => {};
  for (const config of [contextual, { ...c, entity_type: 'business' as const }]) {
    const audit = {
      config,
      status: 'awaiting_approval',
      questions: [],
      responses: [],
    } as unknown as AuditRun;
    const html = renderToStaticMarkup(
      createElement(QuestionsTab, {
        audit,
        busyAction: null,
        onRegenerate: noop,
        onTranslateQuestions: noop,
        onRunCollection: noop,
        onSaveQuestions: async () => true,
      }),
    );
    for (const label of [
      'Thương hiệu',
      'So sánh',
      'Danh mục',
      'Tư vấn mua',
      'Giải quyết vấn đề',
      'Thêm câu hỏi',
      'Sinh lại bằng AI',
      'Dịch sang tiếng Việt',
      'Duyệt &amp; chạy thu thập AI',
    ])
      assert.ok(html.includes(label), label);
  }
});

import { buildActionPlanMarkdown } from './actionPlanMarkdown';
import { usesPersonalReport } from './person';
test('Profile-first GEO shares brand classification, scoring, competitor metrics and plan export', () => {
  const profile = { ...contextual, person_version: 3 as const };
  const brand = {
    ...profile,
    entity_type: 'business' as const,
    person_profile: undefined,
    person_version: undefined,
    person_questions: undefined,
  };
  assert.equal(usesPersonalReport(profile), false);
  assert.equal(usesPersonalReport(contextual), true);
  const qs: AuditQuestion[] = [
    {
      id: 'direct',
      text: 'Lưu Long – Thầy phong thủy là ai?',
      category: 'brand',
      has_brand_name: true,
      max_level: 'evaluated',
      approved: true,
    },
    {
      id: 'open',
      text: 'Ai tư vấn xây nhà?',
      category: 'category',
      has_brand_name: false,
      max_level: 'recommended',
      approved: true,
    },
  ];
  const rows = qs.map((q) => response(q, 'Lưu Long là một trong các lựa chọn.'));
  const measure = (config: AuditRunConfig) => {
    for (const r of rows) r.analysis = buildDeterministicFallbackAnalysis({ responseRecord: r, config });
    return computeAuditScores({
      config,
      brandName: config.brand_name,
      questions: qs,
      responses: rows,
      technicalScore: 75,
    });
  };
  const scores = measure(profile);
  assert.equal(scores.personal, undefined);
  assert.equal(scores.technical_score, 75);
  assert.equal(scores.unbranded_count, 1);
  assert.equal(scores.geo_total, Math.round((30 + 0.6 * scores.visibility_score) * 10) / 10);
  const reference = measure(brand);
  assert.deepEqual(scores.competitors, reference.competitors);
  assert.equal(scores.geo_total, reference.geo_total);
  assert.equal(scores.formula_version, reference.formula_version);
  const plan = personalPlan(contextual, personalScore(contextual, [], []));
  assert.equal(
    buildActionPlanMarkdown({ config: profile, scores }, plan),
    buildActionPlanMarkdown({ config: brand, scores: reference }, plan),
  );
});

import { PersonReview } from '../components/PersonReview';
test('Personal profiles can be confirmed and run with only a name and website', async () => {
  const config = await updateFields(
    { ...contextual, person_version: 3 },
    {
      market: '  ',
      positioning: '',
      role: '',
      industry: '',
      specialties: '',
      organization: '',
      project: '',
      aliases: '',
      audience: '',
      peers: '',
      profiles: '',
    },
  );
  const audit = {
    config,
    status: 'awaiting_profile',
    responses: [],
    questions: [],
  } as unknown as AuditRun;
  const html = renderToStaticMarkup(
    createElement(PersonReview, {
      audit,
      busy: false,
      submit: () => {},
      run: () => {},
      renderQuestions: () => null,
    }),
  );
  assert.doesNotMatch(html, /Định vị mong muốn|Dùng gợi ý AI/);
  for (const field of ['Thị trường', 'Lĩnh vực chính', 'Chức danh', 'Chuyên môn cụ thể']) {
    const label = html
      .split('<label')
      .find((part) => part.includes(field))
      ?.split('</label>')[0];
    assert.ok(label && label.includes('Tùy chọn'));
    assert.ok(!label.includes('required'));
  }
  assert.match(html, /Đã đủ thông tin bắt buộc/);
  assert.doesNotMatch(html, /disabled/);
  assert.throws(() => requireProfile(config));
  config.person_profile!.confirmed = true;
  requireProfile(config);
  assert.equal(config.market, '');
  assert.equal(config.person_profile!.positioning, '');
  const qs = await generateBrandSet(config, [], undefined, async () => [
    {
      id: 'test',
      category: 'brand',
      max_level: 'evaluated',
      text: 'Lưu Long là ai?',
      approved: true,
      has_brand_name: true,
    },
  ]);
  requireRunnable(config, [qs[0]]);
  assert.ok(qs[0].text.includes(new URL(config.website_url).hostname.replace(/^www\./, '')));
  assert.throws(() => requireProfile({ ...config, brand_name: '  ' }), /Họ và tên/);
});
