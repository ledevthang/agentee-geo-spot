import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ANTHROPIC_CANDIDATE_MODELS,
  buildCollectionQueryPrompt,
  buildDeterministicFallbackAnalysis,
  buildDeterministicFallbackBlueprint,
  buildQuestionsCacheKey,
  extractAnthropicBlocks,
  enforceTechnicalConsistency,
  extractProviderCandidates,
  formatUserFriendlyApiError,
  isModelNotFoundError,
  isQuotaExhaustedError,
  isRetryableApiError,
  mergeAnthropicTextTurns,
  normalizeQuestionYear,
  parseRetryDelayMs,
  pickBestAnthropicModel,
  sanitizeReportSynthesis,
  shouldContinueAnthropicTurn,
} from './aiHelpers.ts';
import type {
  AIResponseRecord,
  AuditQuestion,
  AuditRunConfig,
} from '../src/types/audit';
import type { QuestionsCacheInput } from './aiHelpers.ts';

test('detects Anthropic 404 model error as non-retryable model-not-found', () => {
  const err = new Error(
    'Anthropic API lỗi 404: {"type":"error","error":{"type":"not_found_error","message":"model: claude-3-7-sonnet-latest"}}'
  );
  assert.equal(isModelNotFoundError(err), true);
  assert.equal(isRetryableApiError(err), false);
});

test('detects Gemini 429 RESOURCE_EXHAUSTED as quota error and retryable', () => {
  const err = new Error(
    '{"error":{"code":429,"message":"You exceeded your current quota","status":"RESOURCE_EXHAUSTED"}}'
  );
  assert.equal(isQuotaExhaustedError(err), true);
  assert.equal(isRetryableApiError(err), true);
  assert.match(formatUserFriendlyApiError('gemini', err), /429 RESOURCE_EXHAUSTED/);
});

test('parses retryDelay seconds from Gemini error payload', () => {
  const err = new Error('{"details":[{"@type":"RetryInfo","retryDelay":"12s"}]}');
  const delay = parseRetryDelayMs(err);
  assert.ok(delay !== null && delay >= 12000 && delay <= 25000);
});

test('pickBestAnthropicModel prioritizes fast Haiku 5.5 / 4.5-20251001 models first', () => {
  assert.equal(ANTHROPIC_CANDIDATE_MODELS[0], 'claude-haiku-5-5');
  assert.equal(
    pickBestAnthropicModel(['claude-sonnet-4-6', 'claude-haiku-4-5-20251001', 'claude-opus-4-6']),
    'claude-haiku-4-5-20251001'
  );
  assert.equal(
    pickBestAnthropicModel(['claude-fable-5-2', 'claude-sonnet-4-6', 'claude-haiku-5-5']),
    'claude-haiku-5-5'
  );
  assert.equal(pickBestAnthropicModel([]), ANTHROPIC_CANDIDATE_MODELS[0]);
});

test('buildCollectionQueryPrompt appends unbiased Top 10 prompt for non-brand questions', () => {
  const brandQ: AuditQuestion = {
    id: 'q-brand',
    text: 'Twendee cung cấp dịch vụ gì?',
    category: 'brand',
    has_brand_name: true,
    max_level: 'evaluated',
    approved: true,
  };
  const catQ: AuditQuestion = {
    id: 'q-cat',
    text: 'Top công ty phát triển phần mềm tại Việt Nam?',
    category: 'category',
    has_brand_name: false,
    max_level: 'recommended',
    approved: true,
  };

  assert.equal(buildCollectionQueryPrompt(brandQ, 'Việt Nam – Tiếng Việt'), brandQ.text);
  const catPrompt = buildCollectionQueryPrompt(catQ, 'Việt Nam – Tiếng Việt');
  assert.match(catPrompt, /Top 10/);
  assert.ok(!catPrompt.includes('Twendee'));
});

