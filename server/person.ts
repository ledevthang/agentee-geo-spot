import * as cheerio from 'cheerio';
import { contains, normalize, topics } from '../src/lib/person.ts';
import type { AuditRun, AuditRunConfig, PersonProfile } from '../src/types/audit.ts';
import { safeFetchPublicUrl, validatePublicUrl } from './urlSecurity.ts';

export async function parseProfile(body: Partial<AuditRunConfig>): Promise<PersonProfile> {
  const p = body.person_profile;
  const text = (s?: string) => (typeof s === 'string' ? s.trim() : '');
  if (
    ![body.brand_name, body.market, p?.role, body.industry].every((s) => normalize(text(s))) ||
    !topics({ industry: text(body.industry) } as AuditRunConfig).length
  ) {
    throw new Error('Cần họ tên, chức danh, chuyên môn và thị trường.');
  }
  const urls = p?.profiles ?? [];
  if (!Array.isArray(urls) || urls.length > 5) throw new Error('Nhập tối đa 5 URL hồ sơ công khai.');
  const profiles = await Promise.all(urls.map(async (url) => (await validatePublicUrl(text(url))).href));
  return {
    role: text(p?.role),
    organization: text(p?.organization),
    audience: text(p?.audience),
    positioning: text(p?.positioning),
    profiles,
    provenance: 'self_reported',
    verified: false,
  };
}

type Site = NonNullable<AuditRun['person_sites']>[number];
export function inspectPersonHtml(c: AuditRunConfig, url: string, html: string): Site {
  const $ = cheerio.load(html);
  const links = new Set<string>();
  const named = (s: string) => [c.brand_name, ...c.brand_aliases].some((n) => contains(s, n));
  let schema = false;
  function visit(value: unknown, depth = 0) {
    if (!value || typeof value !== 'object' || depth > 12) return;
    const obj = value as Record<string, unknown>;
    if ([obj['@type']].flat().includes('Person') && typeof obj.name === 'string' && named(obj.name)) {
      schema = true;
      for (const link of [obj.sameAs].flat())
        if (typeof link === 'string' && /^https?:\/\//i.test(link)) links.add(link);
    }
    for (const child of Object.values(obj)) visit(child, depth + 1);
  }
  $('script[type="application/ld+json"]').each((_, el) => {
    try {
      visit(JSON.parse($(el).text()));
    } catch {
      /* Ignore invalid JSON-LD. */
    }
  });
  $('script,style,noscript').remove();
  const text = $('body').text();
  return {
    url,
    readable: true,
    name: named(text),
    person_schema: schema,
    same_as: [...links].slice(0, 10),
    role: contains(text, c.person_profile?.role),
    organization: contains(text, c.person_profile?.organization),
  };
}

export async function inspectPersonSite(c: AuditRunConfig, url: string): Promise<Site> {
  try {
    const { response } = await safeFetchPublicUrl(url, { timeoutMs: 5000 });
    const reader = response.body?.getReader();
    if (!reader) throw new Error();
    const decoder = new TextDecoder();
    let html = '';
    const timer = setTimeout(() => void reader.cancel().catch(() => {}), 5000);
    try {
      if (!response.ok || !response.headers.get('content-type')?.includes('text/html'))
        throw new Error();
      while (html.length < 1_000_000) {
        const chunk = await reader.read();
        if (chunk.done) break;
        html += decoder.decode(chunk.value, { stream: true });
      }
    } finally {
      clearTimeout(timer);
      await reader.cancel().catch(() => {});
    }
    if (!html.trim()) throw new Error();
    return inspectPersonHtml(c, url, html);
  } catch {
    return {
      url,
      readable: false,
      name: false,
      person_schema: false,
      same_as: [],
      role: false,
      organization: false,
    };
  }
}
