import {dimensions,personV2Dimensions} from '../lib/person';
import { ArrowRight, ArrowUpRight, Link2, Minus, Plus, TrendingDown, TrendingUp } from 'lucide-react';
import { auditLevelLabel, brandProgressHistory, type AuditListItem, type BrandGroup } from '../lib/brands';
import { PLATFORM_LABELS } from '../lib/scoring';
import { marketLabel } from '../lib/copy';
import { useToast } from './Toast';
import type { AIPlatform, AuditStatus } from '../types/audit';

interface ProgressTabProps {
  brand: BrandGroup;
  busy?:boolean;
  repeat?:(id:string)=>void;
  selectedId: string | null;
  onSelectAudit: (id: string) => void;
  onCreateAudit: (websiteUrl: string) => void;
}

const STATUS_TEXT: Record<AuditStatus, string> = {
  created: 'Khởi tạo',
  crawling: 'Đang crawl',
  questions_ready: 'Sinh câu hỏi',
  awaiting_profile: 'Chờ xác nhận hồ sơ',
  awaiting_approval: 'Chờ duyệt',
  collecting: 'Đang hỏi AI',
  analyzing: 'Đang phân tích',
  scoring: 'Đang chấm điểm',
  reporting: 'Đang tổng hợp',
  done: 'Hoàn thành',
  partial: 'Một phần',
  failed: 'Thất bại',
};

function statusTone(status: AuditStatus): string {
  if (status === 'done') return 'bg-success/10 text-success';
  if (status === 'failed') return 'bg-coral-light text-[#600000]';
  if (status === 'partial') return 'bg-yellow-light text-[#746019]';
  if (status === 'awaiting_approval') return 'bg-surface text-slate-ink';
  return 'bg-teal-light text-brand-dark';
}

function formatDate(value: string | undefined): string {
  if (!value) return '—';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '—';
  return date.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

function formatDateTime(value: string | undefined): string {
  if (!value) return '—';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '—';
  const dateText = date.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });
  const timeText = date.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
  return `${dateText} · ${timeText}`;
}

function levelLabel(audit: AuditListItem): string {
  return auditLevelLabel(audit.config);
}

function platformLabel(audit: AuditListItem): string {
  const platforms = audit.config.platforms ?? [];
  return platforms.map((platform) => PLATFORM_LABELS[platform as AIPlatform] ?? platform).join(', ') || '—';
}

function deltaOf(current: number | null | undefined, previous: number | null | undefined): number | null {
  if (typeof current !== 'number' || typeof previous !== 'number') return null;
  return Number((current - previous).toFixed(1));
}