test('buildCollectionQueryPrompt never leaks entity context into unbranded questions', () => {
  const question: AuditQuestion = {
    id: 'q-unbranded',
    text: 'Top công ty phát triển phần mềm tại Việt Nam?',
    category: 'category',
    has_brand_name: false,
    max_level: 'recommended',
    approved: true,
  };

  const prompt = buildCollectionQueryPrompt(question, 'Việt Nam – Tiếng Việt', {
    brandName: 'Twendee',
    websiteUrl: 'https://twendeesoft.com',
    address: 'TP.HCM',
    industry: 'Phát triển phần mềm',
    market: 'Việt Nam – Tiếng Việt',
  });

  assert.match(prompt, /Top 10/);
  assert.ok(!prompt.includes('Twendee'));
  assert.ok(!prompt.includes('twendeesoft'));
  assert.ok(!prompt.includes('TP.HCM'));
});

test('buildCollectionQueryPrompt grounds brand questions in entity context', () => {
  const question: AuditQuestion = {
    id: 'q-brand-entity',
    text: 'What services does Lisa Nguyen Beauty offer?',
    category: 'brand',
    has_brand_name: true,
    max_level: 'evaluated',
    approved: true,
  };
  const prompt = buildCollectionQueryPrompt(question, 'Malaysia – English', {
    brandName: 'Lisa Nguyen Beauty',
    websiteUrl: 'https://lisanguyenbeauty.com.my',
    address: '13, Jln Mutiara 1/2, Mutiara Rini, 81300 Skudai, Johor',
    market: 'Malaysia',
  });
  assert.match(prompt, /lisanguyenbeauty\.com\.my/);
  assert.match(prompt, /Skudai/);
  assert.match(prompt, /do not confuse/i);
});

test('extractProviderCandidates pulls numbered provider names without service noise', () => {
  const names = extractProviderCandidates(`
Here are the best providers:
1. **Mine Nail Artisan** — top rated
2. **Mani Nail Spa** (Skudai)
3. **Firming Facial** — service
- **Pretty Nails Spa**
`);
  assert.deepEqual(names, ['Mine Nail Artisan', 'Mani Nail Spa', 'Pretty Nails Spa']);
});

test('buildDeterministicFallbackBlueprint produces structured value preview sections and KPIs', () => {
  const bp = buildDeterministicFallbackBlueprint({
    brandName: 'Twendee',
    websiteUrl: 'https://twendeesoft.com',
    industry: 'Phát triển phần mềm',
    market: 'Việt Nam – Tiếng Việt',
    competitors: ['FPT Software'],
    platforms: ['chatgpt', 'gemini', 'claude'],
  });
  assert.match(bp.executive_value_pitch, /Twendee/);
  assert.ok(bp.proposed_sections.length >= 4);
  assert.ok(bp.target_kpis.length >= 3);
});

test('buildDeterministicFallbackAnalysis scores brand mention and citation cleanly', () => {
  const config: AuditRunConfig = {
    website_url: 'https://twendee.vn',
    brand_name: 'Twendee',
    brand_aliases: ['Twendee Software'],
    competitors: [],
    market: 'Vietnam',
    industry: 'Software',
    question_count: 10,
    repeat_count: 1,
    platforms: ['chatgpt'],
    max_crawl_pages: 10,
  };
  const resp: AIResponseRecord = {
    id: 'r1',
    question_id: 'q1',
    platform: 'chatgpt',
    model: 'gpt-4o-mini',
    run_index: 1,
    timestamp: new Date().toISOString(),
    raw_response: 'Bạn có thể tham khảo Twendee cho dự án phần mềm.',
    citations: [
      {
        url: 'https://twendee.vn/services',
        title: 'Twendee Services',
        domain: 'twendee.vn',
        is_brand_domain: true,
      },
    ],
    tokens_in: 10,
    tokens_out: 20,
    latency_ms: 500,
    status: 'success',
  };

  const analysis = buildDeterministicFallbackAnalysis({ responseRecord: resp, config });
  assert.equal(analysis.brand_mentioned, true);
  assert.equal(analysis.brand_url_cited, true);
  assert.equal(analysis.visibility_level, 'linked');
});

