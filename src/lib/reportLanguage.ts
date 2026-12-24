import type { AuditRun } from '../types/audit';

export const languages = { vi: 'Tiếng Việt', en: 'English', ja: '日本語', ko: '한국어', zh: '中文' };
export type ReportLanguage = keyof typeof languages;

function locale(value?: string): ReportLanguage | undefined {
  const code = value?.trim().toLowerCase().split(/[-_]/)[0];
  return code && Object.hasOwn(languages, code) ? (code as ReportLanguage) : undefined;
}

export function pageLanguage(url: string, declared?: string, text = ''): ReportLanguage | undefined {
  let page: URL | undefined;
  try {
    page = new URL(url);
  } catch {
    // Older audits can have an incomplete URL.
  }
  const hint =
    page &&
    (locale(page.searchParams.get('lang') ?? '') ||
      locale(page.pathname.split('/')[1]) ||
      locale(page.hostname.split('.')[0]));
  if (hint) return hint;
  const tag = locale(declared);
  if (tag) return tag;
  if (/[ぁ-ヿ]/.test(text)) return 'ja';
  if (/[가-힣]/.test(text)) return 'ko';
  if (/[一-龥]{2}/.test(text)) return 'zh';
  if (/[ăđơưạ-ỹ]/i.test(text)) return 'vi';
  if (/\b(the|and|our|your|with|for|about|services)\b/i.test(text)) return 'en';
}

export function reportLanguage({
  technical,
  config,
}: Pick<AuditRun, 'technical' | 'config'>): ReportLanguage {
  const detected = locale(technical?.page_language) ?? pageLanguage(config.website_url);
  if (detected) return detected;
  const market = config.market;
  if (/日本|japan|nhật/i.test(market)) return 'ja';
  if (/한국|korea|hàn quốc/i.test(market)) return 'ko';
  if (/中文|中国|china|chinese|trung quốc/i.test(market)) return 'zh';
  if (/việt|vietnam/i.test(market)) return 'vi';
  if (/english|tiếng anh|global|united states/i.test(market)) return 'en';
  return pageLanguage(config.website_url, '', technical?.pages?.[0]?.title) ?? 'vi';
}

// Split unusually long generated paragraphs without cutting a placeholder or Unicode character.
export function reportFragments(text: string): string[] {
  if (text.length <= 1800) return [text];
  const parts: string[] = [];
  let fragment = '';
  for (const token of text.match(/\[\[\d+\]\]|\s+|[^\s[]+|\[/gu) ?? []) {
    if (fragment && fragment.length + token.length > 1800) {
      parts.push(fragment);
      fragment = '';
    }
    for (const char of token) {
      if (fragment.length + char.length > 1800) {
        parts.push(fragment);
        fragment = '';
      }
      fragment += char;
    }
  }
  if (fragment) parts.push(fragment);
  return parts;
}

export function translationBatches(lines: string[]) {
  const batches: string[][] = [];
  let size = 0;
  for (const line of new Set(lines)) {
    if (!batches.length || size + line.length > 1800 || batches.at(-1)!.length >= 40) {
      batches.push([]);
      size = 0;
    }
    batches.at(-1)!.push(line);
    size += line.length;
  }
  return batches;
}

export function protectReportText(names: string[]) {
  const escaped = [...new Set(names.filter(Boolean))]
    .sort((a, b) => b.length - a.length)
    .map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const pattern = new RegExp(
    [
      'https?://[^\\s]+',
      '(?:[\\w-]+\\.)+[a-z]{2,}\\b(?:/[^\\s]*)?',
      '\\[\\[\\d+\\]\\]',
      ...(escaped.length ? ['(?<![\\p{L}\\d])(?:' + escaped.join('|') + ')(?![\\p{L}\\d])'] : []),
      '\\d+(?:[.,:/-]\\d+)*%?',
    ].join('|'),
    'giu',
  );
  return (text: string) => {
    const values: string[] = [];
    const masked = text.replace(pattern, (match) => '[[' + (values.push(match) - 1) + ']]');
    return {
      masked,
      restore: (translated: string) => translated.replace(/\[\[(\d+)\]\]/g, (_, i) => values[i]),
    };
  };
}