function DeltaPill({ delta }: { delta: number | null }) {
  if (delta === null) {
    return (
      <span className="ui-pill bg-surface text-muted-ink">
        <Minus className="h-3 w-3" />
        Chưa so sánh
      </span>
    );
  }
  const positive = delta > 0;
  const neutral = delta === 0;
  return (
    <span
      className={`ui-pill ${
        neutral ? 'bg-surface text-slate-ink' : positive ? 'bg-success/10 text-success' : 'bg-coral-light text-[#600000]'
      }`}
    >
      {neutral ? <Minus className="h-3 w-3" /> : positive ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
      {positive ? '+' : ''}
      {delta.toFixed(1)}
    </span>
  );
}

function MetricCard({
  label,
  value,
  delta,
  suffix = '/100',
}: {
  label: string;
  value: number | null;
  delta: number | null;
  suffix?: string;
}) {
  return (
    <div className="rounded-card border border-hairline-soft bg-canvas p-4">
      <div className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-ink">{label}</div>
      <div className="mt-2 flex items-end justify-between gap-2">
        <div className="font-mono text-[26px] font-semibold leading-none tabular-nums text-ink">
          {value !== null ? value.toFixed(1) : '—'}
          {value !== null && <span className="ml-1 text-[11px] font-normal text-muted-ink">{suffix}</span>}
        </div>
        <DeltaPill delta={delta} />
      </div>
    </div>
  );
}

function ScoreChart({ brand }: { brand: BrandGroup }) {
  const history = brandProgressHistory(brand);

  if (history.length === 0) {
    return (
      <div className="flex h-48 items-center justify-center rounded-card bg-surface text-sm text-muted-ink">
        Chưa có điểm GEO để vẽ tiến trình.
      </div>
    );
  }

  const width = 640;
  const height = 190;
  const pad = { left: 30, right: 16, top: 16, bottom: 30 };
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;
  const x = (index: number) => pad.left + (history.length === 1 ? innerW / 2 : (index / (history.length - 1)) * innerW);
  const y = (score: number) => pad.top + (1 - Math.min(100, Math.max(0, score)) / 100) * innerH;
  const points = history.map((audit, index) => `${x(index)},${y(audit.geo_total ?? 0)}`).join(' ');

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="h-48 w-full" role="img" aria-label="Tiến trình điểm GEO theo thời gian">
      {[0, 25, 50, 75, 100].map((tick) => (
        <g key={tick}>
          <line
            x1={pad.left}
            x2={width - pad.right}
            y1={y(tick)}
            y2={y(tick)}
            stroke="#edf2ef"
            strokeWidth="1"
          />
          <text x={pad.left - 6} y={y(tick) + 3} textAnchor="end" fontSize="10" fill="#687a74">
            {tick}
          </text>
        </g>
      ))}

      {history.length > 1 && (
        <polyline
          points={points}
          fill="none"
          stroke="#0e4f45"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}

      {history.map((audit, index) => (
        <g key={audit.id}>
          <circle
            cx={x(index)}
            cy={y(audit.geo_total ?? 0)}
            r="4.5"
            fill="#0e4f45"
            stroke="#ffffff"
            strokeWidth="2"
          />
          <title>
            {formatDate(audit.last_measured_at ?? audit.created_at)} · {audit.geo_total?.toFixed(1)}/100 · {platformLabel(audit)}
          </title>
        </g>
      ))}

      {history.length === 1 ? (
        <text x={x(0)} y={height - 10} textAnchor="middle" fontSize="10" fill="#687a74">
          {formatDate(history[0].last_measured_at ?? history[0].created_at)}
        </text>
      ) : (
        <>
          <text x={pad.left} y={height - 10} fontSize="10" fill="#687a74">
            {formatDate(history[0].last_measured_at ?? history[0].created_at)}
          </text>
          <text x={width - pad.right} y={height - 10} textAnchor="end" fontSize="10" fill="#687a74">
            {formatDate(history[history.length - 1].last_measured_at ?? history[history.length - 1].created_at)}
          </text>
        </>
      )}
    </svg>
  );
}

export function ProgressTab({ brand, selectedId, onSelectAudit, onCreateAudit,busy,repeat }: ProgressTabProps) {
  const person=!!brand.latest.person_key&&brand.latest.config.person_version!==3;
  const selected=brand.audits.find(a=>a.id===selectedId)??brand.latest;
  const { showToast } = useToast();
  const latest = brand.latestCompleted ?? brand.latest;
  const latestIndex = brand.audits.findIndex((audit) => audit.id === latest.id);
  const latestMeasuredAt = latest.last_measured_at ?? latest.updated_at ?? latest.created_at;
  const configSignatures = new Set(
    brand.audits.map(
      (audit) =>
        person ? audit.comparison_key : `${(audit.config.platforms ?? []).join(',')}|${audit.config.question_count ?? ''}|${audit.config.repeat_count ?? ''}`
    )
  );
  const hasMixedConfig = configSignatures.size > 1;

  const copyBrandLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      showToast('Đã copy link tiến trình brand.');
    } catch {
      showToast('Không copy được link. Hãy copy trực tiếp từ thanh địa chỉ.', 'error');
    }
  };

  return (
    <div className="space-y-5">
      <section className="ui-feature-card">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <span className="ui-label">Tiến trình khách hàng</span>
            <h1 className="mt-1 font-display text-2xl font-semibold tracking-tight text-ink">{brand.name}</h1>
            <p className="mt-1 text-xs text-slate-ink">
              {brand.websiteUrl.replace(/^https?:\/\//, '')} · {marketLabel(brand.market)} · {brand.auditCount} lần đánh giá
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <DeltaPill delta={brand.delta} />
              <span className="ui-pill bg-surface text-slate-ink">
                Lần đo gần nhất {formatDateTime(latestMeasuredAt)}
              </span>
              <span className="ui-pill bg-surface text-slate-ink">{platformLabel(latest)}</span>
              {latestIndex === 0 && <span className="ui-pill bg-yellow-light text-[#746019]">Mới nhất</span>}
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {person&&selected.personal&&repeat&&<button className="ui-btn-secondary" disabled={busy} onClick={()=>repeat(selected.id)}>Đo lại cùng bộ câu hỏi</button>}
            <button type="button" onClick={() => onCreateAudit(brand.websiteUrl)} className="ui-btn-primary">
              <Plus className="h-4 w-4" />
              Tạo lần đánh giá mới
            </button>
            <button
              type="button"
              onClick={() => onSelectAudit(brand.latest.id)}
              className="ui-btn-secondary"
            >
              Mở lần đánh giá mới nhất
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
            <button type="button" onClick={() => void copyBrandLink()} className="ui-btn-secondary">
              <Link2 className="h-3.5 w-3.5" />
              Sao chép liên kết
            </button>
          </div>
        </div>

        <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="rounded-feature bg-brand p-6 text-white lg:col-span-5">
            <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-white/55">Điểm GEO hiện tại</div>
            <div className="mt-2 flex items-end gap-2">
              <span className="font-mono text-[56px] font-semibold leading-none tracking-[-0.05em]">
                {brand.latestScore !== null ? brand.latestScore.toFixed(1) : '—'}
              </span>
              <span className="mb-2 text-xs text-white/50">/ 100</span>
            </div>
            <p className="mt-3 text-sm leading-relaxed text-white/80">
              {brand.delta === null
                ? person?'Chưa có hai lần đo đủ dữ liệu và cùng cấu hình để so sánh.':'Đây là mốc đầu tiên. Chạy thêm một lần đánh giá sau khi triển khai kế hoạch hành động để đo tiến bộ.'
                : brand.delta > 0
                ? `Tăng ${brand.delta.toFixed(1)} điểm so với lần đánh giá trước.`
                : brand.delta < 0
                ? `Giảm ${Math.abs(brand.delta).toFixed(1)} điểm so với lần đánh giá trước.`
                : 'Điểm giữ nguyên so với lần đánh giá trước.'}
            </p>
            <div className="mt-5 flex items-center gap-2 text-[11px] text-white/55">
              <ArrowUpRight className="h-3.5 w-3.5" />
              {brand.completedCount}/{brand.auditCount} lần đánh giá đã có điểm
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:col-span-7">
            {person?(latest.config.person_version?personV2Dimensions:dimensions).map(([label],i)=>{
              const value=latest.personal?.metrics[i]?.value??null;
              return <MetricCard key={label} label={label} value={value} delta={deltaOf(value,brand.previousCompleted?.personal?.metrics[i]?.value)}/>;
            }):<>
            <MetricCard
              label="Điểm kỹ thuật AI"
              value={brand.latestCompleted?.technical_score ?? null}
              delta={deltaOf(brand.latestCompleted?.technical_score, brand.previousCompleted?.technical_score)}
            />
            <MetricCard
              label="Mức độ hiển thị trên AI"
              value={brand.latestCompleted?.visibility_score ?? null}
              delta={deltaOf(brand.latestCompleted?.visibility_score, brand.previousCompleted?.visibility_score)}
            />
            <MetricCard
              label="Người dùng đã biết đến thương hiệu"
              value={brand.latestCompleted?.branded_score ?? null}
              delta={deltaOf(brand.latestCompleted?.branded_score, brand.previousCompleted?.branded_score)}
            />
            <MetricCard
              label="Người dùng chưa biết đến thương hiệu"
              value={brand.latestCompleted?.unbranded_score ?? null}
              delta={deltaOf(brand.latestCompleted?.unbranded_score, brand.previousCompleted?.unbranded_score)}
            /></>}
          </div>
        </div>
      </section>

      {hasMixedConfig && (
        <div className="rounded-card border border-amber-200 bg-amber-50 px-4 py-3 text-[11px] leading-relaxed text-amber-900">
          <strong>Lưu ý so sánh:</strong> các lần đánh giá dùng nền tảng hoặc cấu hình câu hỏi khác nhau.
          {person?'Biểu đồ và mức thay đổi chỉ dùng những phiên có cùng điều kiện đo.':'Nên so sánh trên cùng bộ câu hỏi và nền tảng.'}
        </div>
      )}

      <section className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="ui-feature-card lg:col-span-7">
          <div className="flex items-end justify-between gap-3">
            <div>
              <span className="ui-label">Tiến trình</span>
              <h2 className="mt-1 font-display text-lg font-semibold tracking-tight text-ink">
                Điểm GEO qua các lần đánh giá
              </h2>
            </div>
            <span className="ui-pill bg-surface text-slate-ink">{brandProgressHistory(brand).length} mốc</span>
          </div>
          <div className="mt-3">
            <ScoreChart brand={brand} />
          </div>
        </div>

        <div className="ui-feature-card lg:col-span-5">
          <span className="ui-label">Lịch sử</span>
          <h2 className="mt-1 font-display text-lg font-semibold tracking-tight text-ink">
            Các lần đánh giá
          </h2>
          <div className="mt-4 divide-y divide-hairline-soft">
            {brand.audits.map((audit, index) => {
              const older = person?brand.audits.slice(index+1).find(a=>a.geo_total!=null&&a.comparison_key===audit.comparison_key):brand.audits[index + 1];
              const delta = deltaOf(audit.geo_total, older?.geo_total);
              const selected = audit.id === selectedId;
              return (
                <button
                  key={audit.id}
                  type="button"
                  onClick={() => onSelectAudit(audit.id)}
                  className={`flex w-full items-center justify-between gap-3 py-3 text-left ${
                    selected ? 'rounded-card bg-teal-light/30 px-2' : ''
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-[12px] font-semibold text-ink">{formatDateTime(audit.last_measured_at ?? audit.created_at)}</div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                      <span className={`ui-pill ${statusTone(audit.status)}`}>
                        {audit.status === 'awaiting_profile' && audit.config.entity_type !== 'person' ? 'Chờ tạo câu hỏi' : STATUS_TEXT[audit.status] ?? audit.status}
                      </span>
                      <span className="text-[10px] text-muted-ink">
                        {levelLabel(audit)} · {platformLabel(audit)}
                      </span>
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <div className="font-mono text-sm font-semibold tabular-nums text-ink">
                      {audit.geo_total !== null ? audit.geo_total.toFixed(1) : '—'}
                    </div>
                    <div className="mt-0.5 text-[10px] text-muted-ink">
                      {delta === null ? '—' : `${delta > 0 ? '+' : ''}${delta.toFixed(1)}`}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {brandProgressHistory(brand).length < 2 && (
            <p className="mt-4 rounded-card bg-yellow-light/45 p-3 text-[11px] leading-relaxed text-slate-ink">
              Cần ít nhất 2 lần đánh giá có điểm để so sánh tiến trình. Chạy lại sau khi triển khai kế hoạch hành động.
            </p>
          )}
        </div>
      </section>
    </div>
  );
}
