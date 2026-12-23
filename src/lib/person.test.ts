import test from 'node:test';
import assert from 'node:assert/strict';
import type { AIResponseRecord, AuditRunConfig, AuditQuestion } from '../types/audit';
import { personAnalysis, personQuestions, personScope, personalPlan, personalScore } from './person.ts';
import { computeAuditScores } from './scoring.ts';
import {
  buildCollectionQueryPrompt,
  buildDeterministicFallbackAnalysis,
} from '../../server/aiHelpers.ts';
import { inspectPersonHtml, parseProfile } from '../../server/person.ts';
import { groupAuditsByBrand, type AuditListItem } from './brands.ts';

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
  await assert.rejects(parseProfile({ ...c, market: '' }));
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
});
