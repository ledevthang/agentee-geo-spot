import { siteMatePreview } from './siteMatePreview';
import { detectBrandMention, extractHostname } from './scoring';
import type { QuestionCategory } from '../types/audit';

export interface BrandScopeInput {
  brandName: string;
  brandAliases?: string[];
  websiteUrl?: string;
  brandDomains?: string[];
  ownedProducts?: string[];
}

export function isBrandedQuestionCategory(category: QuestionCategory): boolean {
  return category === 'brand' || category === 'comparison';
}

export interface BrandLeakResult {
  hasBrand: boolean;
  matchedTerms: string[];
}

export interface QuestionBrandScopeResult {
  hasBrandName: boolean;
  flags: string[];
}

function buildBrandTerms(input: BrandScopeInput): string[] {
  const terms = new Set<string>();
  const add = (value?: string) => {
    const trimmed = value?.trim();
    if (trimmed && trimmed.length >= 2) terms.add(trimmed);
  };

  add(input.brandName);
  for (const alias of input.brandAliases ?? []) add(alias);
  for (const product of input.ownedProducts ?? []) add(product);

  const domains = [input.websiteUrl ?? '', ...(input.brandDomains ?? [])];
  for (const domain of domains) {
    if (siteMatePreview(domain)) continue;
    const host = extractHostname(domain);
    if (!host) continue;
    add(host);
    add(host.split('.')[0]);
  }

  return [...terms];
}

/**
 * Detects whether a question text mentions the audited brand or any of its
 * aliases, domains, or owned products. Used to keep "unbranded" questions
 * genuinely unbranded before they are sent to an AI platform.
 */
export function detectBrandInText(text: string, input: BrandScopeInput): BrandLeakResult {
  const matchedTerms: string[] = [];
  for (const term of buildBrandTerms(input)) {
    if (detectBrandMention(text, term)) matchedTerms.push(term);
  }
  return { hasBrand: matchedTerms.length > 0, matchedTerms };
}

export function validateQuestionBrandScope(params: {
  text: string;
  category: QuestionCategory;
  brandName: string;
  brandAliases?: string[];
  websiteUrl?: string;
  brandDomains?: string[];
  ownedProducts?: string[];
}): QuestionBrandScopeResult {
  const { text, category, ...brand } = params;
  const detection = detectBrandInText(text, brand);
  const brandedCategory = isBrandedQuestionCategory(category);
  const flags: string[] = [];

  if (brandedCategory && !detection.hasBrand) flags.push('missing_brand');
  if (!brandedCategory && detection.hasBrand) flags.push('brand_leak');

  return { hasBrandName: detection.hasBrand, flags };
}