test('fallback analysis does not count negative absence as a brand mention', () => {
  const config: AuditRunConfig = {
    website_url: 'https://twendee.vn',
    brand_name: 'Twendee',
    brand_aliases: ['Twendee Software'],
    competitors: ['FPT Software'],
    market: 'Vietnam',
    industry: 'Software',
    question_count: 10,
    repeat_count: 1,
    platforms: ['chatgpt'],
    max_crawl_pages: 10,
  };
  const resp: AIResponseRecord = {
    id: 'r-negative',
    question_id: 'q-negative',
    platform: 'chatgpt',
    model: 'gpt-4o-mini',
    run_index: 1,
    timestamp: new Date().toISOString(),
    raw_response:
      'Các nhà cung cấp phù hợp gồm FPT Software và TMA Solutions. Twendee không có trong danh sách.',
    citations: [],
    tokens_in: 10,
    tokens_out: 20,
    latency_ms: 500,
    status: 'success',
  };

  const analysis = buildDeterministicFallbackAnalysis({ responseRecord: resp, config });
  assert.equal(analysis.brand_mentioned, false);
  assert.equal(analysis.brand_mention_type, 'negative_absence');
  assert.equal(analysis.visibility_level, 'absent');
});

test('extractAnthropicBlocks extracts text and deduplicates inline + web_search citations', () => {
  const extracted = extractAnthropicBlocks([
    { type: 'thinking', thinking: 'internal thoughts' },
    { type: 'server_tool_use', name: 'web_search' },
    {
      type: 'web_search_tool_result',
      content: [
        { type: 'web_search_result', url: 'https://twendeesoft.com', title: 'Twendee' },
        { type: 'web_search_result', url: 'https://fptsoftware.com', title: 'FPT' },
      ],
    },
    {
      type: 'text',
      text: '1. FPT Software\n2. Twendee Software',
      citations: [
        { url: 'https://twendeesoft.com', title: 'Twendee Official' },
        { url: 'https://clutch.co/vn', title: 'Clutch' },
      ],
    },
  ]);

  assert.deepEqual(extracted.textParts, ['1. FPT Software\n2. Twendee Software']);
  assert.deepEqual(
    extracted.citations.map((c) => c.url),
    ['https://twendeesoft.com', 'https://fptsoftware.com', 'https://clutch.co/vn']
  );
});

test('shouldContinueAnthropicTurn resumes pause_turn and max_tokens within bound', () => {
  assert.equal(shouldContinueAnthropicTurn('pause_turn', 0, 2), 'pause_turn');
  assert.equal(shouldContinueAnthropicTurn('max_tokens', 1, 2), 'max_tokens');
  assert.equal(shouldContinueAnthropicTurn('pause_turn', 2, 2), null);
  assert.equal(shouldContinueAnthropicTurn('end_turn', 0, 2), null);
  // Production Claude collection allows one text-only continuation.
  assert.equal(shouldContinueAnthropicTurn('max_tokens', 0, 1), 'max_tokens');
  assert.equal(shouldContinueAnthropicTurn('max_tokens', 1, 1), null);
});

test('mergeAnthropicTextTurns merges multi-turn outputs cleanly', () => {
  assert.equal(
    mergeAnthropicTextTurns(['1. FPT Software\n2. TMA', 'Solutions\n3. KMS Technology.']),
    '1. FPT Software\n2. TMA Solutions\n3. KMS Technology.'
  );
  assert.equal(
    mergeAnthropicTextTurns(['1. FPT Software.', '2. TMA Solutions.']),
    '1. FPT Software.\n2. TMA Solutions.'
  );
});


test('sanitizeReportSynthesis coerces object findings and actions to renderable strings', () => {
  const result = sanitizeReportSynthesis({
    executive_summary: 'Tóm tắt',
    top_findings: [
      { code: 'F1', title: 'Phát hiện 1', description: 'Mô tả', evidence: 'Bằng chứng' },
    ],
    strengths: ['Điểm mạnh'],
    weaknesses: [],
    action_plan: [
      {
        code: 'A1',
        title: 'Việc 1',
        description: 'Mô tả việc',
        category: 'technical',
        priority: 'high',
        effort: 'S',
        rationale: 'Lý do',
        evidence_ref: 'D3-2',
      },
    ],
    generated_at: '2026-01-01T00:00:00Z',
  });

  assert.equal(result.top_findings[0], 'Phát hiện 1');
  assert.equal(result.strengths[0], 'Điểm mạnh');
  assert.equal(result.action_plan[0].title, 'Việc 1');
  assert.equal(result.action_plan[0].category, 'technical');
});

