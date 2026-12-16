import { siteMatePreview } from './siteMatePreview';
import type { DetectedSiteIdentity } from '../types/audit';
import { inferBusinessType } from './businessType';

const GENERIC_TITLES = new Set([
  'home',
  'homepage',
  'trang chủ',
  'trang chu',
  'welcome',
  'welcome to our website',
  'official site',
  'example domain',
  'untitled',
  'index',
]);

const LEGAL_SUFFIX_RE =
  /\b(software|solutions|solution|technology|technologies|group|company|corporation|corp|inc|llc|ltd|jsc|gmbh|studio|agency|digital)\b/gi;

function titleCase(input: string): string {
  return input
    .replace(/[._-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

function hostLabel(rawUrl: string): string {
  if (siteMatePreview(rawUrl)) return '';
  try {
    const withProto = /^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`;
    return new URL(withProto).hostname.toLowerCase().replace(/^www\./, '').split('.')[0] ?? '';
  } catch {
    return '';
  }
}

const GENERIC_PRODUCT_DESCRIPTOR =
  /\b(?:solutions?|systems?|services?|software|development|workflows?|automation|platform|consulting|outsourcing|integration|analytics|agents?|assistants?|sales|marketing|operations|executive|customer|support|chatbots?|management|recruitment|recruiting|events?|networking|projects?)\b/i;
const GENERIC_PRODUCT_EXACT =
  /^(?:ai|erp|crm|saas|paas|cloud|data|automation|software|platform|agent|agents)$/i;

/**
 * The identity model sometimes returns service categories ("AI Agent
 * solutions", "ERP systems") as owned products. Treating those as brand names
 * would make every unbranded question look like a brand leak, so keep only
 * product-like proper names.
 */
export function sanitizeOwnedProductNames(values: string[]): string[] {
  return Array.from(
    new Set(
      values
        .map((value) => value.replace(/\s+/g, ' ').trim())
        .filter((value) => value.length >= 2 && value.length <= 80)
        .filter((value) => !GENERIC_PRODUCT_EXACT.test(value))
        .filter((value) => !GENERIC_PRODUCT_DESCRIPTOR.test(value))
    )
  );
}

export function deriveBrandFromUrl(rawUrl: string): string {
  const label = hostLabel(rawUrl);
  return label ? titleCase(label) : 'Website';
}

export function deriveAliasesFromBrand(brandName: string, rawUrl: string): string[] {
  const aliases = new Set<string>();
  const add = (value: string) => {
    const clean = value.replace(/\s+/g, ' ').trim();
    if (clean.length >= 2 && clean.toLowerCase() !== brandName.trim().toLowerCase()) {
      aliases.add(clean);
    }
  };

  const host = hostLabel(rawUrl);
  if (host) add(titleCase(host));

  const base = brandName.replace(LEGAL_SUFFIX_RE, '').replace(/\s+/g, ' ').trim();
  if (base.length >= 3) add(base);

  const firstWord = brandName.split(/\s+/)[0] ?? '';
  if (firstWord.length >= 4) add(firstWord);

  const compact = brandName.replace(/\s+/g, '');
  if (compact.length >= 4 && compact.length <= 40) add(compact);

  return Array.from(aliases).slice(0, 8);
}

export function detectMarketFromText(text: string, rawUrl = ''): string {
  const sample = `${text} ${rawUrl}`;
  if (
    /\.vn(\/|$)/i.test(rawUrl) ||
    /[ăâđêôơưáàảãạấầẩẫậắằẳẵặéèẻẽẹếềểễệíìỉĩịóòỏõọốồổỗộớờởỡợúùủũụứừửữựýỳỷỹỵ]/i.test(
      sample
    )
  ) {
    return 'Việt Nam – Tiếng Việt';
  }
  if (/[\u3040-\u30ff]/.test(sample)) return 'Japan – Japanese';
  if (/[\uac00-\ud7af]/.test(sample)) return 'Korea – Korean';
  if (/[\u4e00-\u9fff]/.test(sample)) return 'China – Chinese';
  return 'Global – English';
}

function brandFromTitle(title: string, rawUrl: string): string | null {
  const cleaned = title.replace(/\s+/g, ' ').trim();
  if (!cleaned) return null;

  const parts = cleaned.split(/\s+[|–—·:]\s+|\s+-\s+/).map((part) => part.trim());
  for (const part of parts) {
    const lower = part.toLowerCase();
    if (!part || part.length < 2 || part.length > 60) continue;
    if (GENERIC_TITLES.has(lower)) continue;
    if (lower === hostLabel(rawUrl)) continue;
    return part;
  }
  return null;
}

function titleFromSiteContext(siteContext: string): string {
  const match = siteContext.match(/^Title:\s*(.+)$/im);
  return match?.[1]?.trim() ?? '';
}

export function buildFallbackSiteIdentity(params: {
  websiteUrl: string;
  siteContext: string;
  titles?: string[];
  hintBrand?: string;
}): DetectedSiteIdentity {
  const { websiteUrl, siteContext, titles = [], hintBrand } = params;
  const firstTitle = titles.find((title) => title.trim()) ?? titleFromSiteContext(siteContext);
  const brandName =
    brandFromTitle(firstTitle, websiteUrl) || hintBrand || deriveBrandFromUrl(websiteUrl);

  return {
    brand_name: brandName,
    brand_aliases: deriveAliasesFromBrand(brandName, websiteUrl),
    brand_domains: [],
    owned_products: [],
    market: detectMarketFromText(siteContext, websiteUrl),
    industry: '',
    business_type: inferBusinessType({ text: `${siteContext} ${firstTitle}`, url: websiteUrl }),
    confidence: 0.45,
    source: 'heuristic',
  };
}
