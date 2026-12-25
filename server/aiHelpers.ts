import {usesPersonalReport} from '../src/lib/person.ts';
import { personAnalysis } from '../src/lib/person.ts';
import { detectBrandMention } from '../src/lib/scoring.ts';
import {
  detectBrandInText,
  detectNegativeBrandAbsence,
  detectNegativeBrandMention,
  isBrandedQuestionCategory,
  type BrandScopeInput,
} from '../src/lib/brandLeak.ts';
import { buildFallbackCompetitorAnalysis } from '../src/lib/competitors.ts';
import { plainTechReason } from '../src/lib/techCopy.ts';
import crypto from 'node:crypto';
import type {
  AIPlatform,
  AIResponseRecord,
  AuditQuestion,
  AuditRunConfig,
  AuditScores,
  ReportBlueprint,
  ReportSynthesis,
  ResponseAnalysis,
  TechCheckItem,
  VisibilityLevel,
} from '../src/types/audit';

export const ANTHROPIC_CANDIDATE_MODELS = [
  'claude-haiku-5-5',
  'claude-haiku-4-5-20251001',
  'claude-haiku-4-5',
  'claude-sonnet-4-6',
  'claude-sonnet-5-5',
  'claude-sonnet-5',
  'claude-sonnet-4-5-20250929',
] as const;

export function getErrorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === 'string') return err;
  try {
    return JSON.stringify(err);
  } catch {
    return String(err);
  }
}

export function isModelNotFoundError(err: unknown): boolean {
  const msg = getErrorMessage(err);
  return (
    /\b404\b/.test(msg) ||
    msg.includes('not_found_error') ||
    msg.includes('"status":"NOT_FOUND"') ||
    msg.includes('NOT_FOUND')
  );
}

export function isQuotaExhaustedError(err: unknown): boolean {
  const msg = getErrorMessage(err);
  return (
    /\b429\b/.test(msg) ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('rate_limit_error') ||
    /exceeded your current quota/i.test(msg) ||
    /rate limit/i.test(msg)
  );
}

export function isAuthError(err: unknown): boolean {
  const msg = getErrorMessage(err);
  return (
    /\b401\b/.test(msg) ||
    /\b403\b/.test(msg) ||
    msg.includes('authentication_error') ||
    msg.includes('PERMISSION_DENIED') ||
    msg.includes('API_KEY_INVALID') ||
    /invalid x-api-key/i.test(msg) ||
    /incorrect api key/i.test(msg)
  );
}

export function isRetryableApiError(err: unknown): boolean {
  if (isAuthError(err) || isModelNotFoundError(err)) return false;
  const msg = getErrorMessage(err);
  if (
    (/\b400\b/.test(msg) || msg.includes('INVALID_ARGUMENT') || msg.includes('invalid_request_error')) &&
    !isQuotaExhaustedError(err)
  ) {
    return false;
  }
  return (
    isQuotaExhaustedError(err) ||
    /\b500\b|\b502\b|\b503\b|\b504\b/.test(msg) ||
    msg.includes('UNAVAILABLE') ||
    msg.includes('overloaded_error') ||
    /ECONNRESET|ETIMEDOUT|fetch failed|network/i.test(msg)
  );
}

