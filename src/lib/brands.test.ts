import assert from 'node:assert/strict';
import test from 'node:test';
import {
  brandKeyFromUrl,
  brandProgressHistory,
  groupAuditsByBrand,
  momentumForAudit,
  type AuditListItem,
} from './brands';

function audit(partial: Partial<AuditListItem> & { id: string; created_at: string }): AuditListItem {
  return {
    id: partial.id,
    config: {
      website_url: partial.config?.website_url ?? 'https://twendeesoft.com',
      brand_name: partial.config?.brand_name ?? 'Twendee Software',
      market: partial.config?.market ?? 'Việt Nam – Tiếng Việt',
      industry: partial.config?.industry,
      audit_level: partial.config?.audit_level ?? 'medium',
    },
    status: partial.status ?? 'done',
    created_at: partial.created_at,
    updated_at: partial.updated_at,
    technical_score: partial.technical_score ?? null,
    discovery_score: partial.discovery_score,
    geo_total: partial.geo_total ?? null,
    visibility_score: partial.visibility_score ?? null,
    branded_score: partial.branded_score,
    unbranded_score: partial.unbranded_score,
    questions_count: partial.questions_count,
    responses_count: partial.responses_count,
    is_sample: partial.is_sample,
  };
}

test('normalizes brand keys from URLs', () => {
  assert.equal(brandKeyFromUrl('https://www.TwendeeSoft.com/about'), 'twendeesoft.com');
  assert.equal(brandKeyFromUrl('twendeesoft.com'), 'twendeesoft.com');
  assert.equal(brandKeyFromUrl('http://lisanguyenbeauty.com.my/'), 'lisanguyenbeauty.com.my');
});

test('separates SiteMate brands sharing a preview host', () => {
  const first = `https://sitemate.test/p/geo-preview/first/${'a'.repeat(64)}/`;
  const second = `https://sitemate.test/p/geo-preview/second/${'b'.repeat(64)}/`;
  assert.equal(brandKeyFromUrl(first), 'sitemate.test/geo-preview/first');
  assert.notEqual(brandKeyFromUrl(first), brandKeyFromUrl(second));
  assert.notEqual(brandKeyFromUrl(first), brandKeyFromUrl('https://sitemate.test'));
});

test('groups audits by brand and sorts newest first', () => {
  const brands = groupAuditsByBrand([
    audit({ id: 'old', created_at: '2026-11-20T10:00:00Z', geo_total: 40 }),
    audit({ id: 'new', created_at: '2026-11-26T10:00:00Z', geo_total: 55 }),
    audit({
      id: 'other',
      created_at: '2026-11-25T10:00:00Z',
      config: { website_url: 'https://lisanguyenbeauty.com.my', brand_name: 'Lisa Nguyen Beauty', market: 'Malaysia' },
      geo_total: 60,
    }),
  ]);

  assert.equal(brands.length, 2);
  assert.equal(brands.find((brand) => brand.key === 'twendeesoft.com')?.audits.map((item) => item.id).join(','), 'new,old');
});

test('calculates progress delta from completed audits and ignores running runs', () => {
  const [brand] = groupAuditsByBrand([
    audit({ id: 'running', created_at: '2026-11-27T09:00:00Z', status: 'collecting', geo_total: null }),
    audit({ id: 'latest-done', created_at: '2026-11-26T09:00:00Z', geo_total: 56.8 }),
    audit({ id: 'previous-done', created_at: '2026-11-20T09:00:00Z', geo_total: 48.9 }),
  ]);

  assert.equal(brand.auditCount, 3);
  assert.equal(brand.completedCount, 2);
  assert.equal(brand.latest.id, 'running');
  assert.equal(brand.latestCompleted?.id, 'latest-done');
  assert.equal(brand.previousCompleted?.id, 'previous-done');
  assert.equal(brand.delta, 7.9);
  assert.equal(brand.latestScore, 56.8);
});

test('returns null delta when there is only one completed audit and keeps history chronological', () => {
  const [brand] = groupAuditsByBrand([
    audit({ id: 'newer', created_at: '2026-11-26T09:00:00Z', geo_total: 60 }),
    audit({ id: 'older', created_at: '2026-11-20T09:00:00Z', geo_total: 50 }),
  ]);

  assert.equal(brand.delta, 10);
  assert.deepEqual(brandProgressHistory(brand).map((item) => item.id), ['older', 'newer']);

  const [single] = groupAuditsByBrand([audit({ id: 'only', created_at: '2026-11-26T09:00:00Z', geo_total: 60 })]);
  assert.equal(single.delta, null);
  assert.equal(single.previousCompleted, null);
});

test('uses the most common brand name for a stable brand label', () => {
  const [brand] = groupAuditsByBrand([
    audit({ id: 'latest', created_at: '2026-11-27T09:00:00Z', geo_total: 51.8, config: { website_url: 'https://twendeesoft.com', brand_name: 'Twendee', market: 'Global' } }),
    audit({ id: 'older1', created_at: '2026-11-26T09:00:00Z', geo_total: 48.9, config: { website_url: 'https://twendeesoft.com', brand_name: 'Twendee Software', market: 'Global' } }),
    audit({ id: 'older2', created_at: '2026-11-25T09:00:00Z', geo_total: 48.4, config: { website_url: 'https://twendeesoft.com', brand_name: 'Twendee Software', market: 'Global' } }),
  ]);
  assert.equal(brand.name, 'Twendee Software');
});

test('computes momentum for a specific audit against the next older completed audit', () => {
  const [brand] = groupAuditsByBrand([
    audit({ id: 'new', created_at: '2026-11-26T09:00:00Z', geo_total: 60 }),
    audit({ id: 'mid', created_at: '2026-11-25T09:00:00Z', geo_total: 55 }),
    audit({ id: 'old', created_at: '2026-11-20T09:00:00Z', geo_total: 50 }),
  ]);
  assert.equal(momentumForAudit(brand, 'new'), 5);
  assert.equal(momentumForAudit(brand, 'mid'), 5);
  assert.equal(momentumForAudit(brand, 'old'), null);
});

test('brand history uses GEO totals even when discovery is zero or moves differently', () => {
  const [group] = groupAuditsByBrand([
    audit({ id: 'new', created_at: '2026-12-02', geo_total: 52, discovery_score: 0 }),
    audit({ id: 'old', created_at: '2026-12-01', geo_total: 47, discovery_score: 20 }),
  ]);
  assert.equal(group.latestScore, 52);
  assert.equal(group.previousScore, 47);
  assert.equal(group.delta, 5);
});