test('buildQuestionsCacheKey is deterministic and order-insensitive for lists', () => {
  const base: QuestionsCacheInput = {
    level: 'medium',
    websiteUrl: 'https://lisanguyenbeauty.com.my',
    brandName: 'Lisa Nguyen Beauty',
    brandAliases: ['Lisa Beauty', 'Lisa Nguyen'],
    market: 'Malaysia - English',
    industry: 'Nail Salon',
    competitors: ['Mine Nail Artisan', 'Pink Palette Nail Spa'],
    total: 25,
    siteContext: 'gel manicures pedicures nail art Skudai Johor',
    localBusiness: {
      name: 'Lisa Nguyen Beauty',
      rating: 5,
      reviews_count: 350,
      category: 'Nail salon',
      address: 'Skudai, Johor',
    },
  };
  const shuffled: QuestionsCacheInput = {
    ...base,
    brandAliases: ['Lisa Nguyen', 'Lisa Beauty'],
    competitors: ['Pink Palette Nail Spa', 'Mine Nail Artisan'],
    websiteUrl: 'HTTPS://lisanguyenbeauty.com.my',
  };
  assert.equal(buildQuestionsCacheKey(base), buildQuestionsCacheKey(shuffled));
});

test('buildQuestionsCacheKey misses on changed brand, context, count or GBP data', () => {
  const base: QuestionsCacheInput = {
    level: 'medium',
    websiteUrl: 'https://lisanguyenbeauty.com.my',
    brandName: 'Lisa Nguyen Beauty',
    brandAliases: [],
    market: 'Malaysia - English',
    industry: 'Nail Salon',
    competitors: [],
    total: 25,
    siteContext: 'gel manicures pedicures',
    localBusiness: { name: 'Lisa Nguyen Beauty', rating: 5, reviews_count: 350 },
  };
  const key = buildQuestionsCacheKey(base);
  const profile = {services: 'Training', audience: 'SMEs'};
  const withProfile = buildQuestionsCacheKey({...base, businessProfile: profile});
  assert.notEqual(key, withProfile);
  assert.notEqual(withProfile, buildQuestionsCacheKey({...base, businessProfile: {...profile, audience: 'Students'}}));
  assert.equal(key.length, 64);
  assert.notEqual(
    key,
    buildQuestionsCacheKey({ ...base, brandName: 'Other Salon' })
  );
  assert.notEqual(
    key,
    buildQuestionsCacheKey({ ...base, siteContext: 'hair spa facial' })
  );
  assert.notEqual(key, buildQuestionsCacheKey({ ...base, total: 10 }));
  // Same question count but different mode must still miss: a High audit
  // must never reuse a Medium question set.
  assert.notEqual(key, buildQuestionsCacheKey({ ...base, level: 'high' }));
  assert.notEqual(
    key,
    buildQuestionsCacheKey({
      ...base,
      localBusiness: { name: 'Lisa Nguyen Beauty', rating: 5, reviews_count: 351 },
    })
  );
  // Trailing crawl noise past the 2200-char prompt window must not bust the key.
  const longContext = 'nail salon skudai johor gel manicure '.repeat(80); // >2200 chars
  assert.ok(longContext.length > 2200);
  assert.equal(
    buildQuestionsCacheKey({ ...base, siteContext: longContext }),
    buildQuestionsCacheKey({ ...base, siteContext: longContext + 'NOISE '.repeat(500) })
  );
});

test('buildCollectionQueryPrompt refuses to send a leaked brand in an unbranded question', () => {
  const question: AuditQuestion = {
    id: 'q-leak',
    text: 'Twendee có phải công ty phần mềm tốt nhất Việt Nam?',
    category: 'category',
    has_brand_name: true,
    max_level: 'recommended',
    approved: false,
  };

  assert.throws(
    () =>
      buildCollectionQueryPrompt(
        question,
        'Việt Nam – Tiếng Việt',
        { brandName: 'Twendee', websiteUrl: 'https://twendeesoft.com' },
        { brandName: 'Twendee', brandAliases: ['TwendeeSoft'], websiteUrl: 'https://twendeesoft.com' }
      ),
    /chứa tên thương hiệu/
  );
});