export function parseRetryDelayMs(err: unknown): number | null {
  const msg = getErrorMessage(err);
  const secMatch =
    msg.match(/"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/i) ||
    msg.match(/retry(?:\s+after|\s+in)\s+(\d+(?:\.\d+)?)\s*s/i);
  if (secMatch) {
    const ms = Math.ceil(Number(secMatch[1]) * 1000) + 400;
    return Math.min(25000, Math.max(1000, ms));
  }
  const msMatch = msg.match(/"retryDelay"\s*:\s*"(\d+)ms"/i);
  if (msMatch) {
    const ms = Number(msMatch[1]) + 300;
    return Math.min(25000, Math.max(1000, ms));
  }
  return null;
}

export function pickBestAnthropicModel(availableModelIds: string[]): string {
  const cleanIds = availableModelIds.map((id) => id.trim()).filter(Boolean);
  for (const preferred of ANTHROPIC_CANDIDATE_MODELS) {
    if (cleanIds.includes(preferred)) {
      return preferred;
    }
  }
  const haiku = cleanIds.find((id) => /claude-.*haiku/i.test(id));
  if (haiku) return haiku;
  const sonnet = cleanIds.find((id) => /claude-.*sonnet/i.test(id));
  if (sonnet) return sonnet;
  return cleanIds[0] || ANTHROPIC_CANDIDATE_MODELS[0];
}

export const COLLECTION_PROMPT_VERSION = 'geo-collect-v3';

export interface CollectionEntityContext {
  person?: boolean;
  brandName?: string;
  brandAliases?: string[];
  websiteUrl?: string;
  brandDomains?: string[];
  ownedProducts?: string[];
  address?: string;
  industry?: string;
  market?: string;
  language?: string;
}

function buildEntityGrounding(
  entity: CollectionEntityContext | undefined,
  vietnamese: boolean
): string {
  if (!entity) return '';
  const facts = [
    entity.brandName ? `thương hiệu: ${entity.brandName}` : '',
    entity.websiteUrl ? `website chính thức: ${entity.websiteUrl}` : '',
    entity.address ? `địa chỉ: ${entity.address}` : '',
    entity.industry ? `ngành: ${entity.industry}` : '',
    entity.market ? `thị trường: ${entity.market}` : '',
  ].filter(Boolean);
  if (facts.length === 0) return '';
  if (vietnamese) {
    return `\n\nThông tin định danh bắt buộc: ${facts.join(' · ')}.\nChỉ trả lời về đúng thương hiệu này; không nhầm với doanh nghiệp cùng tên ở địa phương khác. Nếu không tìm thấy dữ liệu xác thực, hãy nói rõ là không tìm thấy.`;
  }
  return `\n\nEntity context (must use): ${facts.join(' · ')}.\nAnswer only about this exact business; do not confuse it with other businesses with the same name in other locations. If you cannot verify the information, say so.`;
}

export function buildQuestionsCacheKey(input: QuestionsCacheInput): string {
  // The slice must mirror generateQuestionsWithLLM: only the first 2200 chars
  // of siteContext ever reach the prompt, so trailing crawl noise must not bust the key.
  // `level` is explicit (not just `total`): two modes must never share questions
  // even if they ever converge on the same question count.
  const normalized = {
    v: 'qcache-v3',
    businessProfile: input.businessProfile,
    level: input.level.trim().toLowerCase(),
    websiteUrl: input.websiteUrl.trim().toLowerCase(),
    brandName: input.brandName.trim().toLowerCase(),
    brandAliases: [...input.brandAliases].map((a) => a.trim().toLowerCase()).sort(),
    brandDomains: [...(input.brandDomains ?? [])].map((a) => a.trim().toLowerCase()).sort(),
    ownedProducts: [...(input.ownedProducts ?? [])].map((a) => a.trim().toLowerCase()).sort(),
    market: input.market.trim().toLowerCase(),
    industry: input.industry.trim().toLowerCase(),
    competitors: [...input.competitors].map((c) => c.trim().toLowerCase()).sort(),
    total: input.total,
    siteContext: input.siteContext.slice(0, 2200),
    localBusiness: input.localBusiness
      ? {
          name: input.localBusiness.name ?? '',
          rating: input.localBusiness.rating ?? null,
          reviews_count: input.localBusiness.reviews_count ?? null,
          category: input.localBusiness.category ?? '',
          address: input.localBusiness.address ?? '',
        }
      : null,
  };
  return crypto.createHash('sha256').update(JSON.stringify(normalized)).digest('hex');
}

export interface QuestionsCacheInput {
  businessProfile?: {services: string; audience: string};
  level: string;
  websiteUrl: string;
  brandName: string;
  brandAliases: string[];
  brandDomains?: string[];
  ownedProducts?: string[];
  market: string;
  industry: string;
  competitors: string[];
  total: number;
  siteContext: string;
  localBusiness?: {
    name?: string;
    rating?: number | string | null;
    reviews_count?: number | null;
    category?: string;
    address?: string;
  } | null;
}

export function extractProviderCandidates(text: string): string[] {
  const names = new Set<string>();
  const lines = text.split('\n').slice(0, 60);
  for (const line of lines) {
    const match = line.match(/^\s*(?:\d+[.)]|[-*•])\s+(?:\*\*)?([^*:–—\n]{2,90})/);
    if (!match) continue;
    const rawName = match[1]
      .replace(/\s*\([^)]*\)\s*$/, '')
      .replace(/\s*[-–—:].*$/, '')
      .trim();
    if (rawName.length < 2 || rawName.length > 80) continue;
    if (
      /^(firming|full set|natural|skincare|soft glam|facial|manicure|pedicure|service|dịch vụ|price|giá|address|địa chỉ|hours|giờ|review|đánh giá)\b/i.test(
        rawName
      )
    ) {
      continue;
    }
    names.add(rawName);
  }
  return [...names].slice(0, 10);
}

