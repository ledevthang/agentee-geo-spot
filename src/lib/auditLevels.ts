import type { AIPlatform, AuditLevel, ServerCapabilities } from '../types/audit';

export interface AuditLevelConfig {
  level: AuditLevel;
  label: string;
  description: string;
  question_count: number;
  repeat_count: number;
  max_crawl_pages: number;
  max_platforms: number;
  default_platforms: number;
  retry_question_count: number;
  retry_runs: number;
}

export const AUDIT_LEVELS: Record<AuditLevel, AuditLevelConfig> = {
  low: {
    level: 'low',
    label: 'Low',
    description: '10 câu · 1 lượt · 2 AI · 15 trang',
    question_count: 10,
    repeat_count: 1,
    max_crawl_pages: 15,
    max_platforms: 2,
    default_platforms: 2,
    retry_question_count: 0,
    retry_runs: 0,
  },
  medium: {
    level: 'medium',
    label: 'Medium',
    description: '25 câu · 1 lượt · 3 AI · 60 trang',
    question_count: 25,
    repeat_count: 1,
    max_crawl_pages: 60,
    max_platforms: 3,
    default_platforms: 3,
    retry_question_count: 0,
    retry_runs: 0,
  },
  high: {
    level: 'high',
    label: 'High',
    description: '50 câu · 1 lượt + retry 10 câu · 3 AI · 200 trang',
    question_count: 50,
    repeat_count: 1,
    max_crawl_pages: 200,
    max_platforms: 3,
    default_platforms: 3,
    retry_question_count: 10,
    retry_runs: 2,
  },
};

export const AUDIT_LEVEL_ORDER: AuditLevel[] = ['low', 'medium', 'high'];
export const DEFAULT_AUDIT_LEVEL: AuditLevel = 'medium';

export const AUDIT_LEVEL_TIME: Record<AuditLevel, string> = {
  low: '~2–3 phút',
  medium: '~8–12 phút',
  high: '~25–35 phút',
};

export const AUDIT_PLATFORMS: Array<{ id: AIPlatform; label: string }> = [
  { id: 'gemini', label: 'Gemini (Google Search)' },
  { id: 'chatgpt', label: 'ChatGPT (Web Search)' },
  { id: 'claude', label: 'Claude (Web Search)' },
  { id: 'google_ai_mode', label: 'Google AI Mode' },
  { id: 'deepseek', label: 'DeepSeek (Web Search)' },
];

export function normalizeAuditLevel(value: unknown): AuditLevel {
  return value === 'low' || value === 'medium' || value === 'high'
    ? value
    : DEFAULT_AUDIT_LEVEL;
}

export function getAuditLevelConfig(value: unknown): AuditLevelConfig {
  return AUDIT_LEVELS[normalizeAuditLevel(value)];
}

export function inferAuditLevel(config: {
  audit_level?: unknown;
  question_count?: number;
  repeat_count?: number;
}): AuditLevel {
  if (config.audit_level === 'low' || config.audit_level === 'medium' || config.audit_level === 'high') {
    return config.audit_level;
  }
  const questions = Number(config.question_count) || 0;
  const repeats = Number(config.repeat_count) || 1;
  if (questions >= 50 || repeats >= 3) return 'high';
  if (questions >= 25 || repeats >= 2) return 'medium';
  return 'low';
}

export function getSearchBudget(_value: unknown): number {
  // One web-search call per request. If Claude is cut off, the continuation
  // is text-only, so a High audit cannot silently multiply paid searches.
  return 1;
}

export function estimateResponseCount(value: unknown, platformCount: number): number {
  const config = AUDIT_LEVELS[normalizeAuditLevel(value)];
  const platforms = Math.max(0, Math.floor(platformCount));
  const base = config.question_count * config.repeat_count * platforms;
  const retry = config.retry_question_count * config.retry_runs * platforms;
  return base + retry;
}

const DEFAULT_PLATFORM_PRIORITY: AIPlatform[] = ['chatgpt', 'claude', 'deepseek', 'gemini'];
const LOW_PLATFORM_PRIORITY: AIPlatform[] = ['chatgpt', 'deepseek', 'claude', 'gemini'];

export function getAvailablePlatforms(capabilities: ServerCapabilities): AIPlatform[] {
  return AUDIT_PLATFORMS.map(({ id }) => id).filter((platform) => capabilities[platform]);
}

export function preferredPlatformsForLevel(
  level: AuditLevel,
  capabilities: ServerCapabilities
): AIPlatform[] {
  const config = AUDIT_LEVELS[level];
  const priority = level === 'low' ? LOW_PLATFORM_PRIORITY : DEFAULT_PLATFORM_PRIORITY;
  const available = getAvailablePlatforms(capabilities);
  return priority
    .filter((platform) => available.includes(platform))
    .slice(0, config.default_platforms);
}

export function normalizePlatformsForLevel(
  requested: AIPlatform[],
  level: AuditLevel,
  capabilities: ServerCapabilities
): AIPlatform[] {
  const config = AUDIT_LEVELS[level];
  const available = getAvailablePlatforms(capabilities);
  const preferred = preferredPlatformsForLevel(level, capabilities);
  const selected = Array.from(new Set(requested)).filter(
    (platform): platform is AIPlatform =>
      available.includes(platform)
  );

  if (selected.length === 0) {
    return preferred;
  }

  if (selected.length <= config.max_platforms) return selected;

  // Over the mode budget: prefer the mode's standard platform set, then fill
  // any remaining slot from the caller's selection.
  const remainder = selected.filter((platform) => !preferred.includes(platform));
  return [...preferred, ...remainder].slice(0, config.max_platforms);
}

export function toggleAuditPlatform(
  platforms: AIPlatform[],
  clicked: AIPlatform,
  limit: number,
  pending: AIPlatform | null
): { platforms: AIPlatform[]; pending: AIPlatform | null } {
  if (platforms.includes(clicked)) {
    return {
      platforms: pending
        ? platforms.map(id => id === clicked ? pending : id)
        : platforms.filter(id => id !== clicked),
      pending: null,
    };
  }
  if (platforms.length >= limit) {
    return { platforms, pending: clicked === pending ? null : clicked };
  }
  return { platforms: [...platforms, clicked], pending: null };
}
