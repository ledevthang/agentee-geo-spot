import { pageLanguage } from '../src/lib/reportLanguage.ts';
import * as cheerio from 'cheerio';
import { getTechnicalReadinessTier } from '../src/lib/scoring.ts';
import {
  getBusinessTypeGuidance,
  inferBusinessType,
  isLocalBusinessType,
} from '../src/lib/businessType.ts';
import type {
  CrawledPageSummary,
  ReviewPlatformProfile,
  TechCheckItem,
  TechCheckResult,
  TechDimensionCode,
  TechDimensionSummary,
  TechnicalAuditResult,
} from '../src/types/audit';
import { safeFetchPublicUrl, validatePublicUrl } from './urlSecurity.ts';
import {
  fetchLocalBusinessProfile,
  fetchReviewPlatformProfiles,
} from './dataForSeo.ts';

const BOT_USER_AGENT =
  'Mozilla/5.0 (compatible; ChatGPT-User/1.0; +https://openai.com/bot)';

const REVIEW_PLATFORM_LABELS: Record<string, string> = {
  clutch: 'Clutch',
  goodfirms: 'GoodFirms',
  g2: 'G2',
  capterra: 'Capterra',
  trustpilot: 'Trustpilot',
  designrush: 'DesignRush',
};

const AI_BOT_NAMES = [
  'GPTBot',
  'ChatGPT-User',
  'OAI-SearchBot',
  'ClaudeBot',
  'Claude-User',
  'Google-Extended',
  'PerplexityBot',
];

interface ParsedPageData {
  language?: string;
  url: string;
  statusCode: number;
  title: string;
  metaDescription: string;
  wordCount: number;
  headings: Array<{ tag: string; text: string }>;
  paragraphs: string[];
  internalLinks: string[];
  externalLinks: string[];
  pdfLinks: string[];
  hasTableWithHeader: boolean;
  hasList: boolean;
  hasFaqPattern: boolean;
  hasBlufIntro: boolean;
  hasStandaloneChunks: boolean;
  hasAcronymExplanation: boolean;
  schemaTypes: string[];
  sameAsUrls: string[];
  dateModifiedList: string[];
  visibleYears: number[];
  numericMentionsCount: number;
  hasExpertQuote: boolean;
  hasProprietaryDataSignal: boolean;
  hasAboutSignal: boolean;
  hasLocalProofSignal: boolean;
  postalAddress?: string;
  isJsShell: boolean;
  bodyTextSnippet: string;
}

function parseRobotsTxt(content: string): {
  blockedBots: string[];
  sitemapUrls: string[];
} {
  const lines = content.split(/\r?\n/);
  let currentAgents: string[] = [];
  const blockedBots = new Set<string>();
  const sitemapUrls: string[] = [];

  for (const rawLine of lines) {
    const line = rawLine.split('#')[0].trim();
    if (!line) continue;
    const colonIdx = line.indexOf(':');
    if (colonIdx === -1) continue;
    const key = line.slice(0, colonIdx).trim().toLowerCase();
    const value = line.slice(colonIdx + 1).trim();

    if (key === 'user-agent') {
      currentAgents.push(value.toLowerCase());
    } else if (key === 'disallow') {
      if (value === '/' || value === '/*') {
        for (const agent of currentAgents) {
          for (const bot of AI_BOT_NAMES) {
            if (agent === '*' || agent === bot.toLowerCase()) {
              blockedBots.add(bot);
            }
          }
        }
      }
    } else if (key === 'allow') {
      // keep simple
    } else if (key === 'sitemap') {
      if (value) sitemapUrls.push(value);
      currentAgents = [];
    } else {
      currentAgents = [];
    }
  }

  return {
    blockedBots: Array.from(blockedBots),
    sitemapUrls,
  };
}

export function scoreTableAndListCoverage(
  tableCount: number,
  listCount: number,
  totalPages: number
): { score: number; result: TechCheckResult } {
  if (totalPages <= 0) return { score: 0, result: 'fail' };
  const tableRatio = tableCount / totalPages;
  const listRatio = listCount / totalPages;
  const tablePoints = tableRatio >= 0.2 ? 3 : tableRatio >= 0.05 ? 2 : tableCount >= 1 ? 1 : 0;
  const listPoints = listRatio >= 0.5 ? 2 : listCount >= 1 ? 1 : 0;
  const score = tablePoints + listPoints;
  return {
    score,
    result: score >= 5 ? 'pass' : score >= 2 ? 'partial' : 'fail',
  };
}

export function scoreB2bEntitySignals(params: {
  hasLinkedIn: boolean;
  hasWiki: boolean;
  hasReviewProfiles: boolean;
}): { score: number; result: TechCheckResult } {
  const strong = params.hasLinkedIn && (params.hasWiki || params.hasReviewProfiles);
  const partial = params.hasLinkedIn || params.hasReviewProfiles;
  return {
    score: strong ? 4 : partial ? 2 : 0,
    result: strong ? 'pass' : partial ? 'partial' : 'fail',
  };
}

function collectJsonLdObjects(node: unknown, out: Record<string, unknown>[]) {
  if (!node) return;
  if (Array.isArray(node)) {
    for (const item of node) collectJsonLdObjects(item, out);
    return;
  }
  if (typeof node === 'object') {
    const obj = node as Record<string, unknown>;
    out.push(obj);
    if (Array.isArray(obj['@graph'])) {
      collectJsonLdObjects(obj['@graph'], out);
    }
  }
}

