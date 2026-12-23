import type { AuditListItem } from './brands';
import { normalizeMarket } from './googleAiMode';
import { profileFields } from './person';

// A shared domain may host many people. Keep the profile path and query in the key.
export function profileUrlKey(value: string) {
  const input = value.trim();
  if (!input) return '';
  try {
    const url = new URL(/^https?:\/\//i.test(input) ? input : 'https://' + input);
    return url.host.replace(/^www\./, '') + url.pathname.replace(/\/+$/, '') + url.search;
  } catch {
    return input;
  }
}

export function savedProfiles(audits: AuditListItem[]) {
  const seen = new Set<string>();
  return audits
    .filter(
      (a) =>
        a.config.entity_type === 'person' &&
        a.config.person_profile &&
        !a.is_sample &&
        a.status !== 'created' &&
        a.status !== 'crawling',
    )
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .flatMap((a) => {
      const fields = profileFields(a.config);
      fields.market = normalizeMarket(fields.market || '');
      if (!Object.values(fields).some(Boolean)) return [];
      const url = a.config.website_url;
      const key = profileUrlKey(url);
      const signature = JSON.stringify([key, fields]);
      if (seen.has(signature)) return [];
      seen.add(signature);
      const label = [fields.name, fields.role, key, new Date(a.created_at).toLocaleString('vi-VN')]
        .filter(Boolean)
        .join(' · ');
      return [{ id: a.id, key, url, fields, label }];
    });
}

export type SavedProfile = ReturnType<typeof savedProfiles>[number];
