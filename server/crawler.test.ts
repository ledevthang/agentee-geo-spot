import test from 'node:test';
import assert from 'node:assert/strict';
import {
  scoreB2bEntitySignals,
  scoreTableAndListCoverage,
} from './crawler.ts';
import {
  matchesReviewProfile,
  reviewProfileUrlFromBreadcrumb,
} from './dataForSeo.ts';

test('D2-4 does not give a full score for lists when the site has no HTML tables', () => {
  const result = scoreTableAndListCoverage(0, 17, 30);
  assert.equal(result.score, 2);
  assert.equal(result.result, 'partial');
});

test('D2-4 gives a full score only when tables and lists are both represented', () => {
  const result = scoreTableAndListCoverage(6, 17, 30);
  assert.equal(result.score, 5);
  assert.equal(result.result, 'pass');
});

test('D2-4 scores a token table presence as partial, not full', () => {
  const result = scoreTableAndListCoverage(4, 121, 200);
  assert.equal(result.score, 3);
  assert.equal(result.result, 'partial');
});

test('D5-2 passes with LinkedIn plus an external review profile', () => {
  const result = scoreB2bEntitySignals({
    hasLinkedIn: true,
    hasWiki: false,
    hasReviewProfiles: true,
  });
  assert.equal(result.score, 4);
  assert.equal(result.result, 'pass');
});

test('D5-2 is partial when only review profiles are found', () => {
  const result = scoreB2bEntitySignals({
    hasLinkedIn: false,
    hasWiki: false,
    hasReviewProfiles: true,
  });
  assert.equal(result.score, 2);
  assert.equal(result.result, 'partial');
});

test('review profile URLs are reconstructed from DataForSEO breadcrumbs', () => {
  assert.equal(
    reviewProfileUrlFromBreadcrumb('https://clutch.co › profile › twendee', 'clutch.co'),
    'https://clutch.co/profile/twendee'
  );
  assert.equal(
    reviewProfileUrlFromBreadcrumb(
      'https://www.goodfirms.co › company › twendee',
      'goodfirms.co'
    ),
    'https://www.goodfirms.co/company/twendee'
  );
  assert.equal(
    reviewProfileUrlFromBreadcrumb('https://example.com › company › twendee', 'clutch.co'),
    null
  );
});

test('review profile matching rejects unrelated directory results', () => {
  assert.equal(
    matchesReviewProfile({
      platform: 'goodfirms',
      title: 'Chop Dawg Reviews & Ratings',
      profileUrl: 'https://www.goodfirms.co/company/chop-dawg',
      brandKeys: ['appchat', 'appchatai', 'appchatopc'],
      websiteUrl: 'https://appchat.asia',
    }),
    false
  );
  assert.equal(
    matchesReviewProfile({
      platform: 'clutch',
      title: 'Twendee Reviews (24), Pricing, Services & Verified Ratings',
      profileUrl: 'https://clutch.co/profile/twendee',
      brandKeys: ['twendee', 'twendeesoftware'],
      websiteUrl: 'https://twendeesoft.com',
    }),
    true
  );
});

test('review profile matching does not confuse appchat.ai with appchat.asia', () => {
  assert.equal(
    matchesReviewProfile({
      platform: 'trustpilot',
      title: 'Read Customer Service Reviews of appchat.ai',
      profileUrl: 'https://www.trustpilot.com/review/appchat.ai',
      brandKeys: ['appchat', 'appchatai'],
      websiteUrl: 'https://appchat.asia',
    }),
    false
  );
});

test('Google AI Mode requests localized search and preserves citations, costs and errors', async t => {
  const { fetchGoogleAiMode } = await import('./dataForSeo.ts');
  const original = process.env;
  process.env = { ...original, DATAFORSEO_LOGIN: 'test', DATAFORSEO_PASSWORD: 'test', DATAFORSEO_ENABLED: 'true' };
  t.after(() => { process.env = original; });
  const ref = { url: 'https://example.org/', title: 'Example' };
  let code = 20000;
  let markdown = 'Answer';
  let expectedKeyword = 'Mua ở đâu?';
  t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    assert.equal(url, 'https://api.dataforseo.com/v3/serp/google/ai_mode/live/advanced');
    assert.deepEqual(JSON.parse(String(options.body)), [{
      keyword: expectedKeyword, location_name: 'Vietnam', language_code: 'vi',
    }]);
    return Response.json({ status_code: 20000, cost: 0.01, tasks: [{
      status_code: code, result: [{ items: [{
        type: 'ai_overview', markdown, references: [ref], items: [{ references: [ref] }],
      }] }],
    }] });
  });
  const query = () => fetchGoogleAiMode('Mua ở đâu?', 'Việt Nam – Tiếng Việt');
  assert.deepEqual(await query(), { text: 'Answer', citations: [ref], cost: 0.01, error: undefined });
  markdown = '';
  assert.ok((await query()).error);
  code = 40501;
  assert.match((await query()).error!, /40501/);
  code = 20000;
  markdown = 'Answer';
  expectedKeyword = 'Ai tư vấn tại Việt Nam?';
  const resumed = await fetchGoogleAiMode('Ai tư vấn tại Việt Name?', 'Việt Name');
  assert.equal(resumed.text, 'Answer');
  process.env.DATAFORSEO_ENABLED = 'false';
  await assert.rejects(query(), /DataForSEO/);
});

import { decodeTranslation, translateReport, validBatch } from './reportTranslation.ts';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('report translation rejects missing, malformed or altered evidence', () => {
  assert.equal(validBatch('fr', ['test']), false);
  assert.equal(validBatch('ja', ['x'.repeat(4001)]), false);
  assert.equal(validBatch('en', ['Đo']), true);
  assert.throws(() => decodeTranslation(['[[0]]'], '{"items":["[[1]]"]}'));
  assert.throws(() => decodeTranslation(['A','B'], '{"items":["A"]}'));
  assert.throws(() => decodeTranslation(['A'], null));
});

test('report translations persist by audit, language and content and retry failures', async t => {
  const directory = mkdtempSync(join(tmpdir(),'geospot-translation-'));
  t.after(() => rmSync(directory, {recursive:true, force:true}));
  let calls = 0;
  const provider = async () => ++calls === 1 ? null : '{"items":["Score"]}';
  const run = (id='a', lang:'en'|'ja'='en', text='Điểm') => translateReport(id,lang,[text],provider,directory);
  await assert.rejects(run());
  await Promise.all([run(), run()]);
  assert.deepEqual(await run(), ['Score']);
  assert.equal(calls, 2);
  await run('b');
  await run('a','ja');
  await run('a','en','Điểm số');
  assert.equal(calls, 5);
});