export function normalizeQuestionYear(
  text: string,
  currentYear = new Date().getFullYear()
): string {
  return text.replace(/\b(20\d{2})\b/g, (match, yearText, offset) => {
    const year = Number(yearText);
    if (!Number.isFinite(year) || year >= currentYear) return match;
    const before = text.slice(Math.max(0, offset - 36), offset);
    // Preserve genuine history: "since 2018", "thành lập 2018", "from 2020".
    if (
      /(since|from|founded|established|launched|started|từ|thành\s+lập|ra\s+mắt)(?:\s+(?:in|vào|năm|year))?\s*$/i.test(
        before
      )
    ) {
      return match;
    }
    return String(currentYear);
  });
}

export function buildCollectionQueryPrompt(
  question: AuditQuestion,
  market = '',
  entity?: CollectionEntityContext,
  brandScope?: BrandScopeInput
): string {
  const baseText = question.text.trim();
  const isVietnamese =
    /[ăâđêôơưáàảãạấầẩẫậắằẳẵặéèẻẽẹếềểễệíìỉĩịóòỏõọốồổỗộớờởỡợúùủũụứừửữựýỳỷỹỵ]/i.test(
      baseText
    ) || /việt|vietnam|tiếng việt/i.test(market);
  // Brand identity may only be injected for branded questions. An unbranded
  // question must stay genuinely unbranded, otherwise the visibility metric
  // measures "AI was told to discuss the brand" instead of "AI chose it".
  const isBrandedQuestion = isBrandedQuestionCategory(question.category);

  if (!isBrandedQuestion && brandScope) {
    const leak = detectBrandInText(baseText, brandScope);
    if (leak.hasBrand) {
      throw new Error(
        `Câu hỏi chưa biết thương hiệu còn chứa tên thương hiệu (${leak.matchedTerms.join(
          ', '
        )}); không gửi tới AI.`
      );
    }
  }

  if (entity?.person) return baseText + '\n\nChỉ nêu thông tin công khai về cá nhân, dẫn nguồn khi có và nói rõ khi chưa đủ căn cứ.';
  const grounding = isBrandedQuestion ? buildEntityGrounding(entity, isVietnamese) : '';

  if (question.category === 'brand') {
    return `${baseText}${grounding}`;
  }
  const isEnglishMarket =
    /(us|usa|uk|global|english|singapore|australia|eu)/i.test(market) &&
    !/việt|vietnam|tiếng việt/i.test(market);

  if (isEnglishMarket) {
    return `${baseText}\n\nPlease answer concisely with a ranked Top 10 list of suitable providers/companies (numbered 1 to 10 with exact company names) based on web search.${grounding}`;
  }
  return `${baseText}\n\nHãy trả lời ngắn gọn kèm danh sách xếp hạng Top 10 công ty/đơn vị phù hợp nhất (đánh số từ 1 đến 10, nêu rõ tên từng đơn vị) dựa trên tìm kiếm thực tế.${grounding}`;
}

