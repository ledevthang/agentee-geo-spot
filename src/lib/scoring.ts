import {usesPersonalReport} from './person.ts';
import { personalScore } from './person.ts';
import { siteMatePreview } from './siteMatePreview';
import type {
  AIPlatform,
  AIResponseRecord,
  AuditQuestion,
  AuditScores,
  CitationItem,
  CompetitorSummary,
  PlatformCoverageStatus,
  PlatformSampleLedger,
  PlatformTelemetry,
  QAAgreementMetrics,
  QuestionCategory,
  SampleExclusionReason,
  ScopeScore,
  VisibilityLevel,
} from '../types/audit';
import { canonicalCompetitor, isLikelyCompetitor } from './competitors.ts';

export const SCORING_RULES = {
  version: 'geo-scoring-v2',
  answerScore:
    'Điểm một câu trả lời = điểm của mức hiển thị đạt được / điểm tối đa của câu hỏi × 100.',
  visibilityScore:
    'Điểm hiển thị = trung bình cộng điểm từng câu trả lời hợp lệ trong mẫu tính điểm.',
  discoveryScore:
    'Điểm khám phá = trung bình điểm các câu trả lời thuộc câu hỏi chưa chứa tên thương hiệu.',
  brandDefenseScore:
    'Điểm phòng thủ = trung bình điểm các câu trả lời thuộc câu hỏi có chứa tên thương hiệu.',
  geoTotal: 'Điểm GEO cũ = 40% điểm kỹ thuật + 60% điểm hiển thị toàn bộ mẫu (chỉ giữ để tương thích).',
  mentionedRate:
    'Tỷ lệ được nhắc = số câu trả lời có nhắc trung tính/đánh giá/gợi ý / số câu trả lời hợp lệ. Câu phủ định hoặc nói thương hiệu vắng mặt không được tính.',
  recommendedRate:
    'Tỷ lệ được gợi ý = số câu trả lời có recommendation_strength ≥ 2 / số câu trả lời hợp lệ.',
  shareOfMentions:
    'Thị phần nhắc = lượt nhắc của thương hiệu / tổng lượt nhắc của tất cả thương hiệu trong cùng mẫu; khác với tỷ lệ được nhắc.',
  confidenceInterval:
    'Sai số 95% = 1,96 × độ lệch chuẩn / √n; ưu tiên tính trên trung bình từng lần chạy, nếu chỉ có 1 lần thì tính trên điểm từng câu trả lời.',
} as const;

const EXCLUSION_LABELS: Record<string, string> = {
  missing_key: 'Thiếu API key',
  auth: 'Lỗi xác thực API key',
  credit: 'Hết credit / số dư tài khoản',
  quota: 'Vượt quota / giới hạn tần suất',
  timeout: 'Hết thời gian chờ',
  empty: 'AI trả về phản hồi rỗng',
  network: 'Lỗi mạng / kết nối',
  other: 'Lỗi khác',
  not_collected: 'Chưa thu thập (không có bản ghi)',
  unknown_question: 'Không khớp câu hỏi đã duyệt',
  missing_analysis: 'Thiếu kết quả phân tích',
  brand_leak: 'Câu hỏi bị chặn do lộ thương hiệu',
};

function exclusionCode(response: AIResponseRecord): string {
  if (response.status === 'missing_key') return 'missing_key';
  const message = (response.error_message ?? '').toLowerCase();
  if (/401|403|auth|api key|unauthorized|forbidden|invalid key/.test(message)) return 'auth';
  if (/402|credit|balance|billing|payment|insufficient.*(credit|fund)/.test(message)) return 'credit';
  if (/429|quota|resource_exhausted|rate limit|too many requests/.test(message)) return 'quota';
  if (/timeout|timed out|etimedout|abort|deadline/.test(message)) return 'timeout';
  if (/empty|rỗng|no content|không có nội dung/.test(message)) return 'empty';
  if (/fetch|network|econn|socket|enotfound|dns|connection/.test(message)) return 'network';
  return 'other';
}

function coverageStatus(
  validCount: number,
  expectedCount: number
): PlatformCoverageStatus {
  if (expectedCount <= 0) return 'unavailable';
  const coverage = (validCount / expectedCount) * 100;
  const minimumSample = Math.min(20, expectedCount);
  if (coverage >= 80 && validCount >= minimumSample) return 'ok';
  if (coverage >= 50) return 'low_coverage';
  return 'unavailable';
}

export function isNegativeVisibilityAnalysis(analysis: {
  brand_mentioned: boolean;
  brand_mention_type?: string;
  sentiment?: string;
}): boolean {
  if (analysis.brand_mention_type === 'negative_absence') return true;
  if (analysis.brand_mention_type === 'negative_mention') return true;
  return analysis.brand_mentioned && analysis.sentiment === 'negative';
}

export const VISIBILITY_LEVEL_POINTS: Record<VisibilityLevel, number> = {
  recommended: 100,
  evaluated: 80,
  positioned: 65,
  linked: 50,
  mentioned: 35,
  source_only: 15,
  absent: 0,
};

