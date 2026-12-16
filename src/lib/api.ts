/**
 * Build-time base path, e.g. "/" for local dev and "/geospot/" when served
 * behind a shared reverse proxy at https://host/geospot/.
 */
const BASE_PATH = import.meta.env.BASE_URL.replace(/\/+$/, '');
const APP_SEGMENT = 'app';

function stripBasePath(pathname: string, basePath = BASE_PATH): string {
  let path = pathname;
  if (basePath) {
    if (path === basePath) path = '/';
    else if (path.startsWith(`${basePath}/`)) path = path.slice(basePath.length);
  }
  return path;
}

function stripAppPrefix(pathname: string, basePath = BASE_PATH): string {
  const path = stripBasePath(pathname, basePath);
  const appBase = `/${APP_SEGMENT}`;
  if (path === appBase) return '/';
  if (path.startsWith(`${appBase}/`)) return path.slice(appBase.length);
  return path;
}

export function appPath(path = ''): string {
  const base = `${BASE_PATH}/${APP_SEGMENT}`.replace(/\/+/g, '/');
  if (!path) return base;
  return `${base}/${path.replace(/^\/+/, '')}`;
}

export function apiUrl(path: string): string {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return `${BASE_PATH}${normalized}`;
}

export function parseAuditIdFromPath(pathname: string, basePath = BASE_PATH): string | null {
  const path = stripAppPrefix(pathname, basePath);
  const clean = path.replace(/^\/+|\/+$/g, '');
  const match = clean.match(/^audit-[A-Za-z0-9-]+$/);
  return match ? match[0] : null;
}

export function getAuditIdFromPath(): string | null {
  if (typeof window === 'undefined') return null;
  return parseAuditIdFromPath(window.location.pathname);
}

export function setAuditPath(id: string | null): void {
  if (typeof window === 'undefined') return;
  const next = id ? appPath(id) : appPath();
  window.history.replaceState(null, '', next);
}

export function parseBrandKeyFromPath(pathname: string, basePath = BASE_PATH): string | null {
  const path = stripAppPrefix(pathname, basePath);
  const clean = path.replace(/^\/+|\/+$/g, '');
  const match = clean.match(/^brand-((?:[A-Za-z0-9._-]|%2F)+)$/i);
  if (!match) return null;
  const key = decodeURIComponent(match[1]);
  return /^[A-Za-z0-9._-]+(?:\/geo-preview\/[a-z0-9-]+)?$/.test(key) ? key : null;
}

export function getBrandKeyFromPath(): string | null {
  if (typeof window === 'undefined') return null;
  return parseBrandKeyFromPath(window.location.pathname);
}

export function setBrandPath(key: string | null): void {
  if (typeof window === 'undefined') return;
  const next = key ? appPath(`brand-${encodeURIComponent(key)}`) : appPath();
  window.history.replaceState(null, '', next);
}

