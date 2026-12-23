import { AlertTriangle, Gauge, Info, ShieldCheck, TrendingUp, Users } from 'lucide-react';
import type { BrandGroup } from '../lib/brands';
import { friendlyCopy, marketLabel } from '../lib/copy';
import { buildIabMetrics, iabMeasurementGrade, type IabAuditInput } from '../lib/iab';

interface IabPanelProps {
  audit: IabAuditInput;
  brand?: Pick<BrandGroup, 'delta'>;
  variant?: 'overview' | 'report';
}

function fmt(value: number | null | undefined, suffix = '%'): string {
  if (value === null || value === undefined) return '—';
  return `${value.toFixed(1)}${suffix}`;
}

function signed(value: number | null): string {
  if (value === null) return '—';
  return `${value > 0 ? '+' : ''}${value.toFixed(1)}`;
}

function GradePill({ level }: { level: 'Exploratory' | 'Directional' }) {
  const directional = level === 'Directional';
  const label = directional ? 'Định hướng' : 'Khám phá';
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-pill px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.08em] ${
        directional ? 'bg-teal-light text-brand-dark' : 'bg-yellow-light text-[#746019]'
      }`}
      title={`IAB ${level}`}
    >
      <ShieldCheck className="h-3 w-3" />
      IAB {label}
    </span>
  );
}

function Metric({
  label,
  value,
  note,
  danger = false,
}: {
  label: string;
  value: string;
  note?: string;
  danger?: boolean;
}) {
  return (
    <div>
      <div className="text-[10px] font-semibold uppercase tracking-[0.1em] text-muted-ink">{label}</div>
      <div
        className={`mt-0.5 font-mono text-sm font-semibold tabular-nums ${
          danger ? 'text-[#b42318]' : 'text-ink'
        }`}
      >
        {value}
      </div>
      {note && <div className="mt-0.5 text-[10px] leading-relaxed text-muted-ink">{note}</div>}
    </div>
  );
}

function OverviewCard({
  icon,
  title,
  children,
  tone,
}: {
  icon: React.ReactNode;
  title: string;
  children: React.ReactNode;
  tone: string;
}) {
  return (
    <div className={`rounded-card border border-hairline-soft p-4 ${tone}`}>
      <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.12em] text-slate-ink">
        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-canvas/70">{icon}</span>
        {title}
      </div>
      <div className="mt-3 grid grid-cols-2 gap-3">{children}</div>
    </div>
  );
}

function ReportCard({
  icon,
  title,
  children,
  tone,
}: {
  icon: React.ReactNode;
  title: string;
  children: React.ReactNode;
  tone: string;
}) {
  return (
    <div className={`rounded border p-3 ${tone}`}>
      <div className="flex items-center gap-1.5 text-[9px] font-bold uppercase tracking-[0.08em] text-slate-700">
        {icon}
        {title}
      </div>
      <div className="mt-2 grid grid-cols-2 gap-2">{children}</div>
    </div>
  );
}

function ReportMetric({
  label,
  value,
  danger = false,
}: {
  label: string;
  value: string;
  danger?: boolean;
}) {
  return (
    <div>
      <div className="text-[8px] uppercase tracking-[0.04em] text-slate-500">{label}</div>
      <div
        className={`mt-0.5 font-mono text-[12px] font-semibold ${
          danger ? 'text-[#b42318]' : 'text-slate-900'
        }`}
      >
        {value}
      </div>
    </div>
  );
}

export function IabPanel({ audit, brand, variant = 'overview' }: IabPanelProps) {
  const metrics = buildIabMetrics(audit, brand);
  if (!metrics) return null;
  const grade = iabMeasurementGrade(audit);
  const { presence, prominence, portrayal, persuasion } = metrics;
  const topNegativeAttribute = portrayal.negativeAttributes[0];
  const topNegative = topNegativeAttribute
    ? friendlyCopy(topNegativeAttribute.text_vi ?? topNegativeAttribute.text)
    : undefined;

  if (variant === 'overview') {
    return (
      <section className="ui-feature-card" aria-label="IAB AI Visibility 4P">
        <div className="flex flex-wrap items-end justify-between gap-3 border-b border-hairline-soft pb-4">
          <div>
            <span className="ui-label">IAB 4P</span>
            <h2 className="mt-1 font-display text-lg font-semibold tracking-tight text-ink">
              Mức độ hiển thị AI theo chuẩn IAB
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-ink">
              4 lớp: Hiện diện → Nổi bật → Mô tả → Thuyết phục. Điểm GEO chỉ là lớp trình bày.
            </p>
          </div>
          <GradePill level={grade.level} />
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <OverviewCard icon={<Users className="h-3.5 w-3.5" />} title="Hiện diện (Presence)" tone="bg-teal-light/45">
            <Metric label="Được nhắc tới" value={fmt(presence.mentionRate)} danger={presence.mentionRate < 50} />
            <Metric label="Trích dẫn website" value={fmt(presence.citationRate)} danger={presence.citationRate < 30} />
            <Metric label="Thị phần nhắc" value={fmt(presence.shareOfVoice)} danger={presence.shareOfVoice < 30} />
            <Metric
              label="Đà thay đổi"
              value={signed(presence.momentum)}
              note="so với lần trước"
              danger={presence.momentum !== null && presence.momentum < 0}
            />
          </OverviewCard>

          <OverviewCard icon={<TrendingUp className="h-3.5 w-3.5" />} title="Nổi bật (Prominence)" tone="bg-yellow-light/45">
            <Metric
              label="Vị trí TB"
              value={prominence.avgPosition !== null ? `#${prominence.avgPosition.toFixed(1)}` : '—'}
              danger={prominence.avgPosition !== null && prominence.avgPosition > 5}
            />
            <Metric label="Top 3" value={fmt(prominence.top3Rate)} danger={prominence.top3Rate < 30} />
            <Metric label="Top 5" value={fmt(prominence.top5Rate)} danger={prominence.top5Rate < 40} />
            <Metric label="Top 10" value={fmt(prominence.top10Rate)} danger={prominence.top10Rate < 50} />
          </OverviewCard>

          <OverviewCard icon={<Gauge className="h-3.5 w-3.5" />} title="Mô tả (Portrayal)" tone="bg-rose-light/45">
            <Metric label="Sắc thái" value={fmt(portrayal.sentimentScore, '/100')} danger={portrayal.sentimentScore < 40} />
            <Metric label="Tín hiệu tiêu cực" value={fmt(portrayal.negativeRate)} danger={portrayal.negativeRate > 50} />
            <Metric
              label="Trung tính / hỗn hợp"
              value={`${portrayal.neutral} / ${portrayal.mixed}`}
            />
            <Metric label="Rủi ro nêu sai" value="Chưa đo" note="cần QA thủ công" />
          </OverviewCard>

          <OverviewCard icon={<AlertTriangle className="h-3.5 w-3.5" />} title="Thuyết phục (Persuasion)" tone="bg-coral-light/45">
            <Metric
              label="Mức độ gợi ý"
              value={fmt(persuasion.recommendationStrength, '/100')}
              danger={persuasion.recommendationStrength < 40}
            />
            <Metric label="Được gợi ý" value={fmt(persuasion.recommendedRate)} danger={persuasion.recommendedRate < 30} />
            <Metric label="Post-Citation CTR" value="Chưa đo" note="cần analytics" />
            <Metric label="Mẫu" value={`${metrics.mentionedResponses}/${metrics.sampleResponses}`} note="có nhắc tới / hợp lệ" />
          </OverviewCard>
        </div>

        {topNegative && (
          <div className="mt-4 rounded-card border border-[#f04438]/40 bg-[#fff1f0] px-4 py-3 text-[11px] leading-relaxed text-[#9f1d14]">
            <span className="font-bold">Điểm yếu được AI nêu nhiều nhất: </span>
            {topNegative}
          </div>
        )}
      </section>
    );
  }

  return (
    <section className="space-y-4">
      <h2 className="border-b border-slate-200 pb-2 font-display text-lg font-bold text-slate-900">
        1.2. Khung IAB 4P & Phương pháp đo
      </h2>

      <div className="flex flex-wrap items-center gap-2">
        <GradePill level={grade.level} />
        <span className="text-[11px] text-slate-600">
          {grade.uniqueQueries} câu hỏi · {grade.repeats} lần lặp
          {grade.selectiveRetry
            ? ` + lặp thêm ${grade.selectiveRetry.questions} câu ×${grade.selectiveRetry.runs}`
            : ''}{' '}
          ·{' '}
          {grade.intents} nhóm nhu cầu · {grade.platforms} nền tảng
        </span>
      </div>

      <div className="rounded border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] leading-relaxed text-amber-900">
        <strong>Mức đo:</strong> {grade.level === 'Directional' ? 'Định hướng' : 'Khám phá'}.{' '}
        {grade.reasons.join(' ')}
      </div>

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <ReportCard
          icon={<Users className="h-3 w-3" />}
          title="Hiện diện"
          tone="border-slate-200 bg-slate-50/70"
        >
          <ReportMetric
            label="Được nhắc tới"
            value={fmt(presence.mentionRate)}
            danger={presence.mentionRate < 50}
          />
          <ReportMetric
            label="Trích dẫn website"
            value={fmt(presence.citationRate)}
            danger={presence.citationRate < 30}
          />
          <ReportMetric
            label="Thị phần nhắc"
            value={fmt(presence.shareOfVoice)}
            danger={presence.shareOfVoice < 30}
          />
          <ReportMetric
            label="Đà thay đổi"
            value={signed(presence.momentum)}
            danger={presence.momentum !== null && presence.momentum < 0}
          />
        </ReportCard>

        <ReportCard
          icon={<TrendingUp className="h-3 w-3" />}
          title="Nổi bật"
          tone="border-slate-200 bg-slate-50/70"
        >
          <ReportMetric
            label="Vị trí TB"
            value={prominence.avgPosition !== null ? `#${prominence.avgPosition.toFixed(1)}` : '—'}
            danger={prominence.avgPosition !== null && prominence.avgPosition > 5}
          />
          <ReportMetric
            label="Top 3"
            value={fmt(prominence.top3Rate)}
            danger={prominence.top3Rate < 30}
          />
          <ReportMetric
            label="Top 5"
            value={fmt(prominence.top5Rate)}
            danger={prominence.top5Rate < 40}
          />
          <ReportMetric
            label="Top 10"
            value={fmt(prominence.top10Rate)}
            danger={prominence.top10Rate < 50}
          />
        </ReportCard>

        <ReportCard
          icon={<Gauge className="h-3 w-3" />}
          title="Mô tả"
          tone="border-slate-200 bg-slate-50/70"
        >
          <ReportMetric
            label="Sắc thái"
            value={fmt(portrayal.sentimentScore, '/100')}
            danger={portrayal.sentimentScore < 40}
          />
          <ReportMetric
            label="Tín hiệu tiêu cực"
            value={fmt(portrayal.negativeRate)}
            danger={portrayal.negativeRate > 50}
          />
          <ReportMetric
            label="Trung tính / hỗn hợp"
            value={`${portrayal.neutral} / ${portrayal.mixed}`}
          />
          <ReportMetric label="Rủi ro nêu sai" value="Chưa đo" />
        </ReportCard>

        <ReportCard
          icon={<AlertTriangle className="h-3 w-3" />}
          title="Thuyết phục"
          tone="border-slate-200 bg-slate-50/70"
        >
          <ReportMetric
            label="Mức độ gợi ý"
            value={fmt(persuasion.recommendationStrength, '/100')}
            danger={persuasion.recommendationStrength < 40}
          />
          <ReportMetric
            label="Được gợi ý"
            value={fmt(persuasion.recommendedRate)}
            danger={persuasion.recommendedRate < 30}
          />
          <ReportMetric label="Click sau trích dẫn" value="Chưa đo" />
          <ReportMetric
            label="Mẫu"
            value={`${metrics.mentionedResponses}/${metrics.sampleResponses}`}
          />
        </ReportCard>
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <div className="rounded border border-slate-200 bg-slate-50/60 p-3 text-[10px] leading-relaxed text-slate-700 print-avoid-break">
          <div className="mb-1 flex items-center gap-1 font-bold text-slate-900">
            <Info className="h-3 w-3" />
            Phương pháp & nguồn dữ liệu
          </div>
          <p>
            Mô phỏng truy vấn chủ động: gửi bộ câu hỏi tới nền tảng AI có tìm kiếm web, lưu nguyên
            văn, nguồn trích dẫn và thời điểm đo. Bộ câu hỏi phủ {grade.intents}/5 nhóm nhu cầu;
            mỗi câu lặp {grade.repeats} lần
            {grade.selectiveRetry
              ? `, riêng ${grade.selectiveRetry.questions} câu trọng yếu lặp thêm ${grade.selectiveRetry.runs} lần`
              : ''}
            . Báo cáo tách theo từng nền tảng.
          </p>
          <p className="mt-1">
            Nền tảng: {audit.config.platforms.join(', ') || '—'} · Thị trường: {marketLabel(audit.config.market)} ·
            Mẫu hợp lệ: {metrics.sampleResponses} câu trả lời. Chỉ số IAB dùng toàn bộ mẫu. Điểm GEO tổng gồm 40% điểm kỹ thuật và 60% điểm hiển thị trên AI.
          </p>
          <p className="mt-1">
            Sắc thái và mức độ gợi ý được suy ra từ thuộc tính AI nêu và mức hiển thị; cần kiểm tra
            thủ công để phân biệt gợi ý có điều kiện và gợi ý dứt khoát.
          </p>
        </div>
        <div className="rounded border border-red-200 bg-red-50 p-3 text-[10px] leading-relaxed text-red-900 print-avoid-break">
          <div className="mb-1 flex items-center gap-1 font-bold">
            <AlertTriangle className="h-3 w-3" />
            Giới hạn đo lường
          </div>
          <p>
            Kết quả có tính xác suất, kèm khoảng sai số ±CI. Chưa đo tỷ lệ ảo giác, tỷ lệ sai thông
            tin và tỷ lệ click sau trích dẫn; cần kiểm tra thủ công và dữ liệu analytics để đủ độ
            tin cậy khi ra quyết định.
          </p>
        </div>
      </div>
    </section>
  );
}
