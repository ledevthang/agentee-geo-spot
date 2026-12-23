import { siteMatePreview } from './siteMatePreview';
import type { AuditStatus } from '../types/audit';
import { AUDIT_LEVELS, inferAuditLevel } from './auditLevels';

export interface AuditListItem {
  id: string;
  is_sample?: boolean;
  person_key?: string;
  comparison_key?: string;
  personal?: import('./person').PersonalScore;
  config: {
    website_url: string;
    person_version?:2|3;
    entity_type?: 'business'|'person';
    person_profile?: import('../types/audit').PersonProfile;
    brand_aliases?: string[];
    competitors?: string[];
    brand_name: string;
    market: string;
    industry?: string;
    audit_level?: string;
    platforms?: string[];
    question_count?: number;
    repeat_count?: number;
  };
  status: AuditStatus;
  created_at: string;
  updated_at?: string;
  technical_score: number | null;
  geo_total: number | null;
  visibility_score: number | null;
  branded_score?: number | null;
  unbranded_score?: number | null;
  discovery_score?: number | null;
  brand_defense_score?: number | null;
  last_measured_at?: string;
  questions_count?: number;
  responses_count?: number;
}

export interface BrandGroup {
  key: string;
  name: string;
  websiteUrl: string;
  market: string;
  industry?: string;
  audits: AuditListItem[];
  latest: AuditListItem;
  latestCompleted: AuditListItem | null;
  previousCompleted: AuditListItem | null;
  latestScore: number | null;
  previousScore: number | null;
  delta: number | null;
  auditCount: number;
  completedCount: number;
  lastAuditAt: string;
  isSample: boolean;
}

export function brandKeyFromUrl(url: string): string {
  const trimmed = url.trim();
  try {
    const parsed = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
    const host = parsed.hostname.replace(/^www\./i, '').toLowerCase();
    const preview = siteMatePreview(parsed.href);
    return preview ? `${host}/geo-preview/${preview.siteId}` : host;
  } catch {
    return trimmed.toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0];
  }
}

function timeValue(value: string): number {
  const time = new Date(value).getTime();
  return Number.isFinite(time) ? time : 0;
}

function sortNewestFirst(a: AuditListItem, b: AuditListItem): number {
  return timeValue(b.created_at) - timeValue(a.created_at) || b.id.localeCompare(a.id);
}

export function groupAuditsByBrand(audits: AuditListItem[]): BrandGroup[] {
  const groups = new Map<string, AuditListItem[]>();

  for (const audit of audits) {
    const key = audit.config.entity_type==='person' ? audit.person_key || 'person-'+audit.id : brandKeyFromUrl(audit.config.website_url);
    const existing = groups.get(key);
    if (existing) existing.push(audit);
    else groups.set(key, [audit]);
  }

  return [...groups.entries()]
    .map(([key, items]) => {
      const sorted = [...items].sort(sortNewestFirst);
      const latest = sorted[0];
      const nameCounts = new Map<string, number>();
      for (const audit of sorted) {
        const name = audit.config.brand_name;
        nameCounts.set(name, (nameCounts.get(name) ?? 0) + 1);
      }
      let stableName = latest.config.brand_name;
      let bestCount = 0;
      for (const [name, count] of nameCounts) {
        if (count > bestCount) {
          bestCount = count;
          stableName = name;
        }
      }
      const headlineScore = (audit: AuditListItem) =>
        audit.geo_total;
      const completed = sorted.filter((audit) => headlineScore(audit) !== null);
      const latestCompleted = completed[0] ?? null;
      const previousCompleted = completed.slice(1).find(item=>item.comparison_key===latestCompleted?.comparison_key) ?? null;
      const latestScore = latestCompleted ? headlineScore(latestCompleted) : null;
      const previousScore = previousCompleted ? headlineScore(previousCompleted) : null;
      const delta =
        latestScore !== null && previousScore !== null
          ? Number((latestScore - previousScore).toFixed(1))
          : null;

      return {
        key,
        name: stableName,
        websiteUrl: latest.config.website_url,
        market: latest.config.market,
        industry: latest.config.industry,
        audits: sorted,
        latest,
        latestCompleted,
        previousCompleted,
        latestScore,
        previousScore,
        delta,
        auditCount: sorted.length,
        completedCount: completed.length,
        lastAuditAt: latest.created_at,
        isSample: sorted.some((audit) => audit.is_sample),
      } satisfies BrandGroup;
    })
    .sort((a, b) => timeValue(b.lastAuditAt) - timeValue(a.lastAuditAt) || a.name.localeCompare(b.name));
}

export function brandProgressHistory(brand: BrandGroup): AuditListItem[] {
  return brand.audits
    .filter((audit) => audit.geo_total !== null && (!brand.latest.person_key || audit.comparison_key===brand.latestCompleted?.comparison_key))
    .sort((a, b) => timeValue(a.created_at) - timeValue(b.created_at));
}

export function auditLevelLabel(config: {
  audit_level?: string;
  question_count?: number;
  repeat_count?: number;
}): string {
  return AUDIT_LEVELS[inferAuditLevel(config)].label;
}

export function momentumForAudit(brand: BrandGroup, auditId: string): number | null {
  const index = brand.audits.findIndex((audit) => audit.id === auditId);
  if (index < 0) return null;
  const current = brand.audits[index];
  const previous = brand.audits.slice(index + 1).find(
    (audit) => audit.geo_total !== null && audit.comparison_key === current.comparison_key
  );
  if (current.geo_total === null || previous?.geo_total == null) {
    return null;
  }
  return Number((current.geo_total - previous.geo_total).toFixed(1));
}