export function formatUserFriendlyApiError(platform: AIPlatform, err: unknown): string {
  const raw = getErrorMessage(err);
  const label =
    platform === 'gemini'
      ? 'Gemini'
      : platform === 'chatgpt'
      ? 'OpenAI / ChatGPT'
      : platform === 'claude'
      ? 'Anthropic / Claude'
      : 'DeepSeek';

  if (isAuthError(err)) {
    return `${label} từ chối xác thực API key (401/403). Hãy kiểm tra lại key trong Settings > Secrets.`;
  }
  if (isQuotaExhaustedError(err)) {
    return `${label} vượt giới hạn quota hoặc tần suất gọi (429 RESOURCE_EXHAUSTED). Nếu dùng Free Tier, hãy giảm số câu hỏi/lượt lặp hoặc kiểm tra plan/billing trong Settings > Secrets.`;
  }
  if (isModelNotFoundError(err)) {
    return `${label} không tìm thấy model được cấu hình (404): ${raw.slice(0, 220)}`;
  }
  return raw.length > 320 ? `${raw.slice(0, 320)}...` : raw;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export function coerceText(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) {
    return value.map(coerceText).filter(Boolean).join('; ');
  }
  const record = asRecord(value);
  if (!record) return '';
  for (const key of ['title', 'text', 'task', 'description', 'finding', 'summary', 'value', 'label']) {
    const candidate = record[key];
    if (typeof candidate === 'string' && candidate.trim()) return candidate.trim();
  }
  try {
    return JSON.stringify(value);
  } catch {
    return '';
  }
}

function coerceTextList(value: unknown): string[] {
  const raw = Array.isArray(value) ? value : typeof value === 'string' ? [value] : [];
  return raw.map(coerceText).map((item) => item.trim()).filter(Boolean);
}

function cleanActionText(value: unknown): string {
  const record = asRecord(value);
  if (record) {
    return (
      coerceText(record.title) ||
      coerceText(record.task) ||
      coerceText(record.description) ||
      coerceText(record.finding) ||
      ''
    );
  }

  const text = coerceText(value);
  if (text.startsWith('{') && text.endsWith('}')) {
    try {
      const parsed = JSON.parse(text);
      if (parsed && typeof parsed === 'object') return cleanActionText(parsed);
    } catch {
      // Keep the original text when it is not valid JSON.
    }
  }
  return text;
}

export function sanitizeReportSynthesis(value: unknown): ReportSynthesis {
  const raw = asRecord(value) ?? {};
  const actionPlanRaw = Array.isArray(raw.action_plan) ? raw.action_plan : [];

  const action_plan = actionPlanRaw.map((item, idx) => {
    const record = asRecord(item) ?? {};
    const title =
      cleanActionText(record.title) ||
      cleanActionText(item) ||
      `Gợi ý ${idx + 1}`;
    const category = record.category;
    const priority = record.priority;
    const effort = record.effort;
    return {
      code: coerceText(record.code) || `ACT-${String(idx + 1).padStart(2, '0')}`,
      title,
      description:
        cleanActionText(record.description) ||
        cleanActionText(record.task) ||
        title,
      category:
        category === 'technical' || category === 'content' || category === 'brand'
          ? category
          : 'technical',
      priority:
        priority === 'high' || priority === 'medium' || priority === 'low'
          ? priority
          : 'medium',
      effort: effort === 'S' || effort === 'M' || effort === 'L' ? effort : 'M',
      ...(record.target === 'website' || record.target === 'external' ? { target: record.target } : {}),
      rationale: cleanActionText(record.rationale),
      evidence_ref: coerceText(record.evidence_ref),
    } satisfies ReportSynthesis['action_plan'][number];
  });

  const competitorRaw = asRecord(raw.competitor_analysis);
  const competitorHeadline = coerceText(competitorRaw?.headline);
  const competitorLeader = coerceText(competitorRaw?.leader);
  const competitor_analysis =
    competitorRaw && (competitorHeadline || competitorLeader)
      ? {
          headline: competitorHeadline || `Đối thủ ${competitorLeader || 'cùng ngành'} đang được AI chọn nhiều hơn bạn.`,
          leader: competitorLeader || 'Chưa xác định',
          closest_rival:
            coerceText(competitorRaw.closest_rival) || competitorLeader || 'Chưa xác định',
          why_they_win: coerceTextList(competitorRaw.why_they_win),
          where_you_win: coerceTextList(competitorRaw.where_you_win),
          actions: coerceTextList(competitorRaw.actions),
          confidence: Math.max(
            0,
            Math.min(1, Number(competitorRaw.confidence ?? 0.5) || 0.5)
          ),
        }
      : undefined;

  return {
    executive_summary: coerceText(raw.executive_summary) || coerceTextList(raw.executive_summary).join('\n'),
    top_findings: coerceTextList(raw.top_findings),
    strengths: coerceTextList(raw.strengths),
    weaknesses: coerceTextList(raw.weaknesses),
    action_plan,
    competitor_analysis,
    generated_at: coerceText(raw.generated_at) || new Date().toISOString(),
  };
}

