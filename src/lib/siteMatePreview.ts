const PREVIEW_PATH = /^\/p\/geo-preview\/([a-z0-9-]+)\/[a-f0-9]{64}\//;

export function siteMatePreview(url: string) {
  try {
    const parsed = new URL(url);
    const match = PREVIEW_PATH.exec(parsed.pathname);
    if (match) {
      return { siteId: match[1], root: parsed.origin + match[0] };
    }
  } catch {
    // Inputs used for brand matching can also be bare domain names.
  }
  return undefined;
}