function parseHtmlPage(
  url: string,
  statusCode: number,
  html: string,
  internalOrigins: Set<string>
): ParsedPageData {
  const $ = cheerio.load(html);
  const title = $('title').first().text().trim();
  const metaDescription =
    $('meta[name="description"]').attr('content')?.trim() ||
    $('meta[property="og:description"]').attr('content')?.trim() ||
    '';

  const schemaTypes = new Set<string>();
  const sameAsUrls = new Set<string>();
  const dateModifiedList: string[] = [];
  let postalAddress = '';

  $('script[type="application/ld+json"]').each((_, el) => {
    const raw = $(el).text().trim();
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw);
      const objs: Record<string, unknown>[] = [];
      collectJsonLdObjects(parsed, objs);
      for (const obj of objs) {
        const t = obj['@type'];
        if (typeof t === 'string') schemaTypes.add(t);
        if (Array.isArray(t)) t.forEach((x) => typeof x === 'string' && schemaTypes.add(x));
        const sameAs = obj['sameAs'];
        if (typeof sameAs === 'string') sameAsUrls.add(sameAs);
        if (Array.isArray(sameAs)) {
          sameAs.forEach((s) => typeof s === 'string' && sameAsUrls.add(s));
        }
        const dm = obj['dateModified'] || obj['datePublished'];
        if (typeof dm === 'string' && dm.trim()) dateModifiedList.push(dm.trim());

        if (!postalAddress) {
          const address = obj['address'];
          if (typeof address === 'string' && address.trim()) {
            postalAddress = address.trim();
          } else if (address && typeof address === 'object' && !Array.isArray(address)) {
            const record = address as Record<string, unknown>;
            const parts = [
              record.streetAddress,
              record.addressLocality,
              record.addressRegion,
              record.postalCode,
              record.addressCountry,
            ]
              .filter((value): value is string => typeof value === 'string' && value.trim().length > 0)
              .map((value) => value.trim());
            if (parts.length > 0) postalAddress = parts.join(', ');
          }
        }
      }
    } catch {
      // ignore malformed JSON-LD
    }
  });

  const metaModified =
    $('meta[property="article:modified_time"]').attr('content') ||
    $('meta[name="last-modified"]').attr('content');
  if (metaModified) dateModifiedList.push(metaModified);

  const internalLinks = new Set<string>();
  const externalLinks = new Set<string>();
  const pdfLinks = new Set<string>();

  $('a[href]').each((_, el) => {
    const href = $(el).attr('href')?.trim();
    if (!href || href.startsWith('#') || href.startsWith('mailto:') || href.startsWith('tel:') || href.startsWith('javascript:')) {
      return;
    }
    try {
      const resolved = new URL(href, url);
      if (resolved.pathname.toLowerCase().endsWith('.pdf')) {
        pdfLinks.add(resolved.toString());
      }
      if (internalOrigins.has(resolved.origin)) {
        resolved.hash = '';
        internalLinks.add(resolved.toString());
      } else if (resolved.protocol === 'http:' || resolved.protocol === 'https:') {
        externalLinks.add(resolved.toString());
      }
    } catch {
      // ignore invalid href
    }
  });

  const hasAboutLink = $('a[href]').toArray().some((el) => {
    const text = $(el).text().replace(/\s+/g, ' ').trim();
    const href = $(el).attr('href') ?? '';
    return (
      /(about|gioi-thieu|ve-chung-toi|who we are|our story)/i.test(text) ||
      /(about|gioi-thieu|ve-chung-toi|who-we-are|our-story)/i.test(href)
    );
  });

  // Remove non-content tags for text extraction
  $('script, style, noscript, svg').remove();

  const headings: Array<{ tag: string; text: string }> = [];
  $('h1, h2, h3, h4').each((_, el) => {
    const text = $(el).text().replace(/\s+/g, ' ').trim();
    if (text) headings.push({ tag: el.tagName.toLowerCase(), text });
  });

  const paragraphs: string[] = [];
  $('p, li').each((_, el) => {
    const text = $(el).text().replace(/\s+/g, ' ').trim();
    if (text.length >= 25) paragraphs.push(text);
  });

  const bodyText = ($('main').text() || $('body').text() || '')
    .replace(/\s+/g, ' ')
    .trim();
  const words = bodyText ? bodyText.split(/\s+/) : [];
  const wordCount = words.length;

  const hasTableWithHeader =
    $('table th').length > 0 || ($('table tr').length >= 2 && $('table td').length >= 4);
  const hasList = $('ul li, ol li').length >= 3;

  const questionHeadingRegex =
    /(\?|là gì|như thế nào|tại sao|khi nào|bao nhiêu|what is|how to|why |which )/i;
  const hasFaqPattern =
    schemaTypes.has('FAQPage') ||
    headings.some((h) => /faq|câu hỏi thường gặp|hỏi đáp/i.test(h.text) || questionHeadingRegex.test(h.text));

  const firstPara = paragraphs[0] ?? '';
  const hasBlufIntro = firstPara.length >= 40 && firstPara.length <= 420;

  const mediumParas = paragraphs.filter((p) => {
    const wc = p.split(/\s+/).length;
    return wc >= 25 && wc <= 180;
  });
  const hasStandaloneChunks = mediumParas.length >= 2;

  const hasAcronymExplanation = /\([A-Z]{2,8}\)/.test(bodyText);

  const yearMatches = bodyText.match(/\b(202[0-9])\b/g) ?? [];
  const visibleYears = yearMatches.map(Number);

  const numericMatches = bodyText.match(/\b\d+([.,]\d+)?\s*(%|triệu|tỷ|nghìn|ms|s|x|k|m|\+)?\b/gi) ?? [];
  const numericMentionsCount = numericMatches.length;

  const hasExpertQuote =
    $('blockquote').length > 0 ||
    /(theo ông|theo bà|chia sẻ|nhận định|according to|ceo|cto|founder)/i.test(bodyText);

  const hasProprietaryDataSignal =
    /(khảo sát|nghiên cứu|báo cáo nội bộ|case study|dữ liệu từ|benchmark|survey|study)/i.test(bodyText);

  const hasAboutSignal =
    hasAboutLink ||
    headings.some((h) => /(about|gioi-thieu|ve-chung-toi|who we are|our story)/i.test(h.text));
  const hasLocalProofSignal =
    /(before\s*\/?\s*after|before-and-after|trước\s*\/?\s*sau|review khách hàng|khách hàng đánh giá|google review|đánh giá của khách|testimonial|feedback khách|bảng giá|price list|service menu|menu dịch vụ|booking|đặt lịch|gallery|thư viện ảnh|hình ảnh thực tế)/i.test(bodyText);

  const isJsShell =
    wordCount < 60 &&
    (/id=["'](root|app|__next)["']/i.test(html) || $('script[src]').length >= 2);

  return {
    url,
    statusCode,
    title,
    metaDescription,
    wordCount,
    headings,
    paragraphs,
    internalLinks: Array.from(internalLinks),
    externalLinks: Array.from(externalLinks),
    pdfLinks: Array.from(pdfLinks),
    hasTableWithHeader,
    hasList,
    hasFaqPattern,
    hasBlufIntro,
    hasStandaloneChunks,
    hasAcronymExplanation,
    schemaTypes: Array.from(schemaTypes),
    sameAsUrls: Array.from(sameAsUrls),
    dateModifiedList,
    visibleYears,
    numericMentionsCount,
    hasExpertQuote,
    hasProprietaryDataSignal,
    hasAboutSignal,
    hasLocalProofSignal,
    postalAddress: postalAddress || undefined,
    isJsShell,
    language: pageLanguage(url, $('html').attr('lang') || $('meta[property="og:locale"]').attr('content'), bodyText.slice(0, 1500)),
    bodyTextSnippet: bodyText.slice(0, 900),
  };
}

export async function crawlAndAuditWebsite(params: {
  websiteUrl: string;
  scopeToPreview?: boolean;
  brandName: string;
  brandAliases?: string[];
  brandDomains?: string[];
  market?: string;
  maxPages?: number;
  onProgress?: (msg: string) => void;
}): Promise<TechnicalAuditResult> {
  const {
    websiteUrl,
    scopeToPreview = false,
    brandName,
    brandAliases = [],
    brandDomains = [],
    market = '',
    maxPages = 15,
    onProgress,
  } = params;
  const targetUrl = await validatePublicUrl(websiteUrl);
  const baseOrigin = targetUrl.origin;
  const scopeRoot = scopeToPreview ? targetUrl.href : undefined;
  const resourceRoot = scopeRoot ?? `${baseOrigin}/`;
  const inScope = (url: string) => !scopeRoot || url.startsWith(scopeRoot);
  const secondaryOrigins: string[] = [];
  for (const domain of scopeToPreview ? [] : brandDomains) {
    const raw = domain.trim();
    if (!raw) continue;
    try {
      const normalized = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
      const validated = await validatePublicUrl(normalized);
      if (validated.origin !== baseOrigin && !secondaryOrigins.includes(validated.origin)) {
        secondaryOrigins.push(validated.origin);
      }
    } catch {
      // Ignore invalid secondary domains; they must not fail the primary audit.
    }
  }
  const internalOrigins = new Set([baseOrigin, ...secondaryOrigins]);

  onProgress?.(
    `Đang kiểm tra robots.txt và sitemap.xml tại ${targetUrl.hostname}${
      secondaryOrigins.length > 0
        ? ` + ${secondaryOrigins.map((origin) => new URL(origin).hostname).join(', ')}`
        : ''
    }...`
  );

  let robotsTxtFound = false;
  let robotsBlocksAi: string[] = [];
  let sitemapUrlsFromRobots: string[] = [];

  try {
    const { response } = await safeFetchPublicUrl(`${resourceRoot}robots.txt`, {
      headers: { 'User-Agent': BOT_USER_AGENT },
      timeoutMs: 7000,
    });
    if (response.ok) {
      robotsTxtFound = true;
      const text = await response.text();
      const parsed = parseRobotsTxt(text);
      robotsBlocksAi = parsed.blockedBots;
      sitemapUrlsFromRobots = parsed.sitemapUrls;
    }
  } catch {
    // robots.txt unavailable
  }

  let sitemapFound = false;
  let workingSitemapUrl: string | undefined;
  const candidateUrls: string[] = [
    targetUrl.toString(),
    ...secondaryOrigins.map((origin) => `${origin}/`),
  ];
  const sitemapCandidates = [
    ...sitemapUrlsFromRobots,
    ...(scopeRoot ? [scopeRoot] : Array.from(internalOrigins, (origin) => `${origin}/`))
      .flatMap((root) => [`${root}sitemap.xml`, `${root}sitemap_index.xml`]),
  ].filter(inScope);

  const extractLocsFromSitemap = (xml: string) =>
    Array.from(xml.matchAll(/<loc>(.*?)<\/loc>/gi)).map((m) => m[1].trim());

  for (const smUrl of Array.from(new Set(sitemapCandidates)).slice(0, 8)) {
    try {
      const { response, finalUrl } = await safeFetchPublicUrl(smUrl, {
        headers: { 'User-Agent': BOT_USER_AGENT },
        timeoutMs: 8000,
      });
      if (response.ok) {
        const xml = await response.text();
        if (inScope(finalUrl) && xml.includes('<loc>')) {
          sitemapFound = true;
          workingSitemapUrl = finalUrl;
          const locMatches = extractLocsFromSitemap(xml);
          const childSitemaps: string[] = [];
          for (const loc of locMatches) {
            try {
              const u = new URL(loc);
              if (!internalOrigins.has(u.origin) || !inScope(u.href)) continue;
              if (loc.endsWith('.xml')) {
                childSitemaps.push(u.toString());
              } else if (!loc.endsWith('.pdf')) {
                candidateUrls.push(u.toString());
              }
            } catch {
              // skip invalid loc
            }
          }
          // If sitemap_index, inspect first child sitemap so internal URLs are still discovered
          for (const childSm of childSitemaps.slice(0, 2)) {
            if (candidateUrls.length >= maxPages * 2) break;
            try {
              const { response: childRes, finalUrl: childUrl } = await safeFetchPublicUrl(childSm, {
                headers: { 'User-Agent': BOT_USER_AGENT },
                timeoutMs: 6000,
              });
              if (childRes.ok && inScope(childUrl)) {
                const childXml = await childRes.text();
                for (const loc of extractLocsFromSitemap(childXml)) {
                  try {
                    const u = new URL(loc);
                    if (internalOrigins.has(u.origin) && inScope(u.href) && !loc.endsWith('.xml') && !loc.endsWith('.pdf')) {
                      candidateUrls.push(u.toString());
                    }
                  } catch {
                    // skip invalid loc
                  }
                }
              }
            } catch {
              // ignore child sitemap error
            }
          }
          break;
        }
      }
    } catch {
      // ignore sitemap error
    }
  }

  const uniqueQueue: string[] = [];
  const queuedSet = new Set<string>();
  const enqueue = (u: string) => {
    const clean = u.replace(/\/$/, '') || u;
    if (inScope(u) && !queuedSet.has(clean) && uniqueQueue.length < maxPages * 2) {
      queuedSet.add(clean);
      uniqueQueue.push(u);
    }
  };
  candidateUrls.forEach(enqueue);

  const crawledPages: ParsedPageData[] = [];
  let queueIdx = 0;

  while (queueIdx < uniqueQueue.length && crawledPages.length < maxPages) {
    const batch = uniqueQueue.slice(queueIdx, Math.min(queueIdx + 4, uniqueQueue.length));
    queueIdx += batch.length;

    onProgress?.(
      `Đang thu thập HTML (bot AI) ${crawledPages.length + 1}–${Math.min(
        crawledPages.length + batch.length,
        maxPages
      )} trang...`
    );

    const results = await Promise.all(
      batch.map(async (pageUrl) => {
        try {
          const { response, finalUrl } = await safeFetchPublicUrl(pageUrl, {
            headers: {
              'User-Agent': BOT_USER_AGENT,
              Accept: 'text/html,application/xhtml+xml',
            },
            timeoutMs: 9000,
          });
          if (!inScope(finalUrl)) return null;
          const contentType = response.headers.get('content-type') || '';
          if (!contentType.includes('text/html') && !contentType.includes('xhtml')) {
            return null;
          }
          const html = await response.text();
          return parseHtmlPage(finalUrl, response.status, html, internalOrigins);
        } catch {
          return null;
        }
      })
    );

    for (const p of results) {
      if (!p) continue;
      if (crawledPages.length < maxPages) {
        crawledPages.push(p);
        // Only follow links from alive (2xx/3xx) pages so 404 templates don't pollute queue
        if (p.statusCode >= 200 && p.statusCode < 400) {
          const sortedLinks = [...p.internalLinks].sort((a, b) => {
            const priority = (u: string) =>
              /(about|gioi-thieu|service|dich-vu|faq|pricing|bang-gia|case|blog)/i.test(u) ? 0 : 1;
            return priority(a) - priority(b);
          });
          sortedLinks.slice(0, 10).forEach(enqueue);
        }
      }
    }
  }

  if (crawledPages.length === 0 || (scopeToPreview && !crawledPages.some((page) => page.statusCode >= 200 && page.statusCode < 300))) {
    throw new Error(
      `Không thể tải nội dung HTML từ ${websiteUrl}. Website có thể đang chặn bot hoặc không phản hồi.`
    );
  }

  // Evaluate Rule-Based Checks D1–D6 (Total = 100 pts)
  const checks: TechCheckItem[] = [];
  const okPages = crawledPages.filter((p) => p.statusCode >= 200 && p.statusCode < 400);
  const brokenPagesCount = crawledPages.filter((p) => p.statusCode >= 400).length;
  const evalPages = okPages.length > 0 ? okPages : crawledPages;
  const homepage = evalPages[0];
  const businessType = inferBusinessType({
    text: [
      brandName,
      homepage.title,
      homepage.metaDescription,
      ...evalPages.map((p) => `${p.title} ${p.metaDescription} ${p.bodyTextSnippet}`),
    ].join(' '),
    url: baseOrigin,
  });
  const localBusiness = isLocalBusinessType(businessType);
  const localProfile = localBusiness
    ? await fetchLocalBusinessProfile({
        brandName,
        websiteUrl: baseOrigin,
        market,
        address: homepage.postalAddress,
        text: evalPages
          .map(
            (page) =>
              `${page.title} ${page.metaDescription} ${page.bodyTextSnippet} ${page.postalAddress ?? ''}`
          )
          .join(' '),
      })
    : null;
  const reviewProfileResult = localBusiness
    ? { profiles: [] as ReviewPlatformProfile[], cost_usd: 0 }
    : await fetchReviewPlatformProfiles({
        brandName,
        brandAliases,
        websiteUrl: baseOrigin,
        market,
      });
  const reviewProfiles = reviewProfileResult.profiles;
  const allSchemas = new Set(evalPages.flatMap((p) => p.schemaTypes));
  const allSameAs = new Set(evalPages.flatMap((p) => p.sameAsUrls));
  const allExternal = new Set(evalPages.flatMap((p) => p.externalLinks));
  const allPdfCount = evalPages.reduce((s, p) => s + p.pdfLinks.length, 0);
  const nonJsShellPages = okPages.filter((p) => !p.isJsShell && p.wordCount >= 80);
  const jsShellCount = okPages.filter((p) => p.isJsShell).length;

  // D1: Technical AI Readiness (20 pts)
  checks.push({
    id: 'D1-1',
    dimension: 'D1',
    criterion: 'Cho phép bot AI truy cập (robots.txt)',
    description: 'Kiểm tra robots.txt không chặn GPTBot, ChatGPT-User, OAI-SearchBot, ClaudeBot, Google-Extended.',
    result: robotsBlocksAi.length === 0 ? 'pass' : robotsBlocksAi.length <= 2 ? 'partial' : 'fail',
    score: robotsBlocksAi.length === 0 ? 5 : robotsBlocksAi.length <= 2 ? 2.5 : 0,
    max_score: 5,
    evidence_url: robotsTxtFound ? `${resourceRoot}robots.txt` : undefined,
    evidence_excerpt: robotsTxtFound
      ? robotsBlocksAi.length === 0
        ? 'Không phát hiện lệnh Disallow đối với các bot AI phổ biến.'
        : `Phát hiện chặn bot: ${robotsBlocksAi.join(', ')}`
      : 'Không tìm thấy robots.txt (HTTP 404 — mặc định cho phép thu thập).',
  });

  const ssrRatio = okPages.length > 0 ? nonJsShellPages.length / okPages.length : 0;
  checks.push({
    id: 'D1-2',
    dimension: 'D1',
    criterion: 'Nội dung nằm trong HTML ban đầu (SSR / Static)',
    description: 'Bot AI thường không chạy JavaScript phức tạp; HTML tĩnh cần chứa đầy đủ văn bản.',
    result: ssrRatio >= 0.8 ? 'pass' : ssrRatio >= 0.4 ? 'partial' : 'fail',
    score: ssrRatio >= 0.8 ? 6 : ssrRatio >= 0.4 ? 3 : 0,
    max_score: 6,
    evidence_url: homepage.statusCode < 400 ? homepage.url : undefined,
    evidence_excerpt: `${nonJsShellPages.length}/${okPages.length} trang hợp lệ trả về ≥80 từ trong HTML thô (Trang chủ: ${homepage.wordCount} từ${
      jsShellCount > 0 ? `; ${jsShellCount} trang dạng JS Shell khiến bot HTML thấy trang trắng` : ''
    }).`,
  });

  checks.push({
    id: 'D1-3',
    dimension: 'D1',
    criterion: 'Sitemap XML hợp lệ',
    description: 'Có sitemap.xml giúp bot AI khám phá toàn bộ cấu trúc trang.',
    result: sitemapFound ? 'pass' : 'fail',
    score: sitemapFound ? 4 : 0,
    max_score: 4,
    evidence_url: workingSitemapUrl,
    evidence_excerpt: sitemapFound
      ? `Tìm thấy sitemap hợp lệ với ${candidateUrls.length} URL khám phá được${
          brokenPagesCount > 0 ? ` (${brokenPagesCount} URL trả lỗi HTTP 4xx/5xx khi crawl)` : ''
        }.`
      : 'Không tìm thấy sitemap.xml hoặc sitemap_index.xml (HTTP 404).',
  });

  checks.push({
    id: 'D1-4',
    dimension: 'D1',
    criterion: 'Structured Data (JSON-LD) cơ bản',
    description: 'Trang web khai báo JSON-LD để cung cấp ngữ cảnh máy đọc được.',
    result: allSchemas.size >= 2 ? 'pass' : allSchemas.size === 1 ? 'partial' : 'fail',
    score: allSchemas.size >= 2 ? 3 : allSchemas.size === 1 ? 1.5 : 0,
    max_score: 3,
    evidence_url: homepage.statusCode < 400 ? homepage.url : undefined,
    evidence_excerpt:
      allSchemas.size > 0
        ? `Phát hiện các schema: ${Array.from(allSchemas).join(', ')}`
        : 'Chưa phát hiện thẻ script application/ld+json.',
  });

  checks.push({
    id: 'D1-5',
    dimension: 'D1',
    criterion: 'Tối ưu tài liệu PDF (ít phụ thuộc PDF thô)',
    description: 'Hạn chế nhồi nội dung quan trọng chỉ trong file PDF không có bản HTML.',
    result: allPdfCount === 0 ? 'pass' : allPdfCount <= 3 ? 'partial' : 'fail',
    score: allPdfCount === 0 ? 2 : allPdfCount <= 3 ? 1 : 0,
    max_score: 2,
    evidence_url: homepage.statusCode < 400 ? homepage.url : undefined,
    evidence_excerpt: `Phát hiện ${allPdfCount} liên kết .pdf trên ${evalPages.length} trang hợp lệ đã crawl.`,
  });

  // D2: Content Architecture for RAG (25 pts)
  const faqPages = evalPages.filter((p) => p.hasFaqPattern);
  checks.push({
    id: 'D2-1',
    dimension: 'D2',
    criterion: 'Mục FAQ & Heading dạng câu hỏi',
    description: 'Câu hỏi trực tiếp trong H2/H3 hoặc FAQPage schema giúp khớp truy vấn hội thoại.',
    result: faqPages.length >= 2 ? 'pass' : faqPages.length === 1 ? 'partial' : 'fail',
    score: faqPages.length >= 2 ? 6 : faqPages.length === 1 ? 3 : 0,
    max_score: 6,
    evidence_url: faqPages[0]?.url ?? (homepage.statusCode < 400 ? homepage.url : undefined),
    evidence_excerpt:
      faqPages.length > 0
        ? `Tìm thấy cấu trúc FAQ/heading câu hỏi trên ${faqPages.length} trang.`
        : 'Chưa thấy mục FAQ hoặc heading dạng câu hỏi.',
  });

  const blufPages = evalPages.filter((p) => p.hasBlufIntro);
  checks.push({
    id: 'D2-2',
    dimension: 'D2',
    criterion: 'Đoạn mở đầu trả lời thẳng (BLUF)',
    description: 'Đoạn văn đầu trang ngắn gọn (40–420 ký tự), đi thẳng vào khái niệm/giá trị cốt lõi.',
    result: blufPages.length >= Math.ceil(evalPages.length * 0.5) ? 'pass' : blufPages.length >= 1 ? 'partial' : 'fail',
    score: blufPages.length >= Math.ceil(evalPages.length * 0.5) ? 5 : blufPages.length >= 1 ? 2.5 : 0,
    max_score: 5,
    evidence_url: blufPages[0]?.url ?? (homepage.statusCode < 400 ? homepage.url : undefined),
    evidence_excerpt: `${blufPages.length}/${evalPages.length} trang hợp lệ có đoạn mở đầu dạng BLUF.`,
  });

  const chunkPages = evalPages.filter((p) => p.hasStandaloneChunks);
  checks.push({
    id: 'D2-3',
    dimension: 'D2',
    criterion: 'Khối nội dung tự đứng độc lập (RAG Chunks)',
    description: 'Đoạn văn bản mạch lạc (25–180 từ/đoạn), dễ trích xuất làm ngữ cảnh RAG.',
    result: chunkPages.length >= Math.ceil(evalPages.length * 0.6) ? 'pass' : chunkPages.length >= 1 ? 'partial' : 'fail',
    score: chunkPages.length >= Math.ceil(evalPages.length * 0.6) ? 6 : chunkPages.length >= 1 ? 3 : 0,
    max_score: 6,
    evidence_url: chunkPages[0]?.url ?? (homepage.statusCode < 400 ? homepage.url : undefined),
    evidence_excerpt: `${chunkPages.length}/${evalPages.length} trang hợp lệ đạt chuẩn phân khối đoạn văn.`,
  });

  const tablePages = evalPages.filter((p) => p.hasTableWithHeader);
  const listPages = evalPages.filter((p) => p.hasList);
  const tableAndList = scoreTableAndListCoverage(
    tablePages.length,
    listPages.length,
    evalPages.length
  );
  checks.push({
    id: 'D2-4',
    dimension: 'D2',
    criterion: 'Bảng HTML (có header) & danh sách có cấu trúc',
    description:
      'Bảng so sánh có header giúp LLM trích xuất thông số chính xác; danh sách ul/ol chỉ là tín hiệu bổ trợ, không thay thế bảng so sánh.',
    result: tableAndList.result,
    score: tableAndList.score,
    max_score: 5,
    evidence_url: tablePages[0]?.url ?? listPages[0]?.url ?? (homepage.statusCode < 400 ? homepage.url : undefined),
    evidence_excerpt: `${tablePages.length}/${evalPages.length} trang có bảng HTML có header; ${listPages.length}/${evalPages.length} trang có danh sách cấu trúc.`,
  });

  const acronymPages = evalPages.filter((p) => p.hasAcronymExplanation);
  checks.push({
    id: 'D2-5',
    dimension: 'D2',
    criterion: 'Giải thích thuật ngữ & từ viết tắt rõ ràng',
    description: 'Định nghĩa từ viết tắt ngay trong ngoặc giúp tránh mơ hồ ngữ nghĩa.',
    result: acronymPages.length >= 1 ? 'pass' : 'partial',
    score: acronymPages.length >= 1 ? 3 : 1.5,
    max_score: 3,
    evidence_url: acronymPages[0]?.url ?? (homepage.statusCode < 400 ? homepage.url : undefined),
    evidence_excerpt:
      acronymPages.length >= 1
        ? `Phát hiện định nghĩa viết tắt chuẩn hóa trên ${acronymPages.length} trang.`
        : 'Ít thấy mẫu giải thích thuật ngữ viết tắt dạng "Tên đầy đủ (Viết tắt)".',
  });

  // D3: CITABLE Score (25 pts)
  const inboundCounts = new Map<string, number>();
  for (const p of evalPages) {
    for (const link of p.internalLinks) {
      const clean = link.replace(/\/$/, '');
      inboundCounts.set(clean, (inboundCounts.get(clean) ?? 0) + 1);
    }
  }
  const pagesWithInbound = evalPages.slice(1).filter((p) => (inboundCounts.get(p.url.replace(/\/$/, '')) ?? 0) > 0);
  const internalLinkPass = evalPages.length === 1 ? homepage.internalLinks.length >= 5 : pagesWithInbound.length >= Math.floor((evalPages.length - 1) * 0.7);
  checks.push({
    id: 'D3-1',
    dimension: 'D3',
    criterion: 'Mạng lưới liên kết nội bộ (hạn chế trang mồ côi)',
    description: 'Các trang dịch vụ/nội dung được liên kết hai chiều từ trang chủ và trang con.',
    result: internalLinkPass ? 'pass' : 'partial',
    score: internalLinkPass ? 6 : 3,
    max_score: 6,
    evidence_url: homepage.statusCode < 400 ? homepage.url : undefined,
    evidence_excerpt: `Trang chủ có ${homepage.internalLinks.length} liên kết nội bộ${
      brokenPagesCount > 0 ? ` (${brokenPagesCount} URL trả lỗi HTTP ≥400)` : ''
    }.`,
  });

  const localEntitySchemas = [
    'LocalBusiness',
    'BeautySalon',
    'HealthAndBeautyBusiness',
    'Store',
    'ProfessionalService',
    'MedicalBusiness',
    'Dentist',
    'Restaurant',
    'Hotel',
    'LodgingBusiness',
    'HomeAndConstructionBusiness',
  ];
  const hasLocalEntitySchema = localEntitySchemas.some((schema) => allSchemas.has(schema));
  const hasCoreEntitySchema =
    hasLocalEntitySchema ||
    allSchemas.has('Organization') ||
    allSchemas.has('WebSite') ||
    allSchemas.has('ProfessionalService') ||
    allSchemas.has('Corporation');
  const hasAuthorSchema =
    allSchemas.has('Person') ||
    allSchemas.has('Author') ||
    allSchemas.has('Article') ||
    allSchemas.has('BlogPosting');
  const entityScore = localBusiness
    ? hasCoreEntitySchema
      ? 6
      : 0
    : hasCoreEntitySchema
    ? hasAuthorSchema
      ? 6
      : 4
    : 0;
  checks.push({
    id: 'D3-2',
    dimension: 'D3',
    criterion: localBusiness
      ? 'Schema LocalBusiness / Organization / WebSite'
      : 'Schema Organization / WebSite / Author',
    description: localBusiness
      ? 'Với dịch vụ địa phương, LocalBusiness/BeautySalon là schema thực thể đúng; Author không bắt buộc.'
      : 'Khai báo thực thể sở hữu là bắt buộc; Author/Article là điểm cộng cho nội dung chuyên môn.',
    result: entityScore >= 6 ? 'pass' : entityScore > 0 ? 'partial' : 'fail',
    score: entityScore,
    max_score: 6,
    evidence_url: homepage.statusCode < 400 ? homepage.url : undefined,
    evidence_excerpt:
      allSchemas.size > 0
        ? `Schema hiện có: ${Array.from(allSchemas).join(', ')}${
            localBusiness ? '; LocalBusiness/BeautySalon được chấp nhận cho loại hình địa phương.' : ''
          }${!localBusiness && hasCoreEntitySchema && !hasAuthorSchema ? '; có thể bổ sung Author/Article để tăng 2 điểm.' : ''}`
        : 'Thiếu Organization/WebSite/Author schema.',
  });

  const hasCommercialSchema = allSchemas.has('AggregateRating') || allSchemas.has('Offer') || allSchemas.has('Product') || allSchemas.has('Service');
  checks.push({
    id: 'D3-3',
    dimension: 'D3',
    criterion: 'Structured Data về dịch vụ / đánh giá / giá',
    description: 'Khai báo Service, Product, Offer hoặc AggregateRating.',
    result: hasCommercialSchema ? 'pass' : 'fail',
    score: hasCommercialSchema ? 4 : 0,
    max_score: 4,
    evidence_url: homepage.statusCode < 400 ? homepage.url : undefined,
    evidence_excerpt: hasCommercialSchema
      ? 'Có khai báo schema thương mại/đánh giá.'
      : 'Chưa phát hiện Service, Offer hoặc AggregateRating schema.',
  });

  const aboutPage = evalPages.find(
    (p) =>
      /(about|gioi-thieu|company|ve-chung-toi|who-we-are|our-story)/i.test(p.url) ||
      p.hasAboutSignal
  );
  const hasAboutPage = Boolean(aboutPage);
  checks.push({
    id: 'D3-4',
    dimension: 'D3',
    criterion: 'Trang Giới thiệu (About) rõ ràng',
    description: 'Trang About giúp AI xác minh năng lực, lịch sử và pháp nhân doanh nghiệp.',
    result: hasAboutPage ? 'pass' : 'fail',
    score: hasAboutPage ? 5 : 0,
    max_score: 5,
    evidence_url: aboutPage?.url ?? (homepage.statusCode < 400 ? homepage.url : undefined),
    evidence_excerpt: hasAboutPage
      ? 'Tìm thấy trang About/Giới thiệu trong cấu trúc website.'
      : 'Chưa phát hiện trang /about hoặc /gioi-thieu trong mẫu crawl.',
  });

  const normalizeBrandKey = (value: string) =>
    value
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]/g, '');
  const brandKeys = Array.from(
    new Set([brandName, ...brandAliases].map(normalizeBrandKey).filter((key) => key.length >= 3))
  );
  const pagesMentioningBrand =
    brandKeys.length > 0
      ? evalPages.filter((p) => {
          const pageKey = normalizeBrandKey(`${p.title} ${p.bodyTextSnippet}`);
          return brandKeys.some((key) => pageKey.includes(key));
        })
      : [];
  const brandMentionRatio =
    evalPages.length > 0 ? pagesMentioningBrand.length / evalPages.length : 0;
  const brandMentionResult: TechCheckResult =
    brandMentionRatio >= 0.7 ? 'pass' : brandMentionRatio >= 0.3 ? 'partial' : 'fail';
  checks.push({
    id: 'D3-5',
    dimension: 'D3',
    criterion: 'Tên thương hiệu nêu rõ nhất quán trong nội dung',
    description: 'Thương hiệu xuất hiện rõ ràng trong title và nội dung các trang cốt lõi.',
    result: brandMentionResult,
    score: brandMentionResult === 'pass' ? 4 : brandMentionResult === 'partial' ? 2 : 0,
    max_score: 4,
    evidence_url: homepage.statusCode < 400 ? homepage.url : undefined,
    evidence_excerpt: `${pagesMentioningBrand.length}/${evalPages.length} trang hợp lệ nêu rõ tên thương hiệu "${brandName}"${
      brandAliases.length > 0 ? ` (aliases: ${brandAliases.join(', ')})` : ''
    }.`,
  });

  // D4: Data Density & Information Gain (15 pts)
  const totalWords = evalPages.reduce((s, p) => s + p.wordCount, 0);
  const totalNumbers = evalPages.reduce((s, p) => s + p.numericMentionsCount, 0);
  const numsPer500 = totalWords > 0 ? Math.round(((totalNumbers / totalWords) * 500) * 10) / 10 : 0;
  checks.push({
    id: 'D4-1',
    dimension: 'D4',
    criterion: 'Mật độ số liệu định lượng (số liệu / 500 từ)',
    description: 'Nội dung giàu số liệu cụ thể (tỷ lệ, SLA, quy mô, KPI) dễ được AI trích dẫn.',
    result: numsPer500 >= 4 ? 'pass' : numsPer500 >= 1.5 ? 'partial' : 'fail',
    score: numsPer500 >= 4 ? 5 : numsPer500 >= 1.5 ? 2.5 : 0,
    max_score: 5,
    evidence_url: homepage.statusCode < 400 ? homepage.url : undefined,
    evidence_excerpt: `Trung bình ${numsPer500} điểm số liệu / 500 từ (${totalNumbers} số liệu trên ${totalWords} từ).`,
  });

  checks.push({
    id: 'D4-2',
    dimension: 'D4',
    criterion: 'Trích dẫn nguồn tham khảo bên ngoài',
    description: 'Liên kết tới nguồn uy tín, tài liệu tiêu chuẩn hoặc đối tác công nghệ.',
    result: allExternal.size >= 5 ? 'pass' : allExternal.size >= 1 ? 'partial' : 'fail',
    score: allExternal.size >= 5 ? 4 : allExternal.size >= 1 ? 2 : 0,
    max_score: 4,
    evidence_url: homepage.statusCode < 400 ? homepage.url : undefined,
    evidence_excerpt: `Phát hiện ${allExternal.size} liên kết ngoài duy nhất từ các trang đã crawl.`,
  });

  const expertQuotePages = evalPages.filter((p) => p.hasExpertQuote);
  checks.push({
    id: 'D4-3',
    dimension: 'D4',
    criterion: 'Trích dẫn nhận định chuyên gia / lãnh đạo',
    description: 'Tăng tín hiệu E-E-A-T và tính xác thực của nội dung.',
    result: expertQuotePages.length >= 1 ? 'pass' : 'fail',
    score: expertQuotePages.length >= 1 ? 3 : 0,
    max_score: 3,
    evidence_url: expertQuotePages[0]?.url ?? (homepage.statusCode < 400 ? homepage.url : undefined),
    evidence_excerpt:
      expertQuotePages.length >= 1
        ? `Phát hiện tín hiệu trích dẫn chuyên gia/lãnh đạo trên ${expertQuotePages.length} trang.`
        : 'Chưa phát hiện blockquote hoặc trích dẫn chuyên gia.',
  });

  const proofPages = localBusiness
    ? evalPages.filter((p) => p.hasLocalProofSignal)
    : evalPages.filter((p) => p.hasProprietaryDataSignal);
  checks.push({
    id: 'D4-4',
    dimension: 'D4',
    criterion: localBusiness
      ? 'Bằng chứng thực tế: review, before/after, menu/giá'
      : 'Dữ liệu độc quyền / Case study thực tế',
    description: localBusiness
      ? 'Với dịch vụ địa phương, review khách hàng, ảnh before/after, menu/giá và quy trình đặt lịch là bằng chứng AI dùng để so sánh.'
      : 'Information Gain: nghiên cứu nội bộ, benchmark hoặc case study.',
    result: proofPages.length >= 1 ? 'pass' : 'fail',
    score: proofPages.length >= 1 ? 3 : 0,
    max_score: 3,
    evidence_url: proofPages[0]?.url ?? (homepage.statusCode < 400 ? homepage.url : undefined),
    evidence_excerpt:
      proofPages.length >= 1
        ? localBusiness
          ? `Phát hiện review/before-after/menu/giá trên ${proofPages.length} trang.`
          : `Phát hiện tín hiệu case study / báo cáo số liệu riêng trên ${proofPages.length} trang.`
        : localBusiness
        ? 'Chưa thấy review, ảnh before/after, menu/giá hoặc quy trình đặt lịch.'
        : 'Chưa thấy case study hoặc dữ liệu nghiên cứu độc quyền.',
  });

  // D5: Entity & Brand Signals (10 pts)
  const coreEntityForSameAs = localBusiness
    ? hasLocalEntitySchema || allSchemas.has('Organization')
    : allSchemas.has('Organization') ||
      allSchemas.has('ProfessionalService') ||
      allSchemas.has('WebSite');
  checks.push({
    id: 'D5-1',
    dimension: 'D5',
    criterion: localBusiness
      ? 'Schema LocalBusiness & thuộc tính sameAs'
      : 'Organization Schema & thuộc tính sameAs',
    description: localBusiness
      ? 'LocalBusiness/BeautySalon + sameAs kết nối hồ sơ Google, Facebook, Instagram… là tín hiệu đúng cho dịch vụ địa phương.'
      : 'Kết nối thực thể thương hiệu với các hồ sơ xác thực trên web.',
    result:
      coreEntityForSameAs && allSameAs.size > 0
        ? 'pass'
        : coreEntityForSameAs || allSameAs.size > 0
        ? 'partial'
        : 'fail',
    score:
      coreEntityForSameAs && allSameAs.size > 0
        ? 4
        : coreEntityForSameAs || allSameAs.size > 0
        ? 2
        : 0,
    max_score: 4,
    evidence_url: homepage.statusCode < 400 ? homepage.url : undefined,
    evidence_excerpt:
      allSameAs.size > 0
        ? `sameAs links: ${Array.from(allSameAs).slice(0, 4).join(', ')}`
        : 'Thiếu thuộc tính sameAs trong schema thực thể.',
  });

  const reviewProfileUrls = reviewProfiles.map((profile) => profile.url);
  const allUrlsCombined = [...allSameAs, ...allExternal, ...reviewProfileUrls];
  const hasLinkedIn = allUrlsCombined.some((u) => u.includes('linkedin.com'));
  const hasWiki = allUrlsCombined.some((u) => u.includes('wikipedia.org') || u.includes('wikidata.org'));
  const hasReviews =
    reviewProfiles.length > 0 ||
    allUrlsCombined.some((u) => /(clutch\.co|g2\.com|trustpilot|goodfirms|capterra)/i.test(u));
  const hasLocalGoogle = allUrlsCombined.some((u) =>
    /(google\.[^/]+\/maps|g\.page|goo\.gl\/maps|maps\.app\.goo\.gl|business\.google)/i.test(u)
  );
  const hasLocalReviews = allUrlsCombined.some((u) =>
    /(yelp|tripadvisor|trustpilot|booksy|fresha|treatwell|styleseat|vagaro|mindbody)/i.test(u)
  );
  const hasSocial = allUrlsCombined.some((u) =>
    /(facebook|instagram|tiktok|pinterest|youtube)/i.test(u)
  );

  if (localBusiness) {
    const hasGoogleProfile = Boolean(localProfile);
    const strongLocalPresence =
      hasGoogleProfile || ((hasLocalGoogle || hasLocalReviews) && hasSocial);
    const partialLocalPresence =
      hasGoogleProfile || hasLocalGoogle || hasLocalReviews || hasSocial;
    checks.push({
      id: 'D5-2',
      dimension: 'D5',
      criterion: 'Google Business Profile / nền tảng đánh giá & mạng xã hội',
      description:
        'Với dịch vụ địa phương, tín hiệu quan trọng là Google Business Profile, Yelp/Booksy/Fresha/Tripadvisor và Facebook/Instagram/TikTok — không phải LinkedIn/Wikipedia.',
      result: strongLocalPresence ? 'pass' : partialLocalPresence ? 'partial' : 'fail',
      score: strongLocalPresence ? 4 : partialLocalPresence ? 2 : 0,
      max_score: 4,
      evidence_url: localProfile?.url ?? (homepage.statusCode < 400 ? homepage.url : undefined),
      evidence_excerpt: localProfile
        ? `Google Maps: ${localProfile.rating ?? '—'}/5 · ${
            localProfile.address ?? '—'
          } · Facebook/Instagram/TikTok: ${hasSocial ? 'Có' : 'Không'}.`
        : `Google Business/Maps: ${hasLocalGoogle ? 'Có' : 'Không'} · Yelp/Booksy/Fresha/Tripadvisor: ${
            hasLocalReviews ? 'Có' : 'Không'
          } · Facebook/Instagram/TikTok: ${hasSocial ? 'Có' : 'Không'}.`,
    });
  } else {
    const entitySignals = scoreB2bEntitySignals({
      hasLinkedIn,
      hasWiki,
      hasReviewProfiles: reviewProfiles.length > 0,
    });
    const reviewSummary =
      reviewProfiles.length > 0
        ? reviewProfiles
            .map((profile) => {
              const rating = profile.rating
                ? ` ${profile.rating.toFixed(1)}/5`
                : '';
              const votes =
                typeof profile.reviews_count === 'number'
                  ? ` (${profile.reviews_count} review)`
                  : '';
              return `${REVIEW_PLATFORM_LABELS[profile.platform] ?? profile.platform}${rating}${votes}`;
            })
            .join(', ')
        : hasReviews
          ? 'Có liên kết từ website'
          : 'Không';
    checks.push({
      id: 'D5-2',
      dimension: 'D5',
      criterion: 'LinkedIn / Wikipedia / Nền tảng đánh giá B2B',
      description: `Tín hiệu thực thể từ bên thứ ba phù hợp với ${getBusinessTypeGuidance(businessType).label} (${getBusinessTypeGuidance(businessType).thirdPartyPlatforms}).`,
      result: entitySignals.result,
      score: entitySignals.score,
      max_score: 4,
      evidence_url:
        reviewProfiles[0]?.url ??
        (homepage.statusCode < 400 ? homepage.url : undefined),
      evidence_excerpt: `LinkedIn: ${hasLinkedIn ? 'Có' : 'Không'} · Wikipedia/Wikidata: ${hasWiki ? 'Có' : 'Không'} · Review platforms: ${reviewSummary}.`,
    });
  }

  checks.push({
    id: 'D5-3',
    dimension: 'D5',
    criterion: 'Mô tả thương hiệu nhất quán (Title & Meta Description)',
    description: 'Trang chủ có meta description rõ ràng định vị thương hiệu.',
    result: homepage.title.length >= 10 && homepage.metaDescription.length >= 40 ? 'pass' : 'partial',
    score: homepage.title.length >= 10 && homepage.metaDescription.length >= 40 ? 2 : 1,
    max_score: 2,
    evidence_url: homepage.statusCode < 400 ? homepage.url : undefined,
    evidence_excerpt: homepage.metaDescription || homepage.title || 'Thiếu meta description.',
  });

  // D6: Content Freshness (5 pts)
  const allDates = evalPages.flatMap((p) => p.dateModifiedList);
  const currentYear = new Date().getFullYear();
  const maxYear = Math.max(0, ...evalPages.flatMap((p) => p.visibleYears));

  checks.push({
    id: 'D6-1',
    dimension: 'D6',
    criterion: 'Khai báo dateModified / ngày cập nhật',
    description: 'Giúp AI ưu tiên trích dẫn nguồn thông tin mới.',
    result: allDates.length >= 1 ? 'pass' : 'fail',
    score: allDates.length >= 1 ? 3 : 0,
    max_score: 3,
    evidence_url: homepage.statusCode < 400 ? homepage.url : undefined,
    evidence_excerpt:
      allDates.length > 0
        ? `Phát hiện dateModified/article:modified_time: ${allDates[0]}`
        : 'Không tìm thấy dateModified trong schema hoặc meta.',
  });

  checks.push({
    id: 'D6-2',
    dimension: 'D6',
    criterion: 'Năm cập nhật gần nhất trong nội dung',
    description: 'Nội dung phản ánh năm hiện tại hoặc năm liền trước.',
    result: maxYear >= currentYear - 1 ? 'pass' : maxYear >= currentYear - 2 ? 'partial' : 'fail',
    score: maxYear >= currentYear - 1 ? 2 : maxYear >= currentYear - 2 ? 1 : 0,
    max_score: 2,
    evidence_url: homepage.statusCode < 400 ? homepage.url : undefined,
    evidence_excerpt: maxYear > 0 ? `Năm gần nhất xuất hiện: ${maxYear}` : 'Không thấy mốc năm gần đây trong văn bản.',
  });

  // Aggregate Dimensions
  const dimNames: Record<TechDimensionCode, string> = {
    D1: 'Technical AI Readiness',
    D2: 'Content Architecture for RAG',
    D3: 'CITABLE Score',
    D4: 'Data Density & Information Gain',
    D5: 'Entity & Brand Signals',
    D6: 'Content Freshness',
  };

  const dimensions: TechDimensionSummary[] = (['D1', 'D2', 'D3', 'D4', 'D5', 'D6'] as TechDimensionCode[]).map(
    (code) => {
      const items = checks.filter((c) => c.dimension === code);
      const score = Math.round(items.reduce((s, c) => s + c.score, 0) * 10) / 10;
      const max_score = items.reduce((s, c) => s + c.max_score, 0);
      return {
        code,
        name: dimNames[code],
        score,
        max_score,
        percentage: max_score > 0 ? Math.round((score / max_score) * 1000) / 10 : 0,
      };
    }
  );

  const totalScore = Math.round(dimensions.reduce((s, d) => s + d.score, 0) * 10) / 10;

  const pages: CrawledPageSummary[] = crawledPages.map((p) => ({
    url: p.url,
    status_code: p.statusCode,
    title: p.title || p.url,
    word_count: p.wordCount,
    headings_count: p.headings.length,
    has_json_ld: p.schemaTypes.length > 0,
    schema_types: p.schemaTypes,
    postal_address: p.postalAddress,
    pdf_links_count: p.pdfLinks.length,
    has_faq_pattern: p.hasFaqPattern,
    has_table: p.hasTableWithHeader,
    has_date_modified: p.dateModifiedList.length > 0,
    is_js_shell: p.isJsShell,
  }));

  const siteContextSummary = evalPages
    .slice(0, 5)
    .map(
      (p) =>
        `URL: ${p.url}\nTitle: ${p.title}\nMeta: ${p.metaDescription}\nHeadings: ${p.headings
          .slice(0, 6)
          .map((h) => h.text)
          .join(' | ')}\nExcerpt: ${p.bodyTextSnippet.slice(0, 450)}`
    )
    .join('\n---\n');

  return {
    total_score: totalScore,
    readiness_tier: getTechnicalReadinessTier(totalScore),
    business_type: businessType,
    local_business: localProfile ?? undefined,
    review_profiles: reviewProfiles.length > 0 ? reviewProfiles : undefined,
    review_profiles_cost_usd: reviewProfileResult.cost_usd || undefined,
    pages_crawled: crawledPages.length,
    robots_txt_found: robotsTxtFound,
    robots_blocks_ai: robotsBlocksAi,
    sitemap_found: sitemapFound,
    sitemap_urls_count: candidateUrls.length,
    dimensions,
    checks,
    pages,
    page_language: homepage.language,
    site_context_summary: siteContextSummary,
    crawled_at: new Date().toISOString(),
  };
}