export const VISIBILITY_LEVEL_LABELS: Record<VisibilityLevel, string> = {
  recommended: 'Được gợi ý',
  evaluated: 'Được đánh giá',
  positioned: 'Được định vị',
  linked: 'Có link',
  mentioned: 'Được nhắc tới',
  source_only: 'Chỉ là nguồn',
  absent: 'Vắng mặt',
};

export const CATEGORY_LABELS: Record<QuestionCategory, string> = {
  brand: 'Thương hiệu',
  comparison: 'So sánh',
  category: 'Danh mục',
  buying_advice: 'Tư vấn mua',
  problem_solving: 'Giải quyết vấn đề',
};

export const PLATFORM_LABELS: Record<AIPlatform, string> = {
  gemini: 'Gemini (Google Search)',
  chatgpt: 'ChatGPT (Web Search)',
  claude: 'Claude (Web Search)',
  deepseek: 'DeepSeek',
  google_ai_mode: 'Google AI Mode',
};

export function getTechnicalReadinessTier(score: number): string {
  if (score < 20) return 'Kritisch';
  if (score < 40) return 'Đầu tiên';
  if (score < 60) return 'Đang xây dựng';
  if (score < 80) return 'Vững';
  return 'Gần như sẵn sàng';
}

export interface GeoHealth {
  label: 'Tốt' | 'Khá' | 'Cần cải thiện' | 'Yếu';
  tone: 'good' | 'warn' | 'critical';
}

export function getGeoHealth(geoTotal: number): GeoHealth {
  if (geoTotal >= 75) return { label: 'Tốt', tone: 'good' };
  if (geoTotal >= 55) return { label: 'Khá', tone: 'warn' };
  if (geoTotal >= 40) return { label: 'Cần cải thiện', tone: 'critical' };
  return { label: 'Yếu', tone: 'critical' };
}

export function buildGeoVerdict(input: {
  geoTotal: number;
  brandedScore: number | null;
  unbrandedScore: number | null;
  mentionedRate: number;
  recommendedRate: number;
  replacedRate: number;
}): string {
  const { geoTotal, brandedScore, unbrandedScore, mentionedRate, recommendedRate, replacedRate } =
    input;

  if (unbrandedScore !== null && brandedScore !== null && unbrandedScore < 20 && brandedScore >= 70) {
    return 'AI chỉ nhắc tới bạn khi người dùng đã biết đến thương hiệu. Khi người dùng chưa biết đến thương hiệu, AI gần như không gợi ý.';
  }

  const mentionRecommendationGap = mentionedRate - recommendedRate;
  if (
    mentionedRate >= 70 &&
    (recommendedRate < 30 || mentionRecommendationGap >= 35)
  ) {
    return `AI biết tới bạn nhưng chưa chọn bạn: thương hiệu được nhắc tới trong ${mentionedRate.toFixed(
      0
    )}% câu trả lời nhưng chỉ được gợi ý trong ${recommendedRate.toFixed(0)}%.`;
  }

  if (replacedRate >= 50) {
    return `AI đang chọn đối thủ thay vì bạn trong ${replacedRate.toFixed(0)}% câu trả lời.`;
  }

  if (geoTotal < 50) {
    return 'Website còn khó được AI đọc và gợi ý. Cần cải thiện cả kỹ thuật lẫn nội dung.';
  }

  return 'Bạn đã có nền tảng tốt. Ưu tiên mở rộng nội dung để AI tự gợi ý nhiều hơn.';
}

