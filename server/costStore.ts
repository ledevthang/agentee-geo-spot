import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { calculateUsageCost, summarizeOrgCosts } from '../src/lib/cost.ts';
import type {
  AiCostEvent,
  AiPricingConfig,
  CostGroup,
  CostProvider,
  CostPurpose,
  CostReport,
  CostReportFilters,
  CostSource,
  OrgCostOverview,
} from '../src/types/cost';
import type { AIResponseRecord, AuditRunConfig } from '../src/types/audit';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const EVENTS_FILE = path.join(DATA_DIR, 'ai-cost-events.json');
const RUNTIME_PRICING_FILE = path.join(DATA_DIR, 'ai-pricing.json');
const BUNDLED_PRICING_FILE = path.resolve(process.cwd(), 'config/ai-pricing.json');
const PRICING_FILE = fs.existsSync(RUNTIME_PRICING_FILE)
  ? RUNTIME_PRICING_FILE
  : BUNDLED_PRICING_FILE;

const EMPTY_PRICING: AiPricingConfig = {
  version: 'missing',
  currency: 'USD',
  models: [],
};

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
}

function atomicWrite(filePath: string, value: unknown): void {
  ensureDataDir();
  const temp = `${filePath}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(value, null, 2), 'utf-8');
  fs.renameSync(temp, filePath);
}

function eventId(): string {
  return `cost-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
}

