import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AUDIT_LEVELS,
  DEFAULT_AUDIT_LEVEL,
  getAuditLevelConfig,
  estimateResponseCount,
  getSearchBudget,
  inferAuditLevel,
  normalizeAuditLevel,
  normalizePlatformsForLevel,
  preferredPlatformsForLevel,
  toggleAuditPlatform,
} from './auditLevels';
import type { ServerCapabilities } from '../types/audit';

const allCapabilities: ServerCapabilities = {
  gemini: false,
  chatgpt: true,
  claude: true,
  deepseek: true,
  google_ai_mode: false,
  preferred: 'claude',
};

test('maps low/medium/high to question, repeat and crawl counts', () => {
  assert.equal(getAuditLevelConfig('low').question_count, 10);
  assert.equal(getAuditLevelConfig('low').repeat_count, 1);
  assert.equal(getAuditLevelConfig('low').max_crawl_pages, 15);
  assert.equal(getAuditLevelConfig('low').max_platforms, 2);
  assert.equal(getAuditLevelConfig('low').default_platforms, 2);
  assert.equal(getAuditLevelConfig('low').retry_question_count, 0);

  assert.equal(getAuditLevelConfig('medium').question_count, 25);
  assert.equal(getAuditLevelConfig('medium').repeat_count, 1);
  assert.equal(getAuditLevelConfig('medium').max_crawl_pages, 60);
  assert.equal(getAuditLevelConfig('medium').max_platforms, 3);

  assert.equal(getAuditLevelConfig('high').question_count, 50);
  assert.equal(getAuditLevelConfig('high').repeat_count, 1);
  assert.equal(getAuditLevelConfig('high').max_crawl_pages, 200);
  assert.equal(getAuditLevelConfig('high').max_platforms, 3);
  assert.equal(getAuditLevelConfig('high').retry_question_count, 10);
  assert.equal(getAuditLevelConfig('high').retry_runs, 2);
});

test('preferred platforms respect the mode budget', () => {
  assert.deepEqual(preferredPlatformsForLevel('low', allCapabilities), [
    'chatgpt',
    'deepseek',
  ]);
  assert.deepEqual(preferredPlatformsForLevel('medium', allCapabilities), [
    'chatgpt',
    'claude',
    'deepseek',
  ]);
  assert.deepEqual(preferredPlatformsForLevel('high', allCapabilities), [
    'chatgpt',
    'claude',
    'deepseek',
  ]);
});

test('infers legacy audit levels from old question/repeat config', () => {
  assert.equal(inferAuditLevel({ question_count: 10, repeat_count: 1 }), 'low');
  assert.equal(inferAuditLevel({ question_count: 25, repeat_count: 2 }), 'medium');
  assert.equal(inferAuditLevel({ question_count: 50, repeat_count: 3 }), 'high');
  assert.equal(inferAuditLevel({ audit_level: 'low', question_count: 50, repeat_count: 3 }), 'low');
});

test('estimates response counts for the agency mode matrix', () => {
  assert.equal(estimateResponseCount('low', 2), 20);
  assert.equal(estimateResponseCount('low', 3), 30);
  assert.equal(estimateResponseCount('medium', 3), 75);
  assert.equal(estimateResponseCount('high', 3), 210);
  assert.equal(estimateResponseCount('high', 1), 70);
});

test('search budget is one for low/medium and two for high', () => {
  assert.equal(getSearchBudget('low'), 1);
  assert.equal(getSearchBudget('medium'), 1);
  assert.equal(getSearchBudget('high'), 1);
  assert.equal(getSearchBudget(undefined), 1);
});

test('normalizes requested platforms with availability and mode cap', () => {
  // Low is hard-capped at 2 AI: a 3-platform request is trimmed to the
  // mode's standard set (ChatGPT + DeepSeek), saving ~1/3 paid calls.
  assert.deepEqual(
    normalizePlatformsForLevel(['chatgpt', 'claude', 'deepseek'], 'low', allCapabilities),
    ['chatgpt', 'deepseek']
  );
  assert.deepEqual(
    normalizePlatformsForLevel(['claude', 'gemini', 'chatgpt'], 'low', allCapabilities),
    ['claude', 'chatgpt']
  );
  assert.deepEqual(
    normalizePlatformsForLevel(['chatgpt', 'claude', 'deepseek'], 'high', allCapabilities),
    ['chatgpt', 'claude', 'deepseek']
  );
  assert.deepEqual(
    normalizePlatformsForLevel(['gemini', 'deepseek'], 'medium', allCapabilities),
    ['deepseek']
  );
  assert.deepEqual(
    normalizePlatformsForLevel([], 'low', allCapabilities),
    ['chatgpt', 'deepseek']
  );
  assert.deepEqual(
    normalizePlatformsForLevel(
      ['chatgpt'],
      'medium',
      { ...allCapabilities, claude: false, deepseek: false }
    ),
    ['chatgpt']
  );
});

test('normalizes missing or invalid levels to medium', () => {
  assert.equal(normalizeAuditLevel(undefined), DEFAULT_AUDIT_LEVEL);
  assert.equal(normalizeAuditLevel('unknown'), DEFAULT_AUDIT_LEVEL);
  assert.equal(normalizeAuditLevel(null), DEFAULT_AUDIT_LEVEL);
});

test('accepts explicit low/high levels', () => {
  assert.equal(normalizeAuditLevel('low'), 'low');
  assert.equal(normalizeAuditLevel('high'), 'high');
  assert.equal(AUDIT_LEVELS.high.level, 'high');
});

test('Google AI Mode stays opt-in and is distinct from Gemini', () => {
  const caps = { ...allCapabilities, gemini: true, google_ai_mode: true };
  assert.deepEqual(normalizePlatformsForLevel(['gemini', 'google_ai_mode'], 'low', caps),
    ['gemini', 'google_ai_mode']);
  const limited = { ...caps, claude: false, deepseek: false, gemini: false };
  assert.deepEqual(normalizePlatformsForLevel([], 'high', limited), ['chatgpt']);
  assert.deepEqual(normalizePlatformsForLevel(['google_ai_mode'], 'high', limited), ['google_ai_mode']);
});

test('Google AI Mode can replace a chosen platform at the limit or be added directly', () => {
  const full = toggleAuditPlatform(['chatgpt', 'claude'], 'google_ai_mode', 2, null);
  assert.deepEqual(full, { platforms: ['chatgpt', 'claude'], pending: 'google_ai_mode' });
  assert.deepEqual(toggleAuditPlatform(full.platforms, 'google_ai_mode', 2, full.pending),
    { platforms: full.platforms, pending: null });
  const swapped = toggleAuditPlatform(full.platforms, 'claude', 2, full.pending);
  assert.deepEqual(swapped, { platforms: ['chatgpt', 'google_ai_mode'], pending: null });
  assert.deepEqual(toggleAuditPlatform(['chatgpt'], 'google_ai_mode', 2, null), swapped);
  assert.deepEqual(toggleAuditPlatform(swapped.platforms, 'google_ai_mode', 2, null),
    { platforms: ['chatgpt'], pending: null });
});