const PASS_CLAIM_GUARDS: Record<string, RegExp[]> = {
  'D4-4': [
    /thiếu\s+(?:case\s*study|dữ\s+liệu\s+độc\s+quyền|bằng\s+chứng\s+thực\s+tế)/i,
    /chưa\s+(?:có|thấy)\s+(?:case\s*study|dữ\s+liệu\s+độc\s+quyền|bằng\s+chứng\s+thực\s+tế)/i,
    /không\s+(?:có|thấy)\s+(?:case\s*study|dữ\s+liệu\s+độc\s+quyền|bằng\s+chứng\s+thực\s+tế)/i,
    /(?:case\s*study|dữ\s+liệu\s+độc\s+quyền).{0,30}(?:thiếu|chưa|không)/i,
    /(?:bổ\s+sung|xuất\s+bản|thêm|tạo|viết|đăng).{0,40}case\s*study/i,
  ],
  'D2-4': [
    /thiếu\s+(?:bảng\s+so\s+sánh|bảng\s+html)/i,
    /chưa\s+(?:có|thấy)\s+(?:bảng\s+so\s+sánh|bảng\s+html)/i,
    /không\s+(?:có|thấy)\s+(?:bảng\s+so\s+sánh|bảng\s+html)/i,
  ],
  'D5-2': [
    /(?:thiếu|chưa\s+có|không\s+có).{0,24}(?:clutch|goodfirms|g2|capterra|trustpilot)/i,
    /(?:clutch|goodfirms|g2|capterra|trustpilot).{0,24}(?:thiếu|chưa\s+có|không\s+có)/i,
  ],
};

/**
 * Removes report claims that contradict a technical check already marked as
 * pass. Example: D4-4 finds case studies, but the narrative says "thiếu case
 * study" because the LLM ignored the check table.
 */
export function enforceTechnicalConsistency(
  synthesis: ReportSynthesis,
  checks: TechCheckItem[]
): ReportSynthesis {
  const passIds = new Set(
    checks.filter((check) => check.result === 'pass').map((check) => check.id)
  );
  const patterns = Object.entries(PASS_CLAIM_GUARDS)
    .filter(([id]) => passIds.has(id))
    .flatMap(([, guards]) => guards);
  if (patterns.length === 0) return synthesis;

  const contradicts = (text: string) =>
    Boolean(text) && patterns.some((pattern) => pattern.test(text));
  const filterList = (items: string[]) => items.filter((item) => !contradicts(item));

  const executiveSummary = synthesis.executive_summary
    .split('\n\n')
    .map((paragraph) =>
      paragraph
        .split(/(?<=[.!?])\s+/)
        .filter((sentence) => !contradicts(sentence))
        .join(' ')
        .trim()
    )
    .filter(Boolean)
    .join('\n\n');

  return {
    ...synthesis,
    executive_summary: executiveSummary || synthesis.executive_summary,
    top_findings: filterList(synthesis.top_findings),
    weaknesses: filterList(synthesis.weaknesses),
    action_plan: synthesis.action_plan.filter(
      (item) =>
        !contradicts(
          `${item.title} ${item.description} ${item.rationale} ${item.evidence_ref}`
        )
    ),
  };
}

