import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateUsageCost, resolveModelPrice, summarizeOrgCosts } from './cost';
import type { AiPricingConfig } from '../types/cost';

const pricing: AiPricingConfig = {
  version: 'test-v1',
  currency: 'USD',
  models: [
    {
      provider: 'anthropic',
      model_pattern: 'claude-haiku-5-5',
      input_per_1m: 1,
      output_per_1m: 5,
      cache_read_per_1m: 0.1,
      cache_write_per_1m: 1.25,
      web_search_per_1k: 10,
    },
    {
      provider: 'openai',
      model_pattern: 'gpt-4.1-mini',
      input_per_1m: 0.4,
      output_per_1m: 1.6,
      cache_read_per_1m: 0.1,
    },
  ],
};

test('resolves the most specific model price', () => {
  const price = resolveModelPrice('anthropic', 'claude-haiku-5-5-20260101', pricing);
  assert.equal(price?.model_pattern, 'claude-haiku-5-5');
});

test('calculates Anthropic input/output/cache/search line items', () => {
  const result = calculateUsageCost({
    provider: 'anthropic',
    model: 'claude-haiku-5-5',
    usage: {
      input_tokens: 1_000_000,
      output_tokens: 100_000,
      cache_read_tokens: 500_000,
      cache_write_tokens: 200_000,
      web_search_count: 2,
    },
    pricing,
  });

  assert.equal(result.cost_source, 'estimated');
  assert.equal(result.total_cost_usd, 1.82);
  assert.deepEqual(
    result.line_items.map((item) => item.type),
    ['input', 'output', 'cache_read', 'cache_write', 'web_search']
  );
});

test('subtracts cached tokens from OpenAI prompt tokens', () => {
  const result = calculateUsageCost({
    provider: 'openai',
    model: 'gpt-4.1-mini',
    usage: {
      input_tokens: 1_000_000,
      output_tokens: 0,
      cache_read_tokens: 400_000,
    },
    pricing,
  });

  assert.equal(result.line_items.find((item) => item.type === 'input')?.quantity, 600_000);
  assert.equal(result.total_cost_usd, 0.28);
});

test('uses provider-reported cost when present', () => {
  const result = calculateUsageCost({
    provider: 'openrouter',
    model: 'unknown/model',
    usage: {
      input_tokens: 100,
      output_tokens: 100,
      provider_cost_usd: 0.0123,
    },
    pricing,
  });
  assert.equal(result.cost_source, 'metered');
  assert.equal(result.total_cost_usd, 0.0123);
  assert.equal(result.line_items[0].type, 'other');
});

test('marks missing model price as unknown instead of inventing a cost', () => {
  const result = calculateUsageCost({
    provider: 'openai',
    model: 'not-priced',
    usage: { input_tokens: 100, output_tokens: 100 },
    pricing,
  });
  assert.equal(result.cost_source, 'unknown');
  assert.equal(result.total_cost_usd, 0);
  assert.deepEqual(result.line_items, []);
});

test('summarizeOrgCosts groups spend by audit run for organization reconciliation', () => {
  const base = {
    org_id: 'twendee',
    provider: 'openai' as const,
    platform: 'chatgpt',
    model: 'gpt-4.1-mini',
    purpose: 'collect' as const,
    status: 'success' as const,
    usage: { input_tokens: 100, output_tokens: 50 },
    pricing_version: 'test',
    line_items: [],
    cost_source: 'metered' as const,
  };
  const overview = summarizeOrgCosts([
    {
      ...base,
      id: 'e1',
      timestamp: '2026-12-04T08:00:00.000Z',
      audit_id: 'audit-a',
      brand_name: 'AppChat',
      audit_level: 'medium',
      total_cost_usd: 0.2,
    },
    {
      ...base,
      id: 'e2',
      timestamp: '2026-12-04T08:01:00.000Z',
      audit_id: 'audit-a',
      brand_name: 'AppChat',
      audit_level: 'medium',
      total_cost_usd: 0.3,
    },
    {
      ...base,
      id: 'e3',
      timestamp: '2026-12-04T09:00:00.000Z',
      audit_id: 'audit-b',
      brand_name: 'Twendee',
      audit_level: 'high',
      total_cost_usd: 1.5,
    },
    {
      ...base,
      id: 'e4',
      timestamp: '2026-12-04T07:00:00.000Z',
      total_cost_usd: 0.1,
    },
  ]);

  assert.equal(overview.totals.cost_usd, 2.1);
  assert.equal(overview.totals.calls, 4);
  assert.equal(overview.totals.runs, 2);
  assert.equal(overview.totals.average_per_run, 1);
  assert.equal(overview.totals.last_run_cost, 1.5);
  assert.equal(overview.runs[0].audit_id, 'audit-b');
  assert.equal(overview.runs[1].calls, 2);
  assert.equal(overview.runs[1].cost_usd, 0.5);
});

test('Google AI Mode charges the DataForSEO amount once even with zero tokens', async t => {
  const { costStore, recordCollectionCost } = await import('../../server/costStore.ts');
  const append = t.mock.method(costStore, 'append', (event: unknown) => event);
  t.mock.method(costStore, 'getPricing', () => pricing);
  const params: Parameters<typeof recordCollectionCost>[0] = {
    orgId: 'test', auditId: 'test',
    config: {
      website_url: 'https://example.org', brand_name: 'Example', brand_aliases: [],
      competitors: [], market: 'Vietnam', industry: '', question_count: 1, repeat_count: 1,
      platforms: ['google_ai_mode'], max_crawl_pages: 1,
    },
    response: {
      id: 'response', question_id: 'question', platform: 'google_ai_mode', model: 'google-ai-mode',
      timestamp: new Date().toISOString(), run_index: 1, raw_response: 'Example',
      citations: [], tokens_in: 0, tokens_out: 0, latency_ms: 100, status: 'success',
      provider_cost_usd: 0.01,
    },
  };
  const event = recordCollectionCost(params);
  assert.equal(event?.provider, 'dataforseo');
  assert.equal(event?.total_cost_usd, 0.01);
  params.response.served_from_cache = true;
  params.response.provider_cost_usd = 0;
  assert.equal(recordCollectionCost(params), null);
  assert.equal(append.mock.callCount(), 1);
});