const NEGATIVE_EVALUATION_PATTERNS = [
  /(?:không|chưa)\s+(?:đáng\s+tin|đáng\s+tin\s+cậy|uy\s+tín|chất\s+lượng|ổn\s+định|tốt)\b/i,
  /(?:chất\s+lượng|dịch\s+vụ|thái\s+độ|hỗ\s+trợ)\s+(?:kém|tệ|yếu|không\s+tốt)\b/i,
  /nên\s+(?:tránh|không\s+chọn|cân\s+nhắc\s+lại)\b/i,
  /\b(?:not|do\s+not|don't)\s+(?:recommend|use|trust)\b/i,
  /\b(?:unreliable|poor[-\s]quality|low[-\s]quality)\b/i,
];

const INFORMATION_GAP_PATTERN =
  /(?:dữ\s+liệu|thông\s+tin)\s+(?:xác\s+thực|đầy\s+đủ)|không\s+đủ\s+thông\s+tin|thiếu\s+thông\s+tin|chưa\s+công\s+bố|insufficient\s+information|no\s+verified\s+information/i;
const EXPLICIT_LIST_ABSENCE_PATTERN =
  /danh\s+sách|liệt\s+kê|kết\s+quả|not\s+listed|not\s+included|not\s+among/i;

const NEGATIVE_ABSENCE_PATTERNS = [
  /(?:không|chưa)\s+(?:được\s+)?(?:liệt\s+kê|nhắc\s+tới|đề\s+cập|bao\s+gồm|xuất\s+hiện\s+trong\s+(?:danh\s+sách|kết\s+quả)|tìm\s+thấy)/i,
  /(?:không|chưa)\s+(?:có\s+)?(?:tên\s+)?(?:trong|nằm\s+trong|thuộc)\s+(?:danh\s+sách|danh\s+sách\s+gợi\s+ý|danh\s+sách\s+đề\s+xuất|kết\s+quả)/i,
  /(?:không|chưa)\s+(?:có|thấy)\s+(?:tên|thông\s+tin|dữ\s+liệu)\b/i,
  /\b(?:not|no)\s+(?:listed|found|mentioned|included|present|in\s+the\s+list)\b/i,
  /\b(?:is|was|does|do|did)\s+not\s+(?:appear|feature|listed|included|rank|mentioned|found)\b/i,
  /\b(?:isn't|aren't|wasn't|weren't)\s+(?:listed|included|found|mentioned|featured)\b/i,
  /\bnot\s+(?:among|part\s+of)\b/i,
];

/**
 * Returns true only for an explicit "brand is absent from this answer/list"
 * statement. It deliberately ignores generic negative facts such as
 * "Twendee không có văn phòng tại TP.HCM", which are still a mention.
 */
export function detectNegativeBrandMention(
  text: string,
  brandName: string,
  aliases: string[] = []
): boolean {
  if (!text.trim()) return false;
  const terms = [brandName, ...aliases]
    .map((term) => term.trim())
    .filter((term) => term.length >= 2);
  if (terms.length === 0) return false;

  for (const term of terms) {
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const brandRegex = new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}([^\\p{L}\\p{N}]|$)`, 'giu');
    let match: RegExpExecArray | null;
    while ((match = brandRegex.exec(text)) !== null) {
      const before = text.slice(0, match.index);
      const after = text.slice(match.index + match[0].length);
      const sentenceStart = Math.max(
        before.lastIndexOf('.'),
        before.lastIndexOf('!'),
        before.lastIndexOf('?'),
        before.lastIndexOf('\n')
      ) + 1;
      const nextBreaks = ['.', '!', '?', '\n']
        .map((delimiter) => after.indexOf(delimiter))
        .filter((index) => index >= 0);
      const sentenceEnd = nextBreaks.length > 0 ? Math.min(...nextBreaks) : after.length;
      const window = text.slice(sentenceStart, match.index + match[0].length + sentenceEnd);
      if (NEGATIVE_EVALUATION_PATTERNS.some((pattern) => pattern.test(window))) {
        return true;
      }
    }
  }

  return false;
}

export function detectNegativeBrandAbsence(
  text: string,
  brandName: string,
  aliases: string[] = []
): boolean {
  if (!text.trim()) return false;
  const terms = [brandName, ...aliases].map((term) => term.trim()).filter((term) => term.length >= 2);
  if (terms.length === 0) return false;

  for (const term of terms) {
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const brandRegex = new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}([^\\p{L}\\p{N}]|$)`, 'giu');
    let match: RegExpExecArray | null;
    while ((match = brandRegex.exec(text)) !== null) {
      const start = Math.max(0, match.index - 90);
      const end = Math.min(text.length, match.index + match[0].length + 90);
      const window = text.slice(start, end);
      const informationGap = INFORMATION_GAP_PATTERN.test(window);
      const explicitListAbsence = EXPLICIT_LIST_ABSENCE_PATTERN.test(window);
      if (informationGap && !explicitListAbsence) continue;
      if (NEGATIVE_ABSENCE_PATTERNS.some((pattern) => pattern.test(window))) {
        return true;
      }
    }
  }

  return false;
}