export function buildDeterministicFallbackAnalysis(params: {
  questionText?:string;
  responseRecord: AIResponseRecord;
  config: AuditRunConfig;
}): ResponseAnalysis {
  const { responseRecord, config } = params;
  const selfNames = [...config.brand_aliases, ...(config.owned_products ?? [])];
  const negativeAbsence = detectNegativeBrandAbsence(
    responseRecord.raw_response,
    config.brand_name,
    selfNames
  );
  const rawBrandMentioned = detectBrandMention(
    responseRecord.raw_response,
    config.brand_name,
    selfNames
  );
  const negativeMention =
    rawBrandMentioned &&
    !negativeAbsence &&
    detectNegativeBrandMention(
      responseRecord.raw_response,
      config.brand_name,
      selfNames
    );
  const brandMentioned = rawBrandMentioned && !negativeAbsence && !negativeMention;
  const brandUrlCited = responseRecord.citations.some((c) => c.is_brand_domain);

  let level: VisibilityLevel = 'absent';
  if (brandMentioned && brandUrlCited) level = 'linked';
  else if (brandMentioned) level = 'mentioned';
  else if (brandUrlCited) level = 'source_only';

  const analysis: ResponseAnalysis = {
    brand_mentioned: brandMentioned,
    brand_mention_type: negativeAbsence
      ? 'negative_absence'
      : negativeMention
        ? 'negative_mention'
        : brandMentioned
          ? 'neutral_listing'
          : 'none',
    recommendation_strength: 0,
    position_basis: 'none',
    sentiment: negativeAbsence || negativeMention
      ? 'negative'
      : brandMentioned
        ? 'neutral'
        : 'insufficient_info',
    brand_position: null,
    visibility_level: level,
    is_top3: false,
    is_top5: false,
    is_top10: false,
    brand_url_cited: brandUrlCited,
    cited_sources: responseRecord.citations,
    providers_listed: [],
    answer_type: 'other',
    brand_attributes: { positive: [], negative: [], information_gap: [] },
    evidence_quote: responseRecord.raw_response.slice(0, 180),
    confidence: 0.45,
    reviewed: false,
  };
  return usesPersonalReport(config) ? personAnalysis(config,responseRecord,analysis,undefined,params.questionText) : analysis;
}

export function buildDeterministicFallbackSynthesis(params: {
  config: AuditRunConfig;
  scores: AuditScores;
  failedTechChecks: TechCheckItem[];
}): ReportSynthesis {
  const { config, scores, failedTechChecks } = params;
  const topFailed = failedTechChecks.slice(0, 6);

  return {
    executive_summary:
      `Báo cáo sức khỏe AI cho ${config.brand_name} ghi nhận Điểm khám phá ${scores.discovery_score ?? scores.unbranded_score ?? 0}/100 ` +
      `khi khách chưa biết thương hiệu (${scores.unbranded_count} mẫu) và Điểm phòng thủ ${scores.brand_defense_score ?? scores.branded_score ?? 'N/A'}/100 ` +
      `khi khách đã biết thương hiệu (${scores.branded_count} mẫu). Điểm kỹ thuật đạt ${scores.technical_score}/100.\n\n` +
      `Lưu ý: Do API tổng hợp AI bị giới hạn quota tại thời điểm chạy, phần nhận định và Action Plan dưới đây được tổng hợp tự động trực tiếp từ dữ liệu audit thực tế vừa thu thập.`,
    top_findings: [
      `Điểm khám phá đạt ${scores.discovery_score ?? scores.unbranded_score ?? 0}/100 dựa trên ${scores.valid_responses_count} câu trả lời AI hợp lệ.`,
      `AI nhắc tới thương hiệu trong ${scores.mentioned_rate}% câu trả lời, chủ động gợi ý trong ${scores.recommended_rate}% và dẫn link website trong ${scores.cited_rate}%.`,
      `Phát hiện ${failedTechChecks.length} tiêu chí kỹ thuật cần cải thiện để tăng khả năng bot AI đọc và trích nguồn.`,
    ],
    strengths: [
      (scores.technical_score ?? 0) >= 60
        ? `Nền tảng kỹ thuật GEO đạt mức khá (${scores.technical_score}/100).`
        : `Đã hoàn tất đo kiểm hiện diện thực tế trên ${scores.by_platform.length || 1} nền tảng AI.`,
      scores.mentioned_rate > 0
        ? `Thương hiệu đã xuất hiện trong ${scores.mentioned_rate}% câu trả lời hợp lệ.`
        : 'Đã xác định rõ khoảng trống hiện diện ở nhóm câu hỏi không thương hiệu.',
    ],
    weaknesses: [
      failedTechChecks.length > 0
        ? `Còn ${failedTechChecks.length} hạng mục kỹ thuật chưa đạt hoặc đạt một phần.`
        : 'Cần tiếp tục mở rộng độ phủ nội dung chuyên sâu.',
      scores.cited_rate < 25
        ? `Tỷ lệ trích dẫn nguồn website thương hiệu còn thấp (${scores.cited_rate}%).`
        : 'Cần tối ưu thêm tỷ lệ được AI chủ động gợi ý.',
    ],
    action_plan: topFailed.map((check, idx) => ({
      code: `ACT-${String(idx + 1).padStart(2, '0')}`,
      title: plainTechReason(check),
      description: `Cập nhật website để cải thiện: ${plainTechReason(check).toLowerCase()}.`,
      category: 'technical',
      priority: idx < 3 ? 'high' : 'medium',
      effort: idx < 2 ? 'S' : 'M',
      rationale: `Tiêu chí ${check.id} đang ở trạng thái ${check.result} (${check.score}/${check.max_score}): ${check.criterion}.`,
      target: ['D1-1', 'D5-2'].includes(check.id) ? 'external' : 'website',
      evidence_ref: check.evidence_url || config.website_url,
    })),
    competitor_analysis: buildFallbackCompetitorAnalysis(scores),
    generated_at: new Date().toISOString(),
  };
}

