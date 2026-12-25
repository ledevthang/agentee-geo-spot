import { BusinessSummary } from './BusinessReview';
import {usesPersonalReport} from '../lib/person';
import {PersonDetails} from './PersonReport';
import {dimensions,personV2Dimensions} from '../lib/person';
import { geoFormula, geoSummary } from '../lib/geoSummary';
import { useState } from 'react';
import {
  ArrowRight,
  Bot,
  ChevronDown,
  ChevronUp,
  Clock3,
  Eye,
  Gauge,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import { PLATFORM_LABELS } from '../lib/scoring';
import { friendlyCopy, technicalDimensionLabel } from '../lib/copy';
import { getReportDepthForConfig } from '../lib/reportDepth';
import { CompetitorAnalysisCard } from './CompetitorAnalysisCard';
import { IabPanel } from './IabPanel';
import { LocalBusinessCard } from './LocalBusinessCard';
import { StrengthsWeaknesses } from './StrengthsWeaknesses';
import { UnbrandedDiagnosis } from './UnbrandedDiagnosis';
import type { BrandGroup } from '../lib/brands';
import type { AIPlatform, AuditRun, ScopeScore } from '../types/audit';

interface OverviewTabProps {
  audit: AuditRun;
  brand?: Pick<BrandGroup, 'delta'>;
  onNavigateTab: (tab: 'technical' | 'questions' | 'evidence' | 'action-plan' | 'report') => void;
  onRefreshData: () => void;
  busyAction: string | null;
}

const SHORT_AI_NAME: Record<string, string> = {
  chatgpt: 'ChatGPT',
  gemini: 'Gemini',
  claude: 'Claude',
  deepseek: 'DeepSeek',
  google_ai_mode: 'Google AI Mode',
};

function MetricBar({
  value,
  max = 100,
  barClass = 'bg-ink',
  trackClass = 'bg-hairline-soft',
}: {
  value: number;
  max?: number;
  barClass?: string;
  trackClass?: string;
}) {
  const pct = Math.min(100, Math.max(0, (value / max) * 100));
  return (
    <div className={`h-1.5 w-full overflow-hidden rounded-pill ${trackClass}`}>
      <div className={`h-full rounded-pill ${barClass}`} style={{ width: `${pct}%` }} />
    </div>
  );
}

function KpiTile({
  label,
  value,
  suffix,
  note,
  tone,
  icon,
  action,
}: {
  label: string;
  value: string;
  suffix?: string;
  note: string;
  tone: 'teal' | 'yellow' | 'rose' | 'coral';
  icon: React.ReactNode;
  action?: React.ReactNode;
}) {
  const toneClass = {
    teal: 'bg-teal-light',
    yellow: 'bg-yellow-light',
    rose: 'bg-rose-light',
    coral: 'bg-coral-light',
  }[tone];

  return (
    <div className={`rounded-feature p-5 ${toneClass}`}>
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-ink">{label}</span>
        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-canvas/70 text-ink">
          {icon}
        </span>
      </div>
      <div className="mt-4 flex items-baseline gap-1.5">
        <span className="font-mono text-[30px] font-semibold leading-none tracking-[-0.04em] text-ink">
          {value}
        </span>
        {suffix && <span className="font-mono text-xs text-slate-ink">{suffix}</span>}
      </div>
      <p className="mt-2 text-[11px] leading-relaxed text-slate-ink">{note}</p>
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}

function PlatformCard({ platform }: { platform: ScopeScore }) {
  const short = SHORT_AI_NAME[platform.scope_key] ?? platform.label;
  const unavailable = platform.status === 'unavailable';
  const lowCoverage = platform.status === 'low_coverage';
  const noWebSearch =
    platform.sample_count > 0 && (platform.web_search_enabled_count ?? 0) === 0;
  return (
    <div className="ui-card p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-surface text-ink">
            <Bot className="h-4 w-4" />
          </span>
          <div>
            <div className="text-[13px] font-bold text-ink">{short}</div>
            <div className="text-[10px] text-muted-ink">
              {platform.sample_count}/{platform.expected_count ?? platform.sample_count} câu trả lời hợp lệ
            </div>
            {(unavailable || lowCoverage || noWebSearch) && (
              <div className="mt-0.5 text-[9px] font-semibold text-amber-700">
                {unavailable
                  ? 'Mẫu không đủ — không xếp hạng'
                  : lowCoverage
                  ? 'Mẫu thấp — chỉ tham khảo'
                  : 'Không web search — chỉ tham khảo'}
              </div>
            )}
          </div>
        </div>
        <div className="text-right">
          <div className="font-mono text-xl font-semibold tabular-nums text-ink">
            {unavailable ? 'N/A' : platform.score.toFixed(1)}
          </div>
          <div className="text-[9px] font-semibold uppercase tracking-[0.12em] text-muted-ink">
            {unavailable ? `${(platform.coverage_pct ?? 0).toFixed(0)}% mẫu` : '/100'}
          </div>
        </div>
      </div>
      <div className="mt-4">
        <MetricBar value={unavailable ? 0 : platform.score} barClass="bg-brand-blue" />
      </div>
      <div className="mt-4 grid grid-cols-3 gap-2 border-t border-hairline-soft pt-3">
        <div>
          <div className="text-[9px] uppercase tracking-[0.1em] text-muted-ink">Có nhắc</div>
          <div className="mt-0.5 font-mono text-xs font-semibold text-ink">
            {(platform.mentioned_rate ?? 0).toFixed(0)}%
          </div>
        </div>
        <div>
          <div className="text-[9px] uppercase tracking-[0.1em] text-muted-ink">Gợi ý</div>
          <div className="mt-0.5 font-mono text-xs font-semibold text-ink">
            {(platform.recommended_rate ?? 0).toFixed(0)}%
          </div>
        </div>
        <div>
          <div className="text-[9px] uppercase tracking-[0.1em] text-muted-ink">Đối thủ</div>
          <div className="mt-0.5 font-mono text-xs font-semibold text-ink">
            {(platform.replaced_rate ?? 0).toFixed(0)}%
          </div>
        </div>
      </div>
    </div>
  );
}

export function OverviewTab({ audit, brand, onNavigateTab, onRefreshData, busyAction }: OverviewTabProps) {
  const [showFullDiagnosis, setShowFullDiagnosis] = useState(false);
  const { technical, scores, synthesis, blueprint, config } = audit;
  const depth = getReportDepthForConfig(config);

  const person=usesPersonalReport(config);
  if (!technical && !scores && !person) {
    return (
      <div className="space-y-6">
        <BusinessSummary key={audit.id} audit={audit} />
        <div className="ui-feature-card">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-hairline-soft pb-4">
            <div>
              <span className="ui-pill bg-yellow-light text-[#746019]">Đang chuẩn bị dữ liệu</span>
              <h2 className="mt-3 font-display text-xl font-semibold tracking-tight text-ink">
                Khung báo cáo đánh giá GEO cho {config.brand_name}
              </h2>
              <p className="mt-1 max-w-2xl text-sm leading-relaxed text-slate-ink">
                {audit.status==='awaiting_profile'?'Mở tab Câu hỏi để xác nhận thông tin website.':'Hệ thống đang đọc website để nhận diện hồ sơ. Dưới đây là cấu trúc báo cáo bạn sẽ nhận được.'}
              </p>
            </div>
            <button type="button" onClick={() => onNavigateTab('questions')} className="ui-btn-secondary">
              {audit.status==='awaiting_profile'?(person?'Hoàn thiện hồ sơ':'Mở tab Câu hỏi'):'Xem bộ câu hỏi'} <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {blueprint ? (
            <div className="mt-5 space-y-4">
              <div className="rounded-card bg-yellow-light/60 p-4 text-sm leading-relaxed text-ink">
                {friendlyCopy(blueprint.executive_value_pitch)}
              </div>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {blueprint.proposed_sections.map((section, index) => {
                  const tones = ['bg-teal-light', 'bg-rose-light', 'bg-coral-light', 'bg-lavender', 'bg-yellow-light'];
                  return (
                    <div key={section.id} className={`rounded-card p-4 ${tones[index % tones.length]}`}>
                      <div className="text-sm font-semibold text-ink">{friendlyCopy(section.title)}</div>
                      <p className="mt-1 text-xs leading-relaxed text-slate-ink">{friendlyCopy(section.description)}</p>
                      <div className="mt-2 text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-ink/70">
                        {section.key_metrics.map(friendlyCopy).join(' · ')}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
              {[
                { title: 'Bảng điểm từng AI', desc: 'Điểm /100, tỷ lệ nhắc tới, gợi ý và bị lấn át.' },
                { title: 'Phễu Top 10 → Top 3', desc: 'Thứ hạng thương hiệu trong danh sách AI thực tế.' },
                { title: 'Đối thủ & kế hoạch hành động', desc: 'So sánh trực tiếp + kế hoạch cải thiện D1–D6.' },
              ].map((item, index) => (
                <div key={item.title} className={`rounded-card p-4 ${['bg-teal-light', 'bg-rose-light', 'bg-yellow-light'][index]}`}>
                  <div className="text-sm font-semibold text-ink">{item.title}</div>
                  <div className="mt-1 text-xs leading-relaxed text-slate-ink">{item.desc}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  const top5Rate = scores ? scores.top5_rate ?? scores.top3_rate : 0;
  const top10Rate = scores ? scores.top10_rate ?? top5Rate : 0;
  const displayCompetitors = scores
    ? [
        ...scores.competitors.filter((competitor) => competitor.is_self),
        ...scores.competitors
          .filter((competitor) => !competitor.is_self)
          .slice(0, depth.competitorLimit),
      ]
    : [];
  const { totalText, health, discoveryText, isZeroDiscovery, verdict } = geoSummary(scores);
  const brandDefenseScore = scores?.brand_defense_score ?? scores?.branded_score ?? null;
  const unbrandedCount = scores?.unbranded_count ?? 0;
  const healthTone = health?.tone === 'critical' ? 'bg-[#f04438] text-white' : 'bg-brand-yellow text-ink';

  const topActions = synthesis?.action_plan.slice(0, 3) ?? [];
  const lastResponseAt = audit.responses
    .filter((response) => response.status === 'success')
    .reduce<string | null>((latest, response) => {
      if (!latest) return response.timestamp;
      return new Date(response.timestamp).getTime() > new Date(latest).getTime() ? response.timestamp : latest;
    }, null);
  const measuredAt = lastResponseAt ?? technical?.crawled_at ?? audit.updated_at;
  const measuredLabel = measuredAt
    ? new Date(measuredAt).toLocaleString('vi-VN', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '—';
  const platformLabel = config.platforms.map((platform) => PLATFORM_LABELS[platform] ?? platform).join(', ');

  return (
    <div className="space-y-6">
      <BusinessSummary key={audit.id} audit={audit} />
      {/* Hero + KPI */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-12" aria-label="Chỉ số GEO">
        <div className="relative overflow-hidden rounded-feature bg-brand p-7 text-white lg:col-span-5">
          <div className="pointer-events-none absolute -right-14 -top-16 h-52 w-52 rounded-full bg-brand-yellow/20 blur-3xl" />
          <div className="pointer-events-none absolute -bottom-20 -left-10 h-52 w-52 rounded-full bg-brand-blue/25 blur-3xl" />
          <div className="relative">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 rounded-pill bg-white/10 px-3 py-1 text-[11px] font-semibold text-white/80">
                <Gauge className="h-3.5 w-3.5 text-brand-yellow" />
                Điểm GEO tổng
              </span>
              <span className={`rounded-pill px-3 py-1 text-[11px] font-bold ${healthTone}`}>
                {health?.label ?? 'Chưa đủ dữ liệu'}
              </span>
            </div>
            <div className="mt-7 flex items-end gap-2">
              <span className="font-mono text-[64px] font-semibold leading-none tracking-[-0.06em] text-white">
                {totalText}
              </span>
              <span className="mb-2 font-mono text-sm text-white/50">/ 100</span>
            </div>
            <div className="mt-2 text-[11px] font-semibold text-white/70">
              {scores ? `${scores.valid_responses_count} lượt trả lời hợp lệ` : 'Chờ kết quả đánh giá'}
            </div>
            <p className="mt-3 max-w-sm text-[13px] font-medium leading-relaxed text-white/85">
              {audit.status==='awaiting_profile'?(person?'Xác nhận hồ sơ trước khi tạo câu hỏi.':'Mở tab Câu hỏi để xác nhận thông tin website.'):person&&!scores?'Duyệt bộ câu hỏi để bắt đầu đo mức độ hiện diện của bạn trên AI.':verdict}
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[10px] text-white/50">
              <Clock3 className="h-3 w-3" />
              <span>Đo lúc {measuredLabel}</span>
              <span aria-hidden="true">·</span>
              <span>{depth.label}</span>
              {platformLabel && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{platformLabel}</span>
                </>
              )}
            </div>
            <div className="mt-6 flex flex-wrap items-center gap-2">
              {(person||audit.status==='awaiting_profile')&&!scores?<button className="ui-btn-secondary" onClick={()=>onNavigateTab('questions')}>{audit.status==='awaiting_profile'?(person?'Hoàn thiện hồ sơ':'Mở tab Câu hỏi'):'Xem bộ câu hỏi'}</button>:<>
              {config.person_version!==2&&<button type="button" onClick={() => onNavigateTab('action-plan')} className="inline-flex items-center gap-1.5 rounded-pill bg-white px-4 py-2 text-xs font-semibold text-ink hover:bg-white/90">
                Xem kế hoạch hành động <ArrowRight className="h-3.5 w-3.5" />
              </button>}
              <button type="button" onClick={() => onNavigateTab('report')} className="inline-flex items-center gap-1.5 rounded-pill border border-white/20 px-4 py-2 text-xs font-semibold text-white/80 hover:bg-white/10">
                Báo cáo PDF
              </button>
              <button
                type="button"
                onClick={() => {
                  if (window.confirm('Chạy lại toàn bộ câu hỏi AI? Kết quả hiện tại sẽ được thay thế bằng dữ liệu mới.')) {
                    onRefreshData();
                  }
                }}
                disabled={busyAction !== null}
                className="inline-flex items-center gap-1.5 rounded-pill border border-white/20 px-4 py-2 text-xs font-semibold text-white/80 hover:bg-white/10 disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${busyAction === 'run' ? 'animate-spin' : ''}`} />
                Đo lại AI
              </button></>}
            </div>
            <div className="mt-6 border-t border-white/10 pt-4 font-mono text-[11px] text-white/45">
              {config.person_version===2?'V2 · 50% nhận diện + 50% chuyên môn và định vị':person?'Điểm Nhân hiệu tính theo trọng số của 5 nhóm chỉ số.':geoFormula}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:col-span-7">
          {person ? (config.person_version?personV2Dimensions:dimensions).map(([label,weight,detail],i)=>{
            const metric=scores?.personal?.metrics[i];
            return <KpiTile key={label} label={label} value={metric?.value?.toFixed(1)??'—'}
              suffix="/100" note={(metric?.value==null?'Chưa đủ dữ liệu':metric.hits+'/'+metric.count+' mẫu khớp')+' · '+weight+'% · '+detail}
              tone={(['teal','yellow','rose','coral','teal'] as const)[i]} icon={<Gauge className="h-4 w-4"/>}/>
          }):<>
          <KpiTile
            label="Điểm kỹ thuật AI"
            value={technical ? technical.total_score.toFixed(1) : '—'}
            suffix="/100"
            note={`Mức: ${technical?.readiness_tier ?? '—'} · ${technical?.pages_crawled ?? 0} trang đã crawl`}
            tone="teal"
            icon={<ShieldCheck className="h-4 w-4" />}
            action={
              <button type="button" onClick={() => onNavigateTab('technical')} className="inline-flex items-center gap-1 text-[11px] font-semibold text-ink underline-offset-2 hover:underline">
                Xem chi tiết <ArrowRight className="h-3 w-3" />
              </button>
            }
          />
          <KpiTile
            label="Điểm khám phá"
            value={discoveryText}
            suffix="/100"
            note={
              !unbrandedCount
                ? 'Chưa đủ dữ liệu từ câu hỏi không nêu tên thương hiệu'
                : isZeroDiscovery
                  ? `AI chưa nhắc thương hiệu trong ${unbrandedCount} lượt trả lời không hỏi đích danh.`
                  : `${unbrandedCount} lượt không hỏi đích danh · Tỷ lệ được nhắc ${scores?.unbranded_mentioned_rate?.toFixed(1) ?? '—'}%`
            }
            tone="yellow"
            icon={<Eye className="h-4 w-4" />}
          />
          <KpiTile
            label="Điểm phòng thủ"
            value={brandDefenseScore !== null ? brandDefenseScore.toFixed(1) : '—'}
            note={`${scores?.sample_ledger?.branded_question_count ?? 0} câu hỏi đích danh · ${scores?.branded_count ?? 0} lượt trả lời`}
            tone="rose"
            icon={<Sparkles className="h-4 w-4" />}
          />
          <KpiTile
            label="Điểm hiển thị trên AI"
            value={scores?.valid_responses_count ? scores.visibility_score.toFixed(1) : '—'}
            suffix="/100"
            note={scores ? `${scores.valid_responses_count} lượt hợp lệ · ${scores.missing_responses_count} lượt bị loại` : 'Chờ chạy thu thập AI'}
            tone="coral"
            icon={<TrendingUp className="h-4 w-4" />}
          /></>}
        </div>
      </section>

      {person?<PersonDetails audit={audit}/>:<>
      <UnbrandedDiagnosis audit={audit} />
      <LocalBusinessCard profile={technical?.local_business} />

      {/* Platform performance */}
      {scores && scores.by_platform.length > 1 && (
        <section className="ui-feature-card">
          <div className="flex flex-wrap items-end justify-between gap-3 border-b border-hairline-soft pb-4">
            <div>
              <span className="ui-label">Kiểm tra GEO</span>
              <h2 className="mt-1 font-display text-lg font-semibold tracking-tight text-ink">
                Hiệu suất theo từng hệ thống AI
              </h2>
              <p className="mt-1 text-xs text-slate-ink">
                Điểm tổng hợp và tỷ lệ hiện diện của {config.brand_name} trên từng mô hình.
              </p>
            </div>
            <span className="ui-pill bg-surface text-slate-ink">{scores.by_platform.length} nền tảng</span>
          </div>
          <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {scores.by_platform.map((platform) => (
              <PlatformCard key={platform.scope_key} platform={platform} />
            ))}
          </div>
        </section>
      )}

      {/* Strengths / weaknesses — weaknesses first and highlighted */}
      {synthesis && (
        <StrengthsWeaknesses
          strengths={synthesis.strengths}
          weaknesses={synthesis.weaknesses.length > 0 ? synthesis.weaknesses : synthesis.top_findings}
        />
      )}

      {/* Executive summary */}
      {synthesis && (
        <section className="ui-feature-card">
          <div className="flex items-start justify-between gap-3">
            <div>
              <span className="ui-label">Tóm tắt điều hành</span>
              <h2 className="mt-1 font-display text-lg font-semibold tracking-tight text-ink">
                Nhận định tổng quan
              </h2>
            </div>
            <button type="button" onClick={() => onNavigateTab('action-plan')} className="ui-btn-ghost">
              Xem kế hoạch hành động <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="mt-4 space-y-3 text-[13px] leading-relaxed text-slate-ink">
            {synthesis.executive_summary
              .split('\n\n')
              .slice(0, showFullDiagnosis ? undefined : 1)
              .map((paragraph, index) => (
                <p key={index}>{friendlyCopy(paragraph)}</p>
              ))}
            {synthesis.executive_summary.split('\n\n').length > 1 && (
              <button
                type="button"
                onClick={() => setShowFullDiagnosis((value) => !value)}
                aria-expanded={showFullDiagnosis}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-brand hover:text-brand-dark"
              >
                {showFullDiagnosis ? (
                  <>
                    Thu gọn <ChevronUp className="h-3.5 w-3.5" />
                  </>
                ) : (
                  <>
                    Đọc thêm <ChevronDown className="h-3.5 w-3.5" />
                  </>
                )}
              </button>
            )}
          </div>
        </section>
      )}

      {synthesis && topActions.length > 0 && (
        <section className="ui-feature-card">
          <div className="flex flex-wrap items-end justify-between gap-3 border-b border-hairline-soft pb-4">
            <div>
              <span className="ui-label">Kế hoạch hành động</span>
              <h2 className="mt-1 font-display text-lg font-semibold tracking-tight text-ink">
                3 việc nên làm ngay
              </h2>
              <p className="mt-1 text-xs text-slate-ink">
                Ưu tiên theo tác động tới khả năng AI nhắc tới và gợi ý thương hiệu.
              </p>
            </div>
            <button type="button" onClick={() => onNavigateTab('action-plan')} className="ui-btn-secondary">
              Xem kế hoạch hành động đầy đủ <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3">
            {topActions.map((item, index) => {
              const tones = ['bg-teal-light', 'bg-yellow-light', 'bg-rose-light'];
              return (
                <div key={item.code} className={`rounded-card p-4 ${tones[index % tones.length]}`}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex min-h-7 items-center rounded-pill bg-brand px-2.5 font-mono text-[10px] font-bold text-white">
                      {item.code}
                    </span>
                    <span className="ui-pill bg-canvas/70 text-slate-ink">Effort {item.effort}</span>
                  </div>
                  <h3 className="mt-3 font-display text-[14px] font-semibold leading-snug text-ink">
                    {friendlyCopy(item.title)}
                  </h3>
                  <p className="mt-1.5 line-clamp-3 text-[11px] leading-relaxed text-slate-ink">
                    {friendlyCopy(item.description)}
                  </p>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {depth.showIab && <IabPanel audit={audit} brand={brand} />}

      {/* Charts + rates */}
      {scores && (
        <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="ui-feature-card">
            <span className="ui-label">Chi tiết</span>
            <h2 className="mt-1 font-display text-lg font-semibold tracking-tight text-ink">
              Điểm theo nhóm nhu cầu
            </h2>
            <div className="mt-5 space-y-3">
              {scores.by_category.map((category) => {
                const branded = category.scope_key === 'brand' || category.scope_key === 'comparison';
                return (
                  <div key={category.scope_key}>
                    <div className="mb-1 flex items-center justify-between text-xs">
                      <span className="font-medium text-ink">
                        {category.label}{' '}
                        <span className="text-muted-ink">· {branded ? 'Đã biết thương hiệu' : 'Chưa biết thương hiệu'}</span>
                      </span>
                      <span className="font-mono tabular-nums text-ink">{category.score.toFixed(1)}</span>
                    </div>
                    <MetricBar value={category.score} barClass={branded ? 'bg-brand' : 'bg-success'} />
                  </div>
                );
              })}
            </div>
          </div>

          <div className="ui-feature-card">
            <span className="ui-label">Phễu hiện diện · khách chưa biết thương hiệu</span>
            <h2 className="mt-1 font-display text-lg font-semibold tracking-tight text-ink">
              Khách có thấy bạn không?
            </h2>
            <p className="mt-1 text-[11px] text-muted-ink">
              Mẫu: {scores.unbranded_count} câu trả lời thuộc câu hỏi không chứa tên thương hiệu.
            </p>
            <div className="mt-4 divide-y divide-hairline-soft">
              {[
                { label: 'AI có nhắc tới bạn', desc: 'Thương hiệu xuất hiện trong câu trả lời (không tính câu phủ định)', value: scores.unbranded_mentioned_rate ?? scores.mentioned_rate },
                { label: 'AI chủ động gợi ý bạn', desc: 'AI đề xuất thương hiệu cho nhu cầu người hỏi', value: scores.unbranded_recommended_rate ?? scores.recommended_rate },
                { label: 'Nằm trong 10 gợi ý đầu', desc: 'Top 10 nhà cung cấp được AI liệt kê', value: scores.unbranded_top10_rate ?? top10Rate },
                { label: 'Nằm trong 5 gợi ý đầu', desc: 'Top 5 nhà cung cấp được AI liệt kê', value: scores.unbranded_top5_rate ?? top5Rate },
                { label: 'Nằm trong 3 gợi ý đầu', desc: 'Top 3 nhà cung cấp được AI liệt kê', value: scores.unbranded_top3_rate ?? scores.top3_rate },
                { label: 'AI dẫn link về website bạn', desc: 'Domain thương hiệu xuất hiện trong nguồn trích dẫn', value: scores.unbranded_cited_rate ?? scores.cited_rate },
                { label: 'AI chọn đối thủ thay bạn', desc: 'AI gợi ý đối thủ nhưng không nhắc thương hiệu', value: scores.unbranded_replaced_rate ?? scores.replaced_rate, danger: true },
              ].map((row) => (
                <div key={row.label} className="flex items-center justify-between gap-4 py-3">
                  <div>
                    <div className="text-[13px] font-semibold text-ink">{row.label}</div>
                    <div className="mt-0.5 text-[11px] leading-relaxed text-muted-ink">{row.desc}</div>
                  </div>
                  <div className={`font-mono text-base font-semibold tabular-nums ${row.danger ? 'text-[#c71515]' : 'text-ink'}`}>
                    {row.value.toFixed(1)}%
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Competitor + technical */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {scores && (
          <div className={`ui-feature-card ${depth.showTechnicalSection ? 'lg:col-span-7' : 'lg:col-span-12'}`}>
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div>
                <span className="ui-label">Đối thủ</span>
                <h2 className="mt-1 font-display text-lg font-semibold tracking-tight text-ink">
                  Bạn đang đứng ở đâu?
                </h2>
              </div>
              <span className="ui-pill bg-surface text-slate-ink">
                Top {depth.competitorLimit} đối thủ · {scores.valid_responses_count} câu trả lời
              </span>
            </div>

            {scores.competitors.length === 0 ? (
              <p className="mt-4 text-sm text-muted-ink">Chưa phát hiện nhà cung cấp trong câu trả lời AI.</p>
            ) : (
              <div className="mt-4 overflow-x-auto">
                <table className="ui-table min-w-[640px]">
                  <thead>
                    <tr>
                      <th>Thương hiệu / đối thủ</th>
                      <th className="text-right">Nhắc tới</th>
                      <th className="text-right">Gợi ý</th>
                      <th className="text-right">Vị trí TB</th>
                      <th className="text-right">Tỷ lệ nhắc / thị phần</th>
                    </tr>
                  </thead>
                  <tbody>
                    {displayCompetitors.map((competitor) => (
                      <tr key={competitor.normalized_key} className={competitor.is_self ? 'bg-yellow-light/55' : ''}>
                        <td>
                          <div className="font-semibold text-ink">{competitor.name}</div>
                          {competitor.is_self && (
                            <span className="ui-pill mt-1 bg-brand text-white">Thương hiệu của bạn</span>
                          )}
                        </td>
                        <td className="text-right font-mono tabular-nums">{competitor.mentions}</td>
                        <td className="text-right font-mono tabular-nums">{competitor.recommendations}</td>
                        <td className="text-right font-mono tabular-nums">
                          {competitor.avg_position !== null ? `#${competitor.avg_position.toFixed(1)}` : '—'}
                        </td>
                        <td className="text-right">
                          <div className="flex items-center justify-end gap-2">
                            <span className="font-mono tabular-nums">
                              {(competitor.mention_coverage ?? 0).toFixed(1)}%
                            </span>
                            <span className="hidden w-16 sm:block">
                              <MetricBar value={competitor.mention_coverage ?? 0} barClass={competitor.is_self ? 'bg-yellow-deep' : 'bg-hairline'} />
                            </span>
                          </div>
                          <div className="mt-0.5 font-mono text-[9px] text-muted-ink">
                            thị phần {competitor.share_of_mentions.toFixed(1)}%
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="mt-2 text-[10px] leading-relaxed text-muted-ink">
                  “Tỷ lệ nhắc” = số câu trả lời có nhắc thương hiệu / tổng câu trả lời hợp lệ.
                  “Thị phần nhắc” = lượt nhắc của thương hiệu / tổng lượt nhắc của tất cả thương hiệu.
                </p>
              </div>
            )}
          </div>
        )}

        {technical && depth.showTechnicalSection && (
          <div className="ui-feature-card lg:col-span-5">
            <div className="flex items-end justify-between gap-2">
              <div>
                <span className="ui-label">Kỹ thuật</span>
                <h2 className="mt-1 font-display text-lg font-semibold tracking-tight text-ink">
                  6 nhóm kỹ thuật D1–D6
                </h2>
              </div>
              <button type="button" onClick={() => onNavigateTab('technical')} className="ui-btn-ghost">
                Chi tiết <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="mt-4 space-y-4">
              {technical.dimensions.map((dimension) => (
                <div key={dimension.code}>
                  <div className="mb-1.5 flex items-center justify-between gap-3 text-xs">
                    <span className="font-medium text-ink">
                      <span className="font-mono text-muted-ink">{dimension.code}</span> ·{' '}
                      {technicalDimensionLabel(dimension.code, dimension.name)}
                    </span>
                    <span className="font-mono tabular-nums text-ink">
                      {dimension.score}/{dimension.max_score}
                    </span>
                  </div>
                  <MetricBar
                    value={dimension.score}
                    max={dimension.max_score}
                    barClass={dimension.percentage >= 70 ? 'bg-success' : dimension.percentage >= 45 ? 'bg-brand-blue' : 'bg-[#f59e0b]'}
                  />
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {scores && (
        <CompetitorAnalysisCard
          scores={scores}
          analysis={synthesis?.competitor_analysis}
        />
      )}

      {/* Telemetry */}
      {scores && depth.showTechnicalSection && scores.telemetry.length > 0 && (
        <section className="ui-feature-card">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <span className="ui-label">Vận hành</span>
              <h2 className="mt-1 font-display text-lg font-semibold tracking-tight text-ink">
                Độ ổn định API & chi phí vận hành
              </h2>
            </div>
            <span className="ui-pill bg-surface text-slate-ink">Đo lường</span>
          </div>
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {scores.telemetry.map((telemetry) => (
              <div key={telemetry.platform} className="rounded-card border border-hairline-soft bg-surface/60 p-4">
                <div className="flex items-center justify-between">
                  <span className="text-[12px] font-semibold text-ink">
                    {SHORT_AI_NAME[telemetry.platform] ?? PLATFORM_LABELS[telemetry.platform as AIPlatform]}
                  </span>
                  <span className="ui-pill bg-canvas text-slate-ink">
                    {telemetry.success_calls}/{telemetry.total_calls}
                  </span>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2 text-[10px] text-muted-ink">
                  <div>
                    <div className="uppercase tracking-[0.08em]">Trích dẫn</div>
                    <div className="mt-0.5 font-mono text-xs font-semibold text-ink">
                      {telemetry.citation_rate.toFixed(0)}%
                    </div>
                  </div>
                  <div>
                    <div className="uppercase tracking-[0.08em]">Độ trễ</div>
                    <div className="mt-0.5 font-mono text-xs font-semibold text-ink">
                      {telemetry.avg_latency_ms} ms
                    </div>
                  </div>
                  <div className="col-span-2">
                    <div className="uppercase tracking-[0.08em]">Tokens in / out</div>
                    <div className="mt-0.5 font-mono text-xs font-semibold text-ink">
                      {telemetry.tokens_in.toLocaleString()} / {telemetry.tokens_out.toLocaleString()}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
      </>}
    </div>
  );
}