function roundMoney(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

export function providerForPlatform(platform: string, model: string): CostProvider {
  if (platform === 'dataforseo' || platform === 'google_ai_mode') return 'dataforseo';
  if (platform === 'chatgpt' || model.toLowerCase().startsWith('gpt-')) return 'openai';
  if (platform === 'claude' || model.toLowerCase().startsWith('claude-')) return 'anthropic';
  if (platform === 'gemini' || model.toLowerCase().includes('gemini')) return 'google';
  if (platform === 'deepseek') {
    return model.includes('/') || model.includes(':online') ? 'openrouter' : 'deepseek';
  }
  if (model.includes('/')) return 'openrouter';
  return 'opencode-go';
}

export class CostStore {
  private events: AiCostEvent[] = [];
  private pricing: AiPricingConfig = EMPTY_PRICING;
  private loaded = false;

  private ensureLoaded(): void {
    if (this.loaded) return;
    this.loaded = true;
    try {
      if (fs.existsSync(EVENTS_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(EVENTS_FILE, 'utf-8')) as unknown;
        if (Array.isArray(parsed)) {
          this.events = parsed.filter(
            (event): event is AiCostEvent =>
              Boolean(event) &&
              typeof event === 'object' &&
              typeof (event as AiCostEvent).id === 'string' &&
              typeof (event as AiCostEvent).total_cost_usd === 'number'
          );
        }
      }
    } catch {
      this.events = [];
    }
    try {
      if (fs.existsSync(PRICING_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(PRICING_FILE, 'utf-8')) as AiPricingConfig;
        if (parsed && Array.isArray(parsed.models)) this.pricing = parsed;
      }
    } catch {
      this.pricing = EMPTY_PRICING;
    }
  }

  getPricing(): AiPricingConfig {
    this.ensureLoaded();
    return this.pricing;
  }

  list(): AiCostEvent[] {
    this.ensureLoaded();
    return [...this.events];
  }

  append(event: AiCostEvent): AiCostEvent {
    this.ensureLoaded();
    this.events.push(event);
    atomicWrite(EVENTS_FILE, this.events);
    return event;
  }

  upsert(event: AiCostEvent): AiCostEvent {
    this.ensureLoaded();
    const index = this.events.findIndex((item) => item.id === event.id);
    if (index >= 0) this.events[index] = event;
    else this.events.push(event);
    atomicWrite(EVENTS_FILE, this.events);
    return event;
  }

  has(id: string): boolean {
    this.ensureLoaded();
    return this.events.some((event) => event.id === id);
  }
}

export const costStore = new CostStore();

export function createCostEvent(params: {
  orgId: string;
  auditId?: string;
  brandName?: string;
  auditLevel?: AuditRunConfig['audit_level'];
  platform: string;
  model: string;
  purpose: CostPurpose;
  questionId?: string;
  responseId?: string;
  status: 'success' | 'error';
  usage: {
    input_tokens: number;
    output_tokens: number;
    cache_read_tokens?: number;
    cache_write_tokens?: number;
    web_search_count?: number;
    provider_cost_usd?: number;
  };
  errorMessage?: string;
  timestamp?: string;
}): AiCostEvent {
  const pricing = costStore.getPricing();
  const provider = providerForPlatform(params.platform, params.model);
  const calculated = calculateUsageCost({
    provider,
    model: params.model,
    usage: params.usage,
    pricing,
  });
  const event: AiCostEvent = {
    id: eventId(),
    timestamp: params.timestamp ?? new Date().toISOString(),
    org_id: params.orgId,
    audit_id: params.auditId,
    brand_name: params.brandName,
    audit_level: params.auditLevel,
    provider,
    platform: params.platform,
    model: params.model,
    purpose: params.purpose,
    question_id: params.questionId,
    response_id: params.responseId,
    status: params.status,
    usage: {
      input_tokens: Math.max(0, Math.round(params.usage.input_tokens)),
      output_tokens: Math.max(0, Math.round(params.usage.output_tokens)),
      cache_read_tokens: Math.max(0, Math.round(params.usage.cache_read_tokens ?? 0)),
      cache_write_tokens: Math.max(0, Math.round(params.usage.cache_write_tokens ?? 0)),
      web_search_count: Math.max(0, Math.round(params.usage.web_search_count ?? 0)),
      provider_cost_usd: params.usage.provider_cost_usd,
    },
    pricing_version: calculated.pricing_version,
    line_items: calculated.line_items,
    total_cost_usd: calculated.total_cost_usd,
    cost_source: calculated.cost_source,
    error_message: params.errorMessage,
  };
  return event;
}

export function recordCollectionCost(params: {
  orgId: string;
  auditId: string;
  config: AuditRunConfig;
  response: AIResponseRecord;
  questionId?: string;
}): AiCostEvent | null {
  // Cache hits have zero tokens and zero provider cost; do not pollute the
  // ledger with unknown-price events for them.
  if (
    params.response.status === 'success' &&
    params.response.tokens_in === 0 &&
    params.response.tokens_out === 0 &&
    !params.response.provider_cost_usd
  ) {
    return null;
  }
  const event = createCostEvent({
    orgId: params.orgId,
    auditId: params.auditId,
    brandName: params.config.brand_name,
    auditLevel: params.config.audit_level,
    platform: params.response.platform,
    model: params.response.model,
    purpose: 'collect',
    questionId: params.questionId ?? params.response.question_id,
    responseId: params.response.id,
    status: params.response.status === 'success' ? 'success' : 'error',
    usage: {
      input_tokens: params.response.tokens_in,
      output_tokens: params.response.tokens_out,
      cache_read_tokens: params.response.cache_read_tokens,
      cache_write_tokens: params.response.cache_write_tokens,
      web_search_count: params.response.web_search_count,
      provider_cost_usd: params.response.provider_cost_usd,
    },
    errorMessage: params.response.error_message,
    timestamp: params.response.timestamp,
  });
  return costStore.append(event);
}

function matchesFilter(event: AiCostEvent, filters: CostReportFilters): boolean {
  if (filters.from && event.timestamp < filters.from) return false;
  if (filters.to && event.timestamp > filters.to) return false;
  if (filters.org_id && event.org_id !== filters.org_id) return false;
  if (filters.audit_id && event.audit_id !== filters.audit_id) return false;
  if (filters.brand) {
    const haystack = `${event.brand_name ?? ''} ${event.audit_id ?? ''}`.toLowerCase();
    if (!haystack.includes(filters.brand.toLowerCase())) return false;
  }
  if (filters.model) {
    const haystack = `${event.provider} ${event.model}`.toLowerCase();
    if (!haystack.includes(filters.model.toLowerCase())) return false;
  }
  if (filters.provider && event.provider !== filters.provider) return false;
  if (filters.purpose && event.purpose !== filters.purpose) return false;
  if (filters.status && event.status !== filters.status) return false;
  return true;
}

function groupEvents(
  events: AiCostEvent[],
  keyOf: (event: AiCostEvent) => string,
  labelOf: (event: AiCostEvent) => string
): CostGroup[] {
  const map = new Map<string, CostGroup>();
  for (const event of events) {
    const key = keyOf(event) || 'unknown';
    const existing = map.get(key) ?? {
      key,
      label: labelOf(event) || key,
      cost_usd: 0,
      calls: 0,
    };
    existing.cost_usd = roundMoney(existing.cost_usd + event.total_cost_usd);
    existing.calls += 1;
    map.set(key, existing);
  }
  return Array.from(map.values()).sort((a, b) => b.cost_usd - a.cost_usd);
}

export function buildCostReport(
  filters: CostReportFilters = {},
  limit = 500
): CostReport {
  const pricing = costStore.getPricing();
  const events = costStore
    .list()
    .filter((event) => matchesFilter(event, filters))
    .sort((a, b) => b.timestamp.localeCompare(a.timestamp));

  const totals = events.reduce(
    (acc, event) => {
      acc.cost_usd += event.total_cost_usd;
      acc.calls += 1;
      acc.input_tokens += event.usage.input_tokens;
      acc.output_tokens += event.usage.output_tokens;
      acc.cache_read_tokens += event.usage.cache_read_tokens ?? 0;
      acc.cache_write_tokens += event.usage.cache_write_tokens ?? 0;
      acc.web_search_count += event.usage.web_search_count ?? 0;
      if (event.cost_source === 'unknown') acc.unknown_calls += 1;
      return acc;
    },
    {
      cost_usd: 0,
      calls: 0,
      input_tokens: 0,
      output_tokens: 0,
      cache_read_tokens: 0,
      cache_write_tokens: 0,
      web_search_count: 0,
      unknown_calls: 0,
    }
  );
  totals.cost_usd = roundMoney(totals.cost_usd);

  const byModel = groupEvents(
    events,
    (event) => `${event.provider}:${event.model}`,
    (event) => `${event.provider} · ${event.model}`
  );
  const byProvider = groupEvents(
    events,
    (event) => event.provider,
    (event) => event.provider
  );
  const byPurpose = groupEvents(
    events,
    (event) => event.purpose,
    (event) => event.purpose
  );
  const byAudit = groupEvents(
    events,
    (event) => event.audit_id ?? 'no-audit',
    (event) =>
      event.audit_id
        ? `${event.brand_name ?? 'Không rõ brand'} · ${event.audit_id}`
        : 'Không gắn audit'
  );
  const byDay = groupEvents(
    events,
    (event) => event.timestamp.slice(0, 10),
    (event) => event.timestamp.slice(0, 10)
  );

  return {
    totals,
    groups: {
      by_model: byModel,
      by_provider: byProvider,
      by_purpose: byPurpose,
      by_audit: byAudit,
      by_day: byDay,
    },
    events: events.slice(0, limit),
    pricing_version: pricing.version,
    generated_at: new Date().toISOString(),
  };
}

export function costSourceLabels(): Record<CostSource, string> {
  return {
    metered: 'Provider-reported',
    estimated: 'Ước tính theo bảng giá',
    unknown: 'Chưa có giá',
  };
}

export function buildOrgCostOverview(
  filters: CostReportFilters = {}
): OrgCostOverview {
  const events = costStore
    .list()
    .filter((event) => matchesFilter(event, filters))
    .sort((a, b) => a.timestamp.localeCompare(b.timestamp));
  return summarizeOrgCosts(events);
}