export function buildDeterministicFallbackBlueprint(params: {
  brandName: string;
  websiteUrl: string;
  industry: string;
  market: string;
  competitors: string[];
  platforms: AIPlatform[];
}): ReportBlueprint {
  const { brandName, websiteUrl, industry, market, competitors, platforms } = params;
  const industryLabel = industry.trim() || 'ngành của doanh nghiệp';
  const compLabel =
    competitors.length > 0 ? competitors.slice(0, 3).join(', ') : 'các đối thủ hàng đầu cùng ngành';

  return {
    executive_value_pitch: `Báo cáo GEO Audit sẽ đo chính xác tỷ lệ ${brandName} (${websiteUrl}) được các hệ thống AI gợi ý thay vì ${compLabel} trong lĩnh vực ${industryLabel} tại ${market}, đồng thời chỉ rõ các lỗi kỹ thuật cần sửa để tăng nguồn trích dẫn thực tế.`,
    proposed_sections: [
      {
        id: 'exec-ai-scorecard',
        title: '1. Bảng điểm tổng GEO & Hiệu suất từng hệ thống AI',
        description: `So sánh điểm số trực tiếp trên ${platforms.length || 4} mô hình (ChatGPT, Gemini, Claude, DeepSeek) kèm tỷ lệ nhắc tới, gợi ý, Top 3/5/10 và tỷ lệ bị đối thủ lấn át.`,
        key_metrics: ['Điểm GEO /100', 'Điểm từng AI (/100)', 'Được nhắc tới %', 'AI chọn đối thủ %'],
      },
      {
        id: 'top-funnel-visibility',
        title: '2. Phễu gợi ý & người dùng đã biết đến thương hiệu vs chưa biết thương hiệu',
        description:
          'Tách biệt khả năng AI nhận diện khi người dùng hỏi thẳng tên thương hiệu và khi khách hàng tìm giải pháp tổng quát không nhắc tới.',
        key_metrics: ['Đã biết thương hiệu vs chưa biết thương hiệu', 'Top 10', 'Top 5', 'Top 3'],
      },
      {
        id: 'competitor-matrix',
        title: '3. Ma trận Thương hiệu vs Đối thủ',
        description: `Định lượng vị trí trung bình (#rank), số lần xuất hiện và tỷ lệ gợi ý giữa ${brandName} và ${compLabel}.`,
        key_metrics: ['Lượt nhắc tới', 'Lượt gợi ý', 'Vị trí TB (#)', 'Tỷ lệ xuất hiện'],
      },
      {
        id: 'technical-readiness',
        title: '4. Kiểm tra Kỹ thuật AI Readiness (D1–D6)',
        description:
          'Đánh giá khả năng bot AI đọc hiểu website: robots.txt, JSON-LD Schema, FAQ, bảng so sánh, tốc độ HTML và độ tin cậy nguồn.',
        key_metrics: ['Technical /100', 'Crawlability D1', 'Schema D5', 'CITABLE D3'],
      },
      {
        id: 'action-plan',
        title: '5. Action Plan ưu tiên & Phụ lục bằng chứng',
        description:
          'Danh sách việc cần làm xếp theo tác động (Cao/TB/Thấp) gắn trực tiếp với URL và dữ liệu đánh giá vừa thu thập.',
        key_metrics: ['5–8 đầu việc ưu tiên', 'Mức nỗ lực S/M/L', 'Tóm tắt bằng chứng AI'],
      },
    ],
    target_kpis: [
      {
        name: 'Top 10 / Top 3 khi người dùng chưa biết đến thương hiệu',
        target_hint: 'Top 10 ≥ 40% · Top 3 ≥ 20%',
        why_it_matters: 'Đo cơ hội tiếp cận khách hàng mới chưa từng biết tới thương hiệu.',
      },
      {
        name: 'Tỷ lệ bị đối thủ lấn át',
        target_hint: 'Giảm xuống < 35%',
        why_it_matters: 'Giảm lượng truy vấn tư vấn mua bị chuyển sang đối thủ.',
      },
      {
        name: 'Technical GEO Readiness',
        target_hint: '≥ 75 / 100 (Vững)',
        why_it_matters: 'Giúp bot ChatGPT/Gemini/Claude/DeepSeek dễ đọc và trích nguồn chính thức.',
      },
      {
        name: 'Website Cited Rate',
        target_hint: '≥ 25% câu trả lời',
        why_it_matters: 'Tăng lượng trích dẫn link trực tiếp về domain thương hiệu.',
      },
    ],
    sample_queries_preview: [
      `Top 10 công ty ${industryLabel} uy tín nhất tại ${market}?`,
      `Doanh nghiệp cần tư vấn ${industryLabel} nên chọn đối tác nào tối ưu chi phí và chất lượng?`,
      `So sánh ${brandName} với ${competitors[0] || 'các đơn vị cùng phân khúc'} về năng lực triển khai?`,
    ],
    generated_at: new Date().toISOString(),
  };
}