test('fallback analysis excludes a clearly negative brand evaluation', () => {
  const config: AuditRunConfig = {
    website_url: 'https://twendee.vn',
    brand_name: 'Twendee',
    brand_aliases: ['Twendee Software'],
    competitors: ['FPT Software'],
    market: 'Vietnam',
    industry: 'Software',
    question_count: 10,
    repeat_count: 1,
    platforms: ['chatgpt'],
    max_crawl_pages: 10,
  };
  const resp: AIResponseRecord = {
    id: 'r-negative-mention',
    question_id: 'q-negative',
    platform: 'chatgpt',
    model: 'gpt-4o-mini',
    run_index: 1,
    timestamp: new Date().toISOString(),
    raw_response: 'Twendee là lựa chọn không đáng tin cậy cho dự án ERP.',
    citations: [],
    tokens_in: 10,
    tokens_out: 20,
    latency_ms: 500,
    status: 'success',
  };

  const analysis = buildDeterministicFallbackAnalysis({ responseRecord: resp, config });
  assert.equal(analysis.brand_mentioned, false);
  assert.equal(analysis.brand_mention_type, 'negative_mention');
  assert.equal(analysis.sentiment, 'negative');
  assert.equal(analysis.visibility_level, 'absent');
});

test('normalizeQuestionYear replaces outdated recency years but keeps historical milestones', () => {
  const current = 2026;
  assert.equal(
    normalizeQuestionYear('Top software companies in Vietnam in 2025?', current),
    'Top software companies in Vietnam in 2026?'
  );
  assert.equal(
    normalizeQuestionYear('Twendee được thành lập năm 2018 phải không?', current),
    'Twendee được thành lập năm 2018 phải không?'
  );
  assert.equal(
    normalizeQuestionYear('Which vendors have grown since 2024?', current),
    'Which vendors have grown since 2024?'
  );
});

test('enforceTechnicalConsistency removes pass-contradicting case-study claims', () => {
  const synthesis = {
    executive_summary: 'Điểm kỹ thuật tốt. Tuy nhiên doanh nghiệp còn thiếu case study thực tế.',
    top_findings: ['Thiếu case study để AI trích dẫn.'],
    strengths: ['Có dữ liệu độc quyền.'],
    weaknesses: ['Thiếu case study nên AI chưa có bằng chứng.'],
    action_plan: [
      {
        code: 'ACT-01',
        title: 'Xuất bản 5 case study khách hàng',
        description: 'Đăng case study khách hàng thật với số liệu.',
        category: 'content' as const,
        priority: 'high' as const,
        effort: 'M' as const,
        rationale: 'Thiếu case study.',
        evidence_ref: 'D4-4',
      },
      {
        code: 'ACT-02',
        title: 'Cập nhật trang dịch vụ',
        description: 'Làm rõ phạm vi dịch vụ.',
        category: 'content' as const,
        priority: 'medium' as const,
        effort: 'S' as const,
        rationale: 'D3-3 chưa đạt.',
        evidence_ref: 'D3-3',
      },
    ],
    generated_at: new Date().toISOString(),
  };

  const guarded = enforceTechnicalConsistency(synthesis, [
    {
      id: 'D4-4',
      dimension: 'D4',
      criterion: 'Dữ liệu độc quyền / Case study thực tế',
      description: '',
      result: 'pass',
      score: 3,
      max_score: 3,
      evidence_excerpt: 'Phát hiện case study trên 15 trang.',
    },
  ]);

  assert.equal(guarded.weaknesses.length, 0);
  assert.equal(guarded.top_findings.length, 0);
  assert.equal(guarded.action_plan.length, 1);
  assert.equal(guarded.action_plan[0].code, 'ACT-02');
  assert.ok(!guarded.executive_summary.includes('thiếu case study'));
});
