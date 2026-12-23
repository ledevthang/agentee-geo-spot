import type { AuditScores } from '../types/audit';
import { buildGeoVerdict, getGeoHealth } from './scoring';

export const geoFormula = 'Điểm GEO tổng = 40% điểm kỹ thuật + 60% điểm hiển thị trên AI';

export function geoSummary(scores?: AuditScores | null) {
  const personal = scores?.personal;
  const total = personal ? personal.total : (scores?.geo_total ?? null);
  const discovery = scores?.unbranded_count ? (scores.discovery_score ?? scores.unbranded_score) : null;
  const verdict = personal
    ? total === null
      ? 'Chưa đủ dữ liệu để tính điểm Nhân hiệu.'
      : personal.metrics
          .filter((m) => m.value != null)
          .sort((a, b) => b.value! - a.value!)
          .map((m) => m.label + ' ' + m.value + '%')
          .slice(0, 2)
          .join(' · ')
    : scores && total !== null && scores.valid_responses_count
      ? buildGeoVerdict({
          geoTotal: total,
          brandedScore: scores.branded_score,
          unbrandedScore: scores.unbranded_score,
          mentionedRate: scores.mentioned_rate,
          recommendedRate: scores.recommended_rate,
          replacedRate: scores.replaced_rate,
        })
      : 'Chưa đủ dữ liệu để đánh giá mức hiển thị trên AI.';
  return {
    totalText: total?.toFixed(1) ?? '—',
    health: total === null ? null : getGeoHealth(total),
    discoveryText: discovery?.toFixed(1) ?? '—',
    isZeroDiscovery: discovery === 0,
    verdict,
  };
}