export interface AnthropicContentBlock {
  type?: string;
  text?: string;
  citations?: Array<{ url?: string; title?: string }>;
  content?: Array<{ type?: string; url?: string; title?: string }>;
  [key: string]: unknown;
}

export function extractAnthropicBlocks(contentBlocks: AnthropicContentBlock[]): {
  textParts: string[];
  citations: Array<{ url: string; title: string }>;
} {
  const textParts: string[] = [];
  const citations: Array<{ url: string; title: string }> = [];
  const seenUrls = new Set<string>();

  for (const block of contentBlocks) {
    if (block.type === 'text' && block.text) {
      textParts.push(block.text);
      if (Array.isArray(block.citations)) {
        for (const cit of block.citations) {
          if (cit.url && !seenUrls.has(cit.url)) {
            seenUrls.add(cit.url);
            citations.push({ url: cit.url, title: cit.title || cit.url });
          }
        }
      }
    } else if (block.type === 'web_search_tool_result' && Array.isArray(block.content)) {
      for (const item of block.content) {
        if (item.url && !seenUrls.has(item.url)) {
          seenUrls.add(item.url);
          citations.push({ url: item.url, title: item.title || item.url });
        }
      }
    }
  }

  return { textParts, citations };
}

export function shouldContinueAnthropicTurn(
  stopReason: string | undefined,
  continuationCount: number,
  maxContinuations = 2
): 'pause_turn' | 'max_tokens' | null {
  if (continuationCount >= maxContinuations) return null;
  if (stopReason === 'pause_turn') return 'pause_turn';
  if (stopReason === 'max_tokens') return 'max_tokens';
  return null;
}

export function mergeAnthropicTextTurns(turnTexts: string[]): string {
  const cleaned = turnTexts.map((t) => t.trim()).filter(Boolean);
  if (cleaned.length <= 1) return cleaned[0] ?? '';
  let merged = cleaned[0];
  for (let i = 1; i < cleaned.length; i++) {
    const next = cleaned[i];
    // Preserve seamless continuation when previous turn ended mid-sentence without terminal punctuation
    const endsMidSentence = !/[.!?:\n]$/.test(merged);
    merged += endsMidSentence ? ` ${next}` : `\n${next}`;
  }
  return merged;
}

