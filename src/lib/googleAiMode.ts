import type { AuditRun } from '../types/audit';

// Correct country aliases only when they occupy the whole market field or its country segment.
export function normalizeMarket(market: string) {
  return market.trim().replace(/^(?:vi[eệ]t\s+name?|vn)(?=$|\s*[–—]|\s+-\s+)/iu, 'Việt Nam');
}

export function googleModeFailure(audit: Pick<AuditRun, 'status' | 'responses' | 'config'>) {
  if (audit.status !== 'partial' || !audit.responses.length) return;
  const invalid = audit.responses.filter(
    r => r.platform === 'google_ai_mode' && r.status === 'error' && r.error_message?.includes('40501')
  );
  if (!invalid.length) return;
  const market = audit.config.market;
  const corrected = normalizeMarket(market);
  const reason = corrected !== market && corrected.startsWith('Việt Nam')
    ? `Khi chạy tiếp, hệ thống sẽ dùng Việt Nam thay cho “${market}”.`
    : 'Kiểm tra thị trường và nội dung câu hỏi.';
  return `Google AI Mode có ${invalid.length} lượt bị DataForSEO từ chối do tham số không hợp lệ (40501). ${reason}`;
}