export function extractHostname(rawUrl: string): string {
  try {
    const withProto = rawUrl.match(/^https?:\/\//i) ? rawUrl : `https://${rawUrl}`;
    const u = new URL(withProto);
    return u.hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
}

export function isDomainMatch(
  citationUrl: string,
  targetWebsiteUrl: string,
  extraDomains: string[] = []
): boolean {
  const citationHost = extractHostname(citationUrl);
  if (!citationHost) return false;
  const preview = siteMatePreview(targetWebsiteUrl);
  if (preview && siteMatePreview(citationUrl)?.root === preview.root) return true;
  const targets = (preview ? extraDomains : [targetWebsiteUrl, ...extraDomains])
    .map((value) => extractHostname(value))
    .filter(Boolean);
  return targets.some(
    (targetHost) =>
      citationHost === targetHost ||
      citationHost.endsWith(`.${targetHost}`) ||
      targetHost.endsWith(`.${citationHost}`)
  );
}

export function detectBrandMention(
  text: string,
  brandName: string,
  aliases: string[] = []
): boolean {
  if (!text) return false;
  const normalizedText = text.toLowerCase();
  const candidates = [brandName, ...aliases]
    .map((s) => s.trim().toLowerCase())
    .filter((s) => s.length >= 2);

  for (const term of candidates) {
    // Use Unicode-safe word boundary check where appropriate
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}([^\\p{L}\\p{N}]|$)`, 'iu');
    if (regex.test(normalizedText)) {
      return true;
    }
  }
  return false;
}

export function enrichCitationsWithBrandDomain(
  citations: Array<Pick<CitationItem, 'url' | 'title'> & Partial<CitationItem>>,
  websiteUrl: string,
  extraDomains: string[] = []
): CitationItem[] {
  return citations.map((c) => ({
    ...c,
    url: c.url,
    title: c.title || extractHostname(c.url) || c.url,
    domain: extractHostname(c.url),
    is_brand_domain: isDomainMatch(c.url, websiteUrl, extraDomains),
  }));
}

export function calculateAnswerScore(
  level: VisibilityLevel,
  maxLevel: VisibilityLevel = 'recommended'
): number {
  const achieved = VISIBILITY_LEVEL_POINTS[level] ?? 0;
  const maxPoints = VISIBILITY_LEVEL_POINTS[maxLevel] ?? 100;
  if (maxPoints <= 0) return 0;
  const raw = (achieved / maxPoints) * 100;
  return Math.round(Math.min(100, Math.max(0, raw)) * 10) / 10;
}

export function calculateMarginOfError(values: number[]): number {
  if (values.length <= 1) return 0;
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const variance =
    values.reduce((acc, v) => acc + (v - mean) ** 2, 0) / (values.length - 1);
  const stdDev = Math.sqrt(variance);
  // 95% CI half-width approximation (1.96 * SE), rounded to 1 decimal
  const margin = (1.96 * stdDev) / Math.sqrt(values.length);
  return Math.round(margin * 10) / 10;
}

export function normalizeProviderName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/\b(inc|llc|ltd|corp|co|jsc|gmbh|company|group|software|solutions)\b\.?/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

export function isSelfProviderName(
  providerName: string,
  brandName: string,
  brandAliases: string[] = []
): boolean {
  const normProvider = normalizeProviderName(providerName);
  if (!normProvider) return false;
  const selfKeys = [brandName, ...brandAliases]
    .map((s) => normalizeProviderName(s))
    .filter((s) => s.length >= 2);
  return selfKeys.some(
    (k) =>
      normProvider === k ||
      (k.length >= 5 && (normProvider.includes(k) || k.includes(normProvider)))
  );
}

export function computeAuditScores(params: {
  config?: import("../types/audit").AuditRunConfig;
  technicalScore: number;
  questions: AuditQuestion[];
  responses: AIResponseRecord[];
  allResponses?: AIResponseRecord[];
  brandName: string;
  brandAliases?: string[];
  ownedProducts?: string[];
  competitors?: string[];
  expectedResponses?: number;
  platforms?: AIPlatform[];
  repeatCount?: number;
}): AuditScores {
  const {
    technicalScore,
    questions,
    responses,
    allResponses = responses,
    brandName,
    brandAliases = [],
    ownedProducts = [],
    competitors: knownCompetitors = [],
    expectedResponses,
    platforms: requestedPlatforms,
    repeatCount = 1,
  } = params;
  const telemetryResponses = allResponses;
  const questionMap = new Map(questions.map((q) => [q.id, q]));
  const normalizedSelfBrand = normalizeProviderName(brandName);
  const selfNames = [...brandAliases, ...ownedProducts];

  const platforms = Array.from(
    new Set([
      ...(requestedPlatforms ?? []),
      ...responses.map((response) => response.platform),
      ...allResponses.map((response) => response.platform),
    ])
  );

  const getEffectiveAnalysis = (r: AIResponseRecord) => {
    const a = r.analysis!;
    if (r.analysis?.reviewed && r.analysis.human_label) {
      return {
        ...a,
        brand_mentioned: r.analysis.human_label.brand_mentioned,
        visibility_level: r.analysis.human_label.visibility_level,
        is_top3: r.analysis.human_label.is_top3,
      };
    }
    if (!isNegativeVisibilityAnalysis(a)) return a;
    return {
      ...a,
      brand_mention_type: (a.brand_mention_type === 'negative_absence'
        ? 'negative_absence'
        : 'negative_mention') as typeof a.brand_mention_type,
      brand_mentioned: false,
      visibility_level: a.brand_url_cited ? ('source_only' as VisibilityLevel) : ('absent' as VisibilityLevel),
      recommendation_strength: 0,
      brand_position: null,
      is_top3: false,
      is_top5: false,
      is_top10: false,
    };
  };

  const successResponses = responses.filter(
    (r) => r.status === 'success' && r.analysis !== undefined
  );
  const missingAnalysisResponses = responses.filter(
    (r) => r.status === 'success' && r.analysis === undefined
  );
  const unmatchedResponses = successResponses.filter((r) => !questionMap.has(r.question_id));
  const validResponses = successResponses.filter((r) => questionMap.has(r.question_id));

  const scoredEntries = validResponses.map((r) => {
    const q = questionMap.get(r.question_id);
    const effective = getEffectiveAnalysis(r);
    const maxLevel: VisibilityLevel = q?.max_level ?? 'recommended';
    const answerScore = calculateAnswerScore(effective.visibility_level, maxLevel);
    return {
      response: r,
      question: q,
      effective,
      answerScore,
    };
  });

  const expectedCount = Math.max(expectedResponses ?? responses.length, responses.length);
  const notCollectedResponses = Math.max(0, expectedCount - responses.length);
  const failedResponses = responses.filter((response) => response.status !== 'success');
  const excludedResponses = Math.max(0, expectedCount - scoredEntries.length);
  const negativeMentionCount = scoredEntries.filter((entry) =>
    isNegativeVisibilityAnalysis(entry.effective)
  ).length;
  const baseQuestionIds = new Set(responses.map((response) => response.question_id));
  const baseQuestions = [...baseQuestionIds]
    .map((id) => questionMap.get(id))
    .filter((question): question is AuditQuestion => Boolean(question));
  const brandedQuestionCount = baseQuestions.filter((question) => question.has_brand_name).length;
  const unbrandedQuestionCount = baseQuestions.filter((question) => !question.has_brand_name).length;

  const recommendationStrengthOf = (entry: (typeof scoredEntries)[number]): number => {
    if (typeof entry.effective.recommendation_strength === 'number') {
      return Math.max(0, Math.min(3, entry.effective.recommendation_strength));
    }
    if (entry.effective.visibility_level === 'recommended') return 2;
    if (
      entry.effective.visibility_level === 'evaluated' ||
      entry.effective.visibility_level === 'positioned'
    ) {
      return 1;
    }
    return 0;
  };

  const allScores = scoredEntries.map((e) => e.answerScore);
  const visibilityScore =
    allScores.length > 0
      ? Math.round((allScores.reduce((a, b) => a + b, 0) / allScores.length) * 10) / 10
      : 0;

  // Repeat-run stability (run_index means or answer score CI)
  const runGroups = new Map<number, number[]>();
  for (const e of scoredEntries) {
    const list = runGroups.get(e.response.run_index) ?? [];
    list.push(e.answerScore);
    runGroups.set(e.response.run_index, list);
  }
  const runMeans = Array.from(runGroups.values()).map(
    (arr) => arr.reduce((a, b) => a + b, 0) / arr.length
  );
  const visibilityCiMargin =
    runMeans.length > 1
      ? calculateMarginOfError(runMeans)
      : calculateMarginOfError(allScores);

  // Branded vs Unbranded split
  const brandedEntries = scoredEntries.filter((e) => e.question?.has_brand_name === true);
  const unbrandedEntries = scoredEntries.filter((e) => e.question?.has_brand_name === false);

  const brandedScore =
    brandedEntries.length > 0
      ? Math.round(
          (brandedEntries.reduce((s, e) => s + e.answerScore, 0) / brandedEntries.length) * 10
        ) / 10
      : null;

  const unbrandedScore =
    unbrandedEntries.length > 0
      ? Math.round(
          (unbrandedEntries.reduce((s, e) => s + e.answerScore, 0) /
            unbrandedEntries.length) *
            10
        ) / 10
      : null;

  // Rates
  const n = scoredEntries.length;
  const pct = (count: number) => (n > 0 ? Math.round((count / n) * 1000) / 10 : 0);

  const mentionedRate = pct(scoredEntries.filter((e) => e.effective.brand_mentioned).length);
  const recommendedRate = pct(
    scoredEntries.filter((e) => recommendationStrengthOf(e) >= 2).length
  );
  const isEntryTop3 = (e: (typeof scoredEntries)[number]) =>
    e.effective.brand_mentioned &&
    (e.effective.is_top3 ||
      (e.effective.brand_position !== null && e.effective.brand_position <= 3));
  const isEntryTop5 = (e: (typeof scoredEntries)[number]) =>
    e.effective.brand_mentioned &&
    (isEntryTop3(e) ||
      Boolean(e.effective.is_top5) ||
      (e.effective.brand_position !== null && e.effective.brand_position <= 5));
  const isEntryTop10 = (e: (typeof scoredEntries)[number]) =>
    e.effective.brand_mentioned &&
    (isEntryTop5(e) ||
      Boolean(e.effective.is_top10) ||
      (e.effective.brand_position !== null && e.effective.brand_position <= 10));

  const top3Rate = pct(scoredEntries.filter(isEntryTop3).length);
  const top5Rate = pct(scoredEntries.filter(isEntryTop5).length);
  const top10Rate = pct(scoredEntries.filter(isEntryTop10).length);
  const citedRate = pct(scoredEntries.filter((e) => e.effective.brand_url_cited).length);
  const replacedRate = pct(
    scoredEntries.filter(
      (e) =>
        !e.effective.brand_mentioned &&
        e.effective.providers_listed.some(
          (p) => !isSelfProviderName(p.name, brandName, selfNames)
        )
    ).length
  );

  const computeScopeRates = (items: typeof scoredEntries) => {
    const m = items.length;
    const scopePct = (count: number) => (m > 0 ? Math.round((count / m) * 1000) / 10 : 0);
    return {
      mentioned_rate: scopePct(items.filter((e) => e.effective.brand_mentioned).length),
      recommended_rate: scopePct(
        items.filter((e) => recommendationStrengthOf(e) >= 2).length
      ),
      top3_rate: scopePct(items.filter(isEntryTop3).length),
      top5_rate: scopePct(items.filter(isEntryTop5).length),
      top10_rate: scopePct(items.filter(isEntryTop10).length),
      cited_rate: scopePct(items.filter((e) => e.effective.brand_url_cited).length),
      replaced_rate: scopePct(
        items.filter(
          (e) =>
            !e.effective.brand_mentioned &&
            e.effective.providers_listed.some(
              (p) => !isSelfProviderName(p.name, brandName, selfNames)
            )
        ).length
      ),
    };
  };

  const brandedRates = computeScopeRates(brandedEntries);
  const unbrandedRates = computeScopeRates(unbrandedEntries);

  // Sample ledger: every base attempt is either valid or explicitly excluded.
  const platformExpected = new Map<AIPlatform, number>();
  const platformCount = Math.max(1, platforms.length);
  const evenExpected = Math.floor(expectedCount / platformCount);
  const remainder = expectedCount - evenExpected * platformCount;
  platforms.forEach((platform, index) => {
    platformExpected.set(platform, evenExpected + (index < remainder ? 1 : 0));
  });

  const exclusionMap = new Map<string, SampleExclusionReason>();
  const addExclusion = (code: string, platform: AIPlatform, count = 1) => {
    if (count <= 0) return;
    const existing = exclusionMap.get(code) ?? {
      code,
      label: EXCLUSION_LABELS[code] ?? EXCLUSION_LABELS.other,
      count: 0,
      platforms: {},
    };
    existing.count += count;
    existing.platforms[platform] = (existing.platforms[platform] ?? 0) + count;
    exclusionMap.set(code, existing);
  };
  for (const response of failedResponses) {
    addExclusion(exclusionCode(response), response.platform);
  }
  for (const response of missingAnalysisResponses) {
    addExclusion('missing_analysis', response.platform);
  }
  for (const response of unmatchedResponses) {
    addExclusion('unknown_question', response.platform);
  }
  for (const platform of platforms) {
    const platformCollected = responses.filter((response) => response.platform === platform).length;
    const platformExpectedCount = platformExpected.get(platform) ?? 0;
    addExclusion(
      'not_collected',
      platform,
      Math.max(0, platformExpectedCount - platformCollected)
    );
  }

  // By platform
  const byPlatform: ScopeScore[] = platforms
    .map((p): ScopeScore | null => {
      const items = scoredEntries.filter((e) => e.response.platform === p);
      const collected = responses.filter((response) => response.platform === p);
      const expectedForPlatform = platformExpected.get(p) ?? 0;
      if (items.length === 0 && collected.length === 0 && expectedForPlatform === 0) return null;
      const vals = items.map((i) => i.answerScore);
      const mean =
        vals.length > 0
          ? Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10) / 10
          : 0;
      const failed = collected.filter((response) => response.status !== 'success');
      const failureReasons = Array.from(
        new Set(
          failed.map((response) => EXCLUSION_LABELS[exclusionCode(response)] ?? EXCLUSION_LABELS.other)
        )
      );
      const coveragePct =
        expectedForPlatform > 0
          ? Math.round((items.length / expectedForPlatform) * 1000) / 10
          : 0;
      return {
        scope_key: p,
        label: PLATFORM_LABELS[p],
        score: mean,
        sample_count: items.length,
        ci_margin: calculateMarginOfError(vals),
        question_count: new Set(items.map((item) => item.question!.id)).size,
        expected_count: expectedForPlatform,
        collected_count: collected.length,
        failed_count: failed.length,
        coverage_pct: coveragePct,
        status: coverageStatus(items.length, expectedForPlatform),
        failure_reasons: failureReasons,
        models: Array.from(new Set(collected.map((response) => response.model).filter(Boolean))),
        web_search_enabled_count: collected.filter((response) => response.web_search_enabled === true)
          .length,
        web_search_used_count: collected.filter((response) => response.web_search_used === true)
          .length,
        web_search_unknown_count: collected.filter(
          (response) => typeof response.web_search_enabled !== 'boolean'
        ).length,
        ...computeScopeRates(items),
      };
    })
    .filter((x): x is ScopeScore => x !== null);

  // By category
  const categories: QuestionCategory[] = [
    'brand',
    'comparison',
    'category',
    'buying_advice',
    'problem_solving',
  ];
  const byCategory: ScopeScore[] = categories
    .map((c): ScopeScore | null => {
      const items = scoredEntries.filter((e) => e.question?.category === c);
      if (items.length === 0) return null;
      const vals = items.map((i) => i.answerScore);
      const mean = Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10) / 10;
      return {
        scope_key: c,
        label: CATEGORY_LABELS[c],
        score: mean,
        sample_count: items.length,
        ci_margin: calculateMarginOfError(vals),
        question_count: new Set(items.map((item) => item.question!.id)).size,
        ...computeScopeRates(items),
      };
    })
    .filter((x): x is ScopeScore => x !== null);

  const platformLedger: PlatformSampleLedger[] = byPlatform.map((platform) => ({
    platform: platform.scope_key as AIPlatform,
    expected_count: platform.expected_count ?? 0,
    collected_count: platform.collected_count ?? 0,
    valid_count: platform.sample_count,
    failed_count: platform.failed_count ?? 0,
    coverage_pct: platform.coverage_pct ?? 0,
    status: platform.status ?? 'unavailable',
    failure_reasons: platform.failure_reasons ?? [],
    models: platform.models ?? [],
    web_search_enabled_count: platform.web_search_enabled_count ?? 0,
    web_search_used_count: platform.web_search_used_count ?? 0,
    web_search_unknown_count: platform.web_search_unknown_count ?? 0,
  }));

  const sampleLedger = {
    expected_responses: expectedCount,
    collected_responses: responses.length,
    valid_responses: scoredEntries.length,
    excluded_responses: excludedResponses,
    failed_responses: failedResponses.length,
    not_collected_responses: notCollectedResponses,
    unmatched_responses: unmatchedResponses.length,
    retry_responses: allResponses.filter((response) => response.run_index > repeatCount).length,
    negative_mention_count: negativeMentionCount,
    question_count: baseQuestions.length,
    branded_question_count: brandedQuestionCount,
    unbranded_question_count: unbrandedQuestionCount,
    platforms: platformLedger,
    exclusion_reasons: Array.from(exclusionMap.values()).sort((a, b) => b.count - a.count),
  };

  // Competitor + self brand comparison aggregation
  const compMap = new Map<
    string,
    {
      displayName: string;
      isSelf: boolean;
      mentions: number;
      recommendations: number;
      wins: number;
      positions: number[];
    }
  >();

  // Always seed the audited brand row so it appears in the comparison matrix
  const selfKey = normalizedSelfBrand || brandName.trim().toLowerCase() || 'brand';
  const selfPositions: number[] = [];
  let selfMentions = 0;
  let selfRecommendations = 0;
  let selfMentionUnits = 0;
  let selfRecommendationUnits = 0;
  let totalMentionUnits = 0;
  let totalRecommendationUnits = 0;

  for (const e of scoredEntries) {
    let matchedSelfInProviders = false;
    const seenInResponse = new Set<string>();
    const responseMentionKeys = new Set<string>();
    const responseRecommendationKeys = new Set<string>();
    const brandPreferred = recommendationStrengthOf(e) >= 2 || e.effective.is_top3;
    for (const prov of e.effective.providers_listed) {
      if (isSelfProviderName(prov.name, brandName, selfNames)) {
        if (!e.effective.brand_mentioned) continue;
        if (!matchedSelfInProviders) {
          matchedSelfInProviders = true;
          if (typeof prov.position === 'number' && prov.position > 0) {
            selfPositions.push(prov.position);
          }
        }
        responseMentionKeys.add(selfKey);
        if (prov.recommended) responseRecommendationKeys.add(selfKey);
        continue;
      }

      if (!isLikelyCompetitor(prov.name, brandName, selfNames, knownCompetitors)) {
        continue;
      }
      const canonical = canonicalCompetitor(prov.name, knownCompetitors);
      const norm = canonical.key;
      if (!norm || seenInResponse.has(norm)) continue;
      seenInResponse.add(norm);
      responseMentionKeys.add(norm);
      if (prov.recommended) responseRecommendationKeys.add(norm);
      const existing = compMap.get(norm) ?? {
        displayName: canonical.displayName,
        isSelf: false,
        mentions: 0,
        recommendations: 0,
        wins: 0,
        positions: [],
      };
      existing.mentions += 1;
      if (prov.recommended) existing.recommendations += 1;
      if (!brandPreferred) existing.wins += 1;
      if (typeof prov.position === 'number' && prov.position > 0) {
        existing.positions.push(prov.position);
      }
      compMap.set(norm, existing);
    }

    if (e.effective.brand_mentioned) {
      selfMentions += 1;
      responseMentionKeys.add(selfKey);
      if (recommendationStrengthOf(e) >= 2) {
        selfRecommendations += 1;
        responseRecommendationKeys.add(selfKey);
      }
      if (
        !matchedSelfInProviders &&
        typeof e.effective.brand_position === 'number' &&
        e.effective.brand_position > 0
      ) {
        selfPositions.push(e.effective.brand_position);
      }
    }

    if (responseMentionKeys.has(selfKey)) selfMentionUnits += 1;
    if (responseRecommendationKeys.has(selfKey)) selfRecommendationUnits += 1;
    totalMentionUnits += responseMentionKeys.size;
    totalRecommendationUnits += responseRecommendationKeys.size;
  }

  const selfEntry: CompetitorSummary = {
    name: brandName.trim(),
    normalized_key: selfKey,
    is_self: true,
    mentions: selfMentions,
    recommendations: selfRecommendations,
    avg_position:
      selfPositions.length > 0
        ? Math.round((selfPositions.reduce((a, b) => a + b, 0) / selfPositions.length) * 10) / 10
        : null,
    share_of_mentions:
      totalMentionUnits > 0
        ? Math.round((selfMentionUnits / totalMentionUnits) * 1000) / 10
        : 0,
    mention_coverage: n > 0 ? Math.round((selfMentions / n) * 1000) / 10 : 0,
    recommendation_share:
      totalRecommendationUnits > 0
        ? Math.round((selfRecommendationUnits / totalRecommendationUnits) * 1000) / 10
        : 0,
    recommendation_rate:
      n > 0 ? Math.round((selfRecommendations / n) * 1000) / 10 : 0,
    win_rate: 0,
    is_leader: false,
  };

  const competitorRows: CompetitorSummary[] = Array.from(compMap.entries())
    .map(([key, data]) => ({
      name: data.displayName,
      normalized_key: key,
      is_self: false,
      mentions: data.mentions,
      recommendations: data.recommendations,
      avg_position:
        data.positions.length > 0
          ? Math.round(
              (data.positions.reduce((a, b) => a + b, 0) / data.positions.length) * 10
            ) / 10
          : null,
      share_of_mentions:
        totalMentionUnits > 0
          ? Math.round((data.mentions / totalMentionUnits) * 1000) / 10
          : 0,
      mention_coverage: n > 0 ? Math.round((data.mentions / n) * 1000) / 10 : 0,
      recommendation_share:
        totalRecommendationUnits > 0
          ? Math.round((data.recommendations / totalRecommendationUnits) * 1000) / 10
          : 0,
      recommendation_rate:
        n > 0 ? Math.round((data.recommendations / n) * 1000) / 10 : 0,
      win_rate: n > 0 ? Math.round((data.wins / n) * 1000) / 10 : 0,
      is_leader: false,
    }))
    .sort((a, b) => b.mentions - a.mentions || b.recommendations - a.recommendations)
    .slice(0, 11);

  const leaderKey = [...competitorRows].sort(
    (a, b) => b.recommendations - a.recommendations || b.mentions - a.mentions
  )[0]?.normalized_key;
  for (const row of competitorRows) {
    row.is_leader = Boolean(leaderKey) && row.normalized_key === leaderKey;
  }

  const competitors: CompetitorSummary[] = [selfEntry, ...competitorRows].sort(
    (a, b) =>
      b.mentions - a.mentions ||
      b.recommendations - a.recommendations ||
      (a.is_self ? -1 : b.is_self ? 1 : 0)
  );

  // Brand attributes aggregation
  const countAttrs = (list: string[]) => {
    const map = new Map<string, { text: string; count: number }>();
    for (const item of list) {
      const trimmed = item.trim();
      if (!trimmed) continue;
      const key = trimmed.toLowerCase();
      const prev = map.get(key) ?? { text: trimmed, count: 0 };
      prev.count += 1;
      map.set(key, prev);
    }
    return Array.from(map.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 8);
  };

  const posAttrs = countAttrs(
    scoredEntries.flatMap((e) => e.effective.brand_attributes?.positive ?? [])
  );
  const negAttrs = countAttrs(
    scoredEntries.flatMap((e) => e.effective.brand_attributes?.negative ?? [])
  );

  // Platform Telemetry (Q1, Q4)
  const telemetry: PlatformTelemetry[] = platforms
    .map((p): PlatformTelemetry | null => {
      const pResps = telemetryResponses.filter((r) => r.platform === p);
      if (pResps.length === 0) return null;
      const succ = pResps.filter((r) => r.status === 'success');
      const failed = pResps.filter((r) => r.status !== 'success');
      const withCitations = succ.filter((r) => r.citations.length > 0);
      return {
        platform: p,
        total_calls: pResps.length,
        success_calls: succ.length,
        failed_calls: failed.length,
        citation_rate:
          succ.length > 0 ? Math.round((withCitations.length / succ.length) * 1000) / 10 : 0,
        tokens_in: succ.reduce((s, r) => s + r.tokens_in, 0),
        tokens_out: succ.reduce((s, r) => s + r.tokens_out, 0),
        avg_latency_ms:
          succ.length > 0
            ? Math.round(succ.reduce((s, r) => s + r.latency_ms, 0) / succ.length)
            : 0,
        web_search_enabled_calls: pResps.filter((r) => r.web_search_enabled === true).length,
        web_search_used_calls: pResps.filter((r) => r.web_search_used === true).length,
        web_search_unknown_calls: pResps.filter(
          (r) => typeof r.web_search_enabled !== 'boolean'
        ).length,
        failure_reasons: Array.from(
          new Set(
            failed.map(
              (response) => EXCLUSION_LABELS[exclusionCode(response)] ?? EXCLUSION_LABELS.other
            )
          )
        ),
        models: Array.from(new Set(pResps.map((response) => response.model).filter(Boolean))),
      };
    })
    .filter((x): x is PlatformTelemetry => x !== null);

  // QA Agreement (Q2)
  const reviewedItems = telemetryResponses.filter(
    (r) => r.status === 'success' && r.analysis?.reviewed && r.analysis.human_label
  );
  const qaAgreement: QAAgreementMetrics = {
    reviewed_count: reviewedItems.length,
    brand_mentioned_agreement:
      reviewedItems.length > 0
        ? Math.round(
            (reviewedItems.filter(
              (r) => r.analysis!.brand_mentioned === r.analysis!.human_label!.brand_mentioned
            ).length /
              reviewedItems.length) *
              1000
          ) / 10
        : null,
    is_top3_agreement:
      reviewedItems.length > 0
        ? Math.round(
            (reviewedItems.filter(
              (r) => r.analysis!.is_top3 === r.analysis!.human_label!.is_top3
            ).length /
              reviewedItems.length) *
              1000
          ) / 10
        : null,
    visibility_level_agreement:
      reviewedItems.length > 0
        ? Math.round(
            (reviewedItems.filter(
              (r) =>
                r.analysis!.visibility_level === r.analysis!.human_label!.visibility_level
            ).length /
              reviewedItems.length) *
              1000
          ) / 10
        : null,
  };

  // GEO Total = 0.4 * Technical + 0.6 * Visibility
  const geoTotal =
    Math.round((0.4 * technicalScore + 0.6 * visibilityScore) * 10) / 10;

  const personal = params.config && usesPersonalReport(params.config)
    ? personalScore(params.config, questions, validResponses)
    : undefined;
  return {
    personal,
    geo_total: personal ? personal.total : geoTotal,
    technical_score: personal ? null : Math.round(technicalScore * 10) / 10,
    visibility_score: visibilityScore,
    visibility_ci_margin: visibilityCiMargin,
    branded_score: brandedScore,
    branded_count: brandedEntries.length,
    unbranded_score: unbrandedScore,
    unbranded_count: unbrandedEntries.length,
    discovery_score: unbrandedScore ?? 0,
    brand_defense_score: brandedScore,
    mention_share: selfEntry.share_of_mentions,
    recommendation_share: selfEntry.recommendation_share ?? 0,
    branded_mentioned_rate: brandedRates.mentioned_rate,
    unbranded_mentioned_rate: unbrandedRates.mentioned_rate,
    branded_recommended_rate: brandedRates.recommended_rate,
    unbranded_recommended_rate: unbrandedRates.recommended_rate,
    unbranded_top3_rate: unbrandedRates.top3_rate,
    unbranded_top5_rate: unbrandedRates.top5_rate,
    unbranded_top10_rate: unbrandedRates.top10_rate,
    unbranded_cited_rate: unbrandedRates.cited_rate,
    unbranded_replaced_rate: unbrandedRates.replaced_rate,
    branded_top3_rate: brandedRates.top3_rate,
    branded_top5_rate: brandedRates.top5_rate,
    branded_top10_rate: brandedRates.top10_rate,
    branded_cited_rate: brandedRates.cited_rate,
    branded_replaced_rate: brandedRates.replaced_rate,
    mentioned_rate: mentionedRate,
    recommended_rate: recommendedRate,
    top3_rate: top3Rate,
    top5_rate: top5Rate,
    top10_rate: top10Rate,
    cited_rate: citedRate,
    replaced_rate: replacedRate,
    valid_responses_count: validResponses.length,
    missing_responses_count: excludedResponses,
    scored_question_count: new Set(scoredEntries.map((entry) => entry.question!.id)).size,
    negative_mention_count: negativeMentionCount,
    formula_version: personal ? (params.config?.person_questions?'personal-geo-v2-brand':params.config?.person_version ? 'personal-geo-v2':'personal-geo-v1') : SCORING_RULES.version,
    sample_ledger: sampleLedger,
    by_platform: byPlatform,
    by_category: byCategory,
    competitors,
    positive_attributes: posAttrs,
    negative_attributes: negAttrs,
    telemetry,
    qa_agreement: qaAgreement,
  };
}

const META_EMPTY_QUOTE_RE =
  /^(không có thông tin|không thấy thông tin|chưa có thông tin|không được nhắc tới|không đề cập|thương hiệu không|không có dữ liệu|không có bảng xếp hạng|danh sách top \d+ tham khảo|lưu ý:|dưới đây là|no information|not mentioned)/i;

export function buildAppendixEvidenceSummary(
  items: AIResponseRecord[],
  brandName: string,
  aliases: string[] = []
): { quote: string; topSuggested: string[] } {
  const seenProviders = new Set<string>();
  const topSuggested: string[] = [];

  for (const r of items) {
    for (const p of r.analysis?.providers_listed ?? []) {
      const cleanName = p.name?.trim();
      if (!cleanName || isSelfProviderName(cleanName, brandName, aliases)) continue;
      const key = normalizeProviderName(cleanName);
      if (!key || seenProviders.has(key)) continue;
      seenProviders.add(key);
      topSuggested.push(cleanName);
      if (topSuggested.length >= 4) break;
    }
    if (topSuggested.length >= 4) break;
  }

  const brandQuoteRecord = items.find((r) => {
    const quote = r.analysis?.evidence_quote_vi ?? r.analysis?.evidence_quote;
    return Boolean(
      r.analysis?.brand_mentioned &&
        quote &&
        !META_EMPTY_QUOTE_RE.test(quote.trim())
    );
  });
  const brandQuoteCandidate =
    brandQuoteRecord?.analysis?.evidence_quote_vi ??
    brandQuoteRecord?.analysis?.evidence_quote;

  if (brandQuoteCandidate) {
    return { quote: brandQuoteCandidate.replace(/\s+/g, ' ').trim(), topSuggested };
  }

  if (topSuggested.length > 0) {
    return { quote: '', topSuggested };
  }

  const fallbackQuote = items
    .map(
      (r) =>
        r.analysis?.evidence_quote_vi?.trim() ||
        r.analysis?.evidence_quote?.trim() ||
        ''
    )
    .find((q) => q && !META_EMPTY_QUOTE_RE.test(q));

  if (fallbackQuote) {
    return { quote: fallbackQuote.replace(/\s+/g, ' ').trim(), topSuggested };
  }

  // Fallback to first informative content line from raw_response
  for (const r of items) {
    if (r.status !== 'success' || !r.raw_response) continue;
    const lines = r.raw_response
      .split(/\r?\n/)
      .map((l) => l.replace(/^#+\s*/, '').replace(/\*\*/g, '').trim())
      .filter((l) => l.length >= 15 && !META_EMPTY_QUOTE_RE.test(l));
    if (lines[0]) {
      return { quote: lines[0], topSuggested };
    }
  }

  return { quote: '', topSuggested };
}

