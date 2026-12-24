import type { AuditRun } from '../types/audit';
import { apiUrl } from './api';
import {
  protectReportText,
  reportFragments,
  translationBatches,
  type ReportLanguage,
} from './reportLanguage';

export async function localizeReport(
  root: HTMLElement,
  audit: AuditRun,
  language: ReportLanguage,
  progress: (fraction: number) => void,
) {
  root.lang = language;
  if (language === 'vi') return;
  const { config } = audit;
  const protect = protectReportText([
    config.brand_name,
    ...config.brand_aliases,
    ...(config.competitors ?? []),
    ...(config.owned_products ?? []),
    'Agentee GEOSpot',
    'ChatGPT',
    'Gemini',
    'Claude',
    'DeepSeek',
    'Google AI Mode',
    ...audit.responses.flatMap((r) => r.analysis?.providers_listed?.map((p) => p.name) ?? []),
  ]);
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const changes = [];
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    const source = node.data.trim();
    if (!source || node.parentElement?.closest('[translate="no"],script,style')) continue;
    const { masked, restore } = protect(source);
    if (!/\p{L}/u.test(masked)) continue;
    changes.push({ node, source, parts: reportFragments(masked), restore });
  }
  const batches = translationBatches(
    changes.flatMap((c) => c.parts.map((part) => part.trim()).filter((part) => /\p{L}/u.test(part))),
  );
  const translations = new Map<string, string>();
  for (const [index, lines] of batches.entries()) {
    const response = await fetch(
      apiUrl('/api/audits/' + encodeURIComponent(audit.id) + '/report-translation'),
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ language, lines }),
      },
    );
    const { items, error } = await response.json();
    if (!response.ok || !Array.isArray(items) || items.length !== lines.length)
      throw new Error(error || 'Không thể dịch đầy đủ báo cáo.');
    lines.forEach((line, i) => translations.set(line, items[i]));
    progress((index + 1) / batches.length);
  }
  for (const { node, source, parts, restore } of changes) {
    const translated = parts
      .map((part) => {
        const value = translations.get(part.trim());
        return value ? part.replace(part.trim(), () => value) : part;
      })
      .join('');
    node.data = node.data.replace(source, () => restore(translated));
  }
}
