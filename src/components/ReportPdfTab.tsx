import { languages, reportLanguage, type ReportLanguage } from '../lib/reportLanguage';
import { localizeReport } from '../lib/translateReport';
import {usesPersonalReport} from '../lib/person';
import { geoFormula, geoSummary } from '../lib/geoSummary';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Download, FileDown, Loader2, Printer } from 'lucide-react';
import { BrandMark } from './BrandMark';
import { CompetitorAnalysisCard } from './CompetitorAnalysisCard';
import { IabPanel } from './IabPanel';
import { LocalBusinessCard } from './LocalBusinessCard';
import { StrengthsWeaknesses } from './StrengthsWeaknesses';
import { UnbrandedDiagnosis } from './UnbrandedDiagnosis';
import { useToast } from './Toast';
import { friendlyCopy, marketLabel, technicalDimensionShortLabel } from '../lib/copy';
import { exportElementToPdf } from '../lib/pdfExport';
import { iabMeasurementGrade } from '../lib/iab';
import { getReportDepthForConfig } from '../lib/reportDepth';
import type { BrandGroup } from '../lib/brands';
import {
  buildAppendixEvidenceSummary,
  CATEGORY_LABELS,
  isSelfProviderName,
  SCORING_RULES,
  VISIBILITY_LEVEL_LABELS,
} from '../lib/scoring';
import { plainTechReason } from '../lib/techCopy';
import type { AIResponseRecord, AuditQuestion, AuditRun } from '../types/audit';

interface ReportPdfTabProps {
  audit: AuditRun;
  brand?: Pick<BrandGroup, 'delta'>;
}

const SHORT_AI_NAME: Record<string, string> = {
  chatgpt: 'ChatGPT',
  gemini: 'Gemini',
  claude: 'Claude',
  deepseek: 'DeepSeek',
  google_ai_mode: 'Google AI Mode',
};

function cleanShortQuote(text: string | undefined, maxLen = 110): string {
  if (!text) return '';
  const compact = text.replace(/\s+/g, ' ').trim();
  if (compact.length <= maxLen) return compact;
  return `${compact.slice(0, maxLen - 1).trim()}…`;
}

import { PersonDetails } from './PersonReport';
export function ReportPdfTab({ audit, brand }: ReportPdfTabProps) {
  const { showToast } = useToast();
  const [includeAppendix, setIncludeAppendix] = useState(true);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [choice, setChoice] = useState<'auto' | ReportLanguage>('auto');
  const detected = reportLanguage(audit);
  const language = choice === 'auto' ? detected : choice;
  const depth = getReportDepthForConfig(audit.config);
  const [exportProgress, setExportProgress] = useState<{ step: string; pct: number } | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const reportRef = useRef<HTMLElement>(null);
  const { config, technical, scores, synthesis } = audit;
  const person=usesPersonalReport(config);
  const appendixEnabled = depth.appendix !== 'none';
  const showAppendix = includeAppendix && appendixEnabled;
  const hasTechnicalSection = Boolean(technical) && depth.showTechnicalSection;
  const insightNumber = depth.showIab ? '1.3' : '1.2';
  const aiVisibilityNumber = '2';
  const technicalNumber = '3';
  const competitorNumber = hasTechnicalSection ? '4' : '3';
  const actionNumber = hasTechnicalSection ? '5' : '4';
  const methodologyNumber = hasTechnicalSection ? '6' : '5';
  const latestResponseAt = audit.responses
    .filter((response) => response.status === 'success')
    .reduce<string | null>((latest, response) => {
      if (!latest) return response.timestamp;
      return new Date(response.timestamp).getTime() > new Date(latest).getTime() ? response.timestamp : latest;
    }, null);
  const measuredAt = latestResponseAt ?? technical?.crawled_at ?? audit.updated_at;
  const measuredLabel = (() => {
    const date = new Date(measuredAt);
    if (!Number.isFinite(date.getTime())) return '—';
    const dateText = date.toLocaleDateString(language, { day: '2-digit', month: '2-digit', year: 'numeric' });
    const timeText = date.toLocaleTimeString(language, { hour: '2-digit', minute: '2-digit' });
    return `${dateText} · ${timeText}`;
  })();
  const iabGrade = iabMeasurementGrade(audit);
  const onePageWeaknesses = (synthesis?.weaknesses.length ? synthesis.weaknesses : synthesis?.top_findings ?? []).slice(0, 3);
  const onePageActions = synthesis?.action_plan.slice(0, 3) ?? [];
  const visibleActions = synthesis?.action_plan.slice(0, depth.recommendationLimit) ?? [];
  const visibleCompetitors = scores
    ? [
        ...scores.competitors.filter((competitor) => competitor.is_self),
        ...scores.competitors
          .filter((competitor) => !competitor.is_self)
          .slice(0, depth.competitorLimit),
      ]
    : [];

  useEffect(() => {
    setIncludeAppendix(appendixEnabled);
  }, [appendixEnabled]);

  const slug =
    config.brand_name
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'report';

  // Group successful AI responses by question_id for a concise executive appendix
  const categoryInsights = useMemo(() => {
    if (!scores || !depth.showQuestionGroupAnalysis) return [];
    const baseRepeat = Math.max(1, audit.config.repeat_count || 1);
    const questionMap = new Map(audit.questions.map((question) => [question.id, question]));
    const buckets = new Map<
      string,
      {
        items: AIResponseRecord[];
        competitors: Map<string, number>;
        sources: Map<string, number>;
      }
    >();

    for (const response of audit.responses) {
      if (response.status !== 'success' || !response.analysis) continue;
      if (response.run_index > baseRepeat) continue;
      const question = questionMap.get(response.question_id);
      if (!question) continue;
      const bucket = buckets.get(question.category) ?? {
        items: [],
        competitors: new Map<string, number>(),
        sources: new Map<string, number>(),
      };
      bucket.items.push(response);
      for (const provider of response.analysis.providers_listed ?? []) {
        if (
          isSelfProviderName(provider.name, config.brand_name, [
            ...config.brand_aliases,
            ...(config.owned_products ?? []),
          ])
        )
          continue;
        bucket.competitors.set(provider.name, (bucket.competitors.get(provider.name) ?? 0) + 1);
      }
      for (const citation of response.citations) {
        if (!citation.domain) continue;
        bucket.sources.set(citation.domain, (bucket.sources.get(citation.domain) ?? 0) + 1);
      }
      buckets.set(question.category, bucket);
    }

    return (Object.keys(CATEGORY_LABELS) as Array<keyof typeof CATEGORY_LABELS>)
      .map((category) => {
        const bucket = buckets.get(category);
        if (!bucket || bucket.items.length === 0) return null;
        const score = scores.by_category.find((item) => item.scope_key === category);
        const mentioned = bucket.items.filter((item) => item.analysis?.brand_mentioned).length;
        const top3 = bucket.items.filter((item) => item.analysis?.is_top3).length;
        const topCompetitors = [...bucket.competitors.entries()]
          .sort((a, b) => b[1] - a[1])
          .slice(0, 3)
          .map(([name]) => name);
        const topSources = [...bucket.sources.entries()]
          .sort((a, b) => b[1] - a[1])
          .slice(0, 3)
          .map(([domain]) => domain);
        return {
          category,
          label: CATEGORY_LABELS[category],
          // Use the scoring scope so every table shares one sample denominator.
          sample: score?.sample_count ?? bucket.items.length,
          questionCount:
            score?.question_count ??
            new Set(bucket.items.map((item) => item.question_id)).size,
          score: score?.score ?? null,
          mentionedRate:
            score?.mentioned_rate ??
            (bucket.items.length ? (mentioned / bucket.items.length) * 100 : 0),
          top3Rate:
            score?.top3_rate ??
            (bucket.items.length ? (top3 / bucket.items.length) * 100 : 0),
          topCompetitors,
          topSources,
        };
      })
      .filter((item): item is NonNullable<typeof item> => Boolean(item));
  }, [audit.questions, audit.responses, config.brand_aliases, config.brand_name, config.owned_products, config.repeat_count, depth.showQuestionGroupAnalysis, scores]);

  const groupedAppendix = useMemo(() => {
    const qMap = new Map<string, AuditQuestion>(audit.questions.map((q) => [q.id, q]));
    const buckets = new Map<
      string,
      {
        question: AuditQuestion | undefined;
        questionId: string;
        items: AIResponseRecord[];
      }
    >();

    for (const r of audit.responses) {
      if (r.status !== 'success') continue;
      const existing = buckets.get(r.question_id);
      if (existing) {
        existing.items.push(r);
      } else {
        buckets.set(r.question_id, {
          question: qMap.get(r.question_id),
          questionId: r.question_id,
          items: [r],
        });
      }
    }
    return Array.from(buckets.values());
  }, [audit.questions, audit.responses]);

  const handleDownloadJson = () => {
    const blob = new Blob([JSON.stringify(audit, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `geospot-audit-${slug}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExport = async (print: boolean) => {
    if (!reportRef.current || exportingPdf) return;
    const original = reportRef.current;
    const copy = original.cloneNode(true) as HTMLElement;
    copy.classList.add('report-export-copy');
    setExportingPdf(true);
    setExportProgress({ step: 'Đang chuẩn bị nội dung...', pct: 0 });
    setExportError(null);
    try {
      const offset = language === 'vi' ? 0 : 0.5;
      const translating = (fraction: number) => setExportProgress({
        step: 'Đang dịch sang ' + languages[language] + '…', pct: fraction * offset,
      });
      if (offset) translating(0);
      await localizeReport(copy, audit, language, translating);
      if (!original.isConnected) return;
      original.after(copy);
      await document.fonts.ready;
      if (print) {
        window.print();
        return;
      }
      const result = await exportElementToPdf({
        element: copy,
        filename: `geospot-report-${slug}.pdf`,
        brandLabel: config.brand_name,
        onProgress: (step, pct) => setExportProgress({ step, pct: offset + pct * (1 - offset) }),
      });
      showToast(`Đã xuất PDF (${result.pages} trang).`);
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Không thể xuất file PDF. Bạn có thể thử nút In trang.';
      setExportError(message);
      showToast(message, 'error');
    } finally {
      copy.remove();
      setExportingPdf(false);
      setExportProgress(null);
    }
  };

  const top5Rate = scores ? scores.top5_rate ?? scores.top3_rate : 0;
  const top10Rate = scores ? scores.top10_rate ?? top5Rate : 0;
  const { totalText, health, discoveryText, isZeroDiscovery, verdict } = geoSummary(scores);
  const brandDefenseScore = scores?.brand_defense_score ?? scores?.branded_score ?? null;
  const unbrandedCount = scores?.unbranded_count ?? 0;
  const unbrandedRecommendedRate = scores?.unbranded_recommended_rate ?? 0;
  const validResponses = scores?.valid_responses_count ?? 0;
  const missingResponses = scores?.missing_responses_count ?? 0;
  const ledger = scores?.sample_ledger;
  const totalResponses = validResponses + missingResponses;
  const coveragePct =
    totalResponses > 0 ? Math.round((validResponses / totalResponses) * 100) : 100;
  const lowSamplePlatforms = scores
    ? scores.by_platform.filter((platform) => platform.status !== 'ok')
    : [];
  const funnelRows = scores
    ? [
        {
          label: 'AI có nhắc tới bạn',
          desc: 'Thương hiệu xuất hiện, không tính câu phủ định',
          value: scores.unbranded_mentioned_rate ?? scores.mentioned_rate,
        },
        {
          label: 'AI chủ động gợi ý bạn',
          desc: 'AI đề xuất thương hiệu cho nhu cầu người hỏi',
          value: scores.unbranded_recommended_rate ?? scores.recommended_rate,
        },
        {
          label: 'Nằm trong 10 gợi ý đầu',
          desc: 'Top 10 nhà cung cấp được AI liệt kê',
          value: scores.unbranded_top10_rate ?? top10Rate,
        },
        {
          label: 'Nằm trong 5 gợi ý đầu',
          desc: 'Top 5 nhà cung cấp được AI liệt kê',
          value: scores.unbranded_top5_rate ?? top5Rate,
        },
        {
          label: 'Nằm trong 3 gợi ý đầu',
          desc: 'Top 3 nhà cung cấp được AI liệt kê',
          value: scores.unbranded_top3_rate ?? scores.top3_rate,
        },
        {
          label: 'AI dẫn link về website bạn',
          desc: 'Domain thương hiệu xuất hiện trong nguồn trích dẫn',
          value: scores.unbranded_cited_rate ?? scores.cited_rate,
        },
        {
          label: 'AI chọn đối thủ thay bạn',
          desc: 'AI gợi ý đối thủ nhưng không nhắc thương hiệu',
          value: scores.unbranded_replaced_rate ?? scores.replaced_rate,
          danger: true,
        },
      ]
    : [];

  return (
    <div className="space-y-6">
      {/* Print & Export Action Bar */}
      <div className="no-print ui-card flex flex-col gap-3 p-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-4">
          {appendixEnabled ? (
            <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-ink">
              <input
                type="checkbox"
                checked={includeAppendix}
                onChange={(e) => setIncludeAppendix(e.target.checked)}
                className="h-4 w-4 accent-[#1c1c1e]"
              />
              <span>Kèm phụ lục bằng chứng</span>
            </label>
          ) : (
            <span className="text-[11px] font-medium text-muted-ink">
              Low: báo cáo tổng quan, không kèm phụ lục.
            </span>
          )}
          <span className="ui-pill bg-surface text-slate-ink">{depth.label} · {depth.pdfEstimate}</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex flex-wrap items-center gap-2 text-xs font-medium text-slate-ink">
            Ngôn ngữ báo cáo
            <select className="rounded-lg border border-hairline bg-canvas px-2 py-2 text-ink"
              disabled={exportingPdf} value={choice}
              onChange={e => setChoice(e.target.value as typeof choice)}>
              <option value="auto">Tự động ({languages[detected]})</option>
              {Object.entries(languages).map(([code, label]) => <option key={code} value={code}>{label}</option>)}
            </select>
          </label>
          <button type="button" onClick={handleDownloadJson} className="ui-btn-secondary px-3.5 py-2">
            <Download className="h-3.5 w-3.5" />
            <span>Tải JSON</span>
          </button>
          <button type="button" disabled={exportingPdf} onClick={() => handleExport(true)} className="ui-btn-secondary px-3.5 py-2">
            <Printer className="h-3.5 w-3.5" />
            <span>In trang</span>
          </button>
          <button type="button" onClick={() => handleExport(false)} disabled={exportingPdf} className="ui-btn-primary px-3.5 py-2">
            {exportingPdf ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <FileDown className="h-3.5 w-3.5" />
            )}
            <span>{exportingPdf ? 'Đang tạo PDF...' : 'Tải xuống PDF'}</span>
          </button>
        </div>
      </div>

      {exportError && (
        <div role="alert" className="no-print rounded-card border border-coral-light bg-coral-light/40 px-4 py-3 text-xs text-[#600000]">
          {exportError}
        </div>
      )}

      {/* Executive A4-proportioned Report Sheet */}
      <article
        ref={reportRef}
        className="print-only-container mx-auto max-w-[820px] space-y-7 rounded-card border border-hairline bg-canvas px-7 py-7 text-ink shadow-card"
      >
        {/* Executive Cover Header Band */}
        <header className="rounded-card bg-brand px-7 py-6 text-white" data-pdf-keep>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/15 pb-3 text-[11px] font-medium text-brand-yellow">
            <span>AGENTEE GEOSpot · BÁO CÁO ĐÁNH GIÁ HIỆN DIỆN AI (GEO AUDIT)</span>
            <span className="flex items-center gap-2 font-mono text-white/50">
              <span>
                {depth.label} · {config.repeat_count} lượt/nền tảng
              </span>
              <span aria-hidden="true">·</span>
              <span>Ngày đo: <time translate="no">{measuredLabel}</time></span>
            </span>
          </div>
          <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div className="flex items-start gap-3">
              <BrandMark size={44} />
              <div>
                <h1 className="font-display text-2xl font-bold tracking-tight text-white">
                  {config.brand_name}
                </h1>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-white/60">
                  <span>{config.website_url}</span>
                  <span aria-hidden="true">·</span>
                  <span>{marketLabel(config.market)}</span>
                  {(config.industry_vi || config.industry) && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{friendlyCopy(config.industry_vi || config.industry || '')}</span>
                    </>
                  )}
                  <span aria-hidden="true">·</span>
                  <span>{config.platforms.map((platform) => SHORT_AI_NAME[platform] ?? platform).join(' + ')}</span>
                </div>
              </div>
            </div>
            {scores && (
              <div className="shrink-0 rounded-card border border-white/15 bg-white/10 px-4 py-2 text-right">
                <div className="text-[10px] font-medium text-white/50">
                  ĐIỂM GEO TỔNG
                </div>
                <div className="font-mono text-2xl font-bold tabular-nums text-white">
                  {totalText}
                  <span className="text-xs font-normal text-white/50"> / 100</span>
                </div>
                <div className="mt-0.5 text-[9px] font-medium text-white/60">
                  {config.person_version===2?'Nhân hiệu V2 · 50% / 50%':person?'Nhân hiệu · 5 nhóm chỉ số':<>Khám phá {discoveryText} · Phòng thủ {brandDefenseScore?.toFixed(1) ?? '—'}</>}
                </div>
                {scores && (
                  <div
                    className={`mt-1 inline-flex rounded-full px-2 py-0.5 text-[9px] font-bold ${
                      health?.tone !== 'critical'
                        ? 'bg-brand-yellow text-ink'
                        : 'bg-[#f04438] text-white'
                    }`}
                  >
                    {health?.label ?? 'Chưa đủ dữ liệu'}
                  </div>
                )}
              </div>
            )}
          </div>
          {scores && (
            <p className="mt-3 border-t border-white/15 pt-3 text-[11px] leading-relaxed text-white/80">
              {verdict}
            </p>
          )}
          {scores && missingResponses > 0 && (
            <div className="mt-3 rounded border border-amber-300/40 bg-amber-300/10 px-3 py-2 text-[10px] leading-relaxed text-amber-100">
              <strong>Dữ liệu chưa đầy đủ:</strong> {validResponses}/{totalResponses} câu trả lời
              hợp lệ ({coveragePct}%).
              {lowSamplePlatforms.length > 0 && (
                <>
                  {' '}
                  {lowSamplePlatforms
                    .map(
                      (platform) =>
                        `${SHORT_AI_NAME[platform.scope_key] ?? platform.label} ${platform.sample_count}/${platform.expected_count ?? platform.sample_count}`
                    )
                    .join(', ')}{' '}
                  không đạt ngưỡng mẫu tối thiểu.
                </>
              )}{' '}
              Kết quả chỉ mang tính định hướng.
            </div>
          )}
        </header>

        {person?<PersonDetails audit={audit} report/>:<>
        {/* One-page executive summary */}
        <section className="rounded-card border border-slate-200 bg-slate-50/70 p-4" data-pdf-keep>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2">
            <h2 className="font-display text-sm font-bold text-slate-900">Tóm tắt điều hành 1 trang</h2>
            <span className="rounded-full bg-white px-2.5 py-1 text-[10px] font-semibold text-slate-700">
              {depth.showIab
                ? `IAB ${iabGrade.level === 'Directional' ? 'Định hướng' : 'Khám phá'} · ${iabGrade.uniqueQueries} câu hỏi · ${iabGrade.repeats} lần lặp${
                    iabGrade.selectiveRetry
                      ? ` + lặp thêm ${iabGrade.selectiveRetry.questions} câu`
                      : ''
                  }`
                : `${depth.label} · ${iabGrade.uniqueQueries} câu hỏi · ${iabGrade.repeats} lần lặp`}
            </span>
          </div>
          <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-12">
            <div className="md:col-span-4">
              <div className="flex items-center gap-2">
                <div className="text-[10px] font-semibold uppercase tracking-[0.1em] text-slate-500">
                  Điểm GEO tổng
                </div>
                {health && (
                  <span
                    className={`rounded-full px-2 py-0.5 text-[9px] font-bold ${
                      health.tone === 'critical'
                        ? 'bg-[#f04438] text-white'
                        : 'bg-amber-200 text-amber-950'
                    }`}
                  >
                    {health.label}
                  </span>
                )}
              </div>
              <div className="mt-1 font-mono text-3xl font-bold text-slate-900">
                {totalText}
                <span className="text-xs font-normal text-slate-500"> /100</span>
              </div>
              <div className="mt-2 space-y-1 text-[10px] text-slate-600">
                <div>Hiển thị trên AI (60%) <strong>{validResponses ? scores?.visibility_score.toFixed(1) : '—'}</strong></div>
                <div>Khám phá <strong>{discoveryText}</strong></div>
                <div>Kỹ thuật (40%)  <strong>{technical?.total_score.toFixed(1) ?? '—'}</strong></div>
                <div>
                  Điểm phòng thủ (khách đã biết):{' '}
                  <strong>{brandDefenseScore?.toFixed(1) ?? '—'}</strong>{' '}
                  <span className="text-slate-500">
                    ({scores?.sample_ledger?.branded_question_count ?? 0} câu ·{' '}
                    {scores?.branded_count ?? 0} lượt)
                  </span>
                </div>
                <div>
                  Được nhắc khi chưa biết:{' '}
                  <strong>{scores?.unbranded_mentioned_rate?.toFixed(1) ?? '—'}%</strong>{' '}
                  <span className="text-slate-500">
                    · đã biết {scores?.branded_mentioned_rate?.toFixed(1) ?? '—'}%
                  </span>
                </div>
                <div>
                  Khách chưa biết thương hiệu:{' '}
                  <strong className="text-blue-700">{scores?.unbranded_count ?? 0} lượt</strong>{' '}
                  <span className="text-slate-500">
                    / {scores?.valid_responses_count ?? 0} lượt hợp lệ · mẫu chính
                  </span>
                </div>
              </div>
            </div>
            <div className="md:col-span-4">
              <div className="text-[10px] font-bold uppercase tracking-[0.1em] text-[#b42318]">3 điểm yếu ưu tiên</div>
              <ol className="mt-2 space-y-1.5">
                {onePageWeaknesses.map((item, index) => (
                  <li key={index} className="flex gap-1.5 text-[11px] leading-relaxed text-[#9f1d14]">
                    <span className="font-mono font-bold">{index + 1}.</span>
                    <span>{friendlyCopy(item)}</span>
                  </li>
                ))}
              </ol>
            </div>
            <div className="md:col-span-4">
              <div className="text-[10px] font-bold uppercase tracking-[0.1em] text-brand-dark">3 việc nên làm ngay</div>
              <ol className="mt-2 space-y-1.5">
                {onePageActions.map((item) => (
                  <li key={item.code} className="text-[11px] leading-relaxed text-slate-800">
                    <span className="font-mono text-[10px] font-bold text-brand">{item.code}</span>{' '}
                    {friendlyCopy(item.title)}
                  </li>
                ))}
              </ol>
            </div>
          </div>
        </section>

        {/* Section 1: Per-AI performance */}
        <section className="space-y-3">
          <div data-pdf-keep>
            <h2 className="border-b border-slate-200 pb-2 font-display text-lg font-bold text-slate-900">
              1. Kết quả tổng quan
            </h2>
            <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
              Điểm khám phá và tỷ lệ hiện diện của {config.brand_name} trên từng hệ thống AI. Số
              mẫu là số câu trả lời hợp lệ đã phân tích; nền tảng có mẫu thấp hiển thị N/A.
            </p>
          </div>

          {scores && scores.by_platform.length > 0 && (
            <div className="space-y-2" data-pdf-keep>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                {scores.by_platform.map((p) => {
                  const unavailable = p.status === 'unavailable';
                  const lowCoverage = p.status === 'low_coverage';
                  const noWebSearch =
                    p.sample_count > 0 && (p.web_search_enabled_count ?? 0) === 0;
                  const lowSample = unavailable || lowCoverage || noWebSearch;
                  return (
                  <div key={p.scope_key} className="rounded-md border border-slate-200 bg-slate-50/70 p-3.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-[12px] font-bold text-slate-900">
                          {SHORT_AI_NAME[p.scope_key] ?? p.label}
                        </div>
                        <div className="text-[10px] text-slate-500">
                          {p.sample_count}/{p.expected_count ?? p.sample_count} câu trả lời hợp lệ
                        </div>
                        {lowSample && (
                          <div className="mt-0.5 text-[9px] font-semibold text-amber-700">
                            {unavailable
                              ? 'Thiếu mẫu — không xếp hạng'
                              : lowCoverage
                              ? 'Mẫu thấp — chỉ tham khảo'
                              : 'Không web search — chỉ tham khảo'}
                          </div>
                        )}
                      </div>
                      <div className="text-right">
                        <div className="font-mono text-xl font-bold tabular-nums text-slate-900">
                          {unavailable ? 'N/A' : p.score.toFixed(1)}
                        </div>
                        <div className="text-[9px] font-semibold uppercase tracking-[0.1em] text-slate-500">
                          {unavailable ? `${(p.coverage_pct ?? 0).toFixed(0)}% mẫu` : '/100'}
                        </div>
                      </div>
                    </div>
                    <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                      <div
                        className="h-full rounded-full bg-slate-800"
                        style={{
                          width: `${
                            unavailable || lowCoverage
                              ? 0
                              : Math.min(100, Math.max(0, p.score))
                          }%`,
                        }}
                      />
                    </div>
                    <div className="mt-3 grid grid-cols-4 gap-1 border-t border-slate-200 pt-2 text-center">
                      <div>
                        <div className="text-[8px] uppercase tracking-[0.04em] text-slate-500">
                          Nhắc tới
                        </div>
                        <div className="mt-0.5 font-mono text-[11px] font-semibold text-slate-900">
                          {(p.mentioned_rate ?? 0).toFixed(0)}%
                        </div>
                      </div>
                      <div>
                        <div className="text-[8px] uppercase tracking-[0.04em] text-slate-500">
                          Gợi ý
                        </div>
                        <div className="mt-0.5 font-mono text-[11px] font-semibold text-slate-900">
                          {(p.recommended_rate ?? 0).toFixed(0)}%
                        </div>
                      </div>
                      <div>
                        <div className="text-[8px] uppercase tracking-[0.04em] text-slate-500">
                          Top 3
                        </div>
                        <div className="mt-0.5 font-mono text-[11px] font-semibold text-slate-900">
                          {(p.top3_rate ?? 0).toFixed(0)}%
                        </div>
                      </div>
                      <div>
                        <div className="text-[8px] uppercase tracking-[0.04em] text-slate-500">
                          Đối thủ
                        </div>
                        <div className="mt-0.5 font-mono text-[11px] font-semibold text-slate-900">
                          {(p.replaced_rate ?? 0).toFixed(0)}%
                        </div>
                      </div>
                    </div>
                  </div>
                  );
                })}
              </div>
              <p className="text-[9px] leading-relaxed text-slate-500">
                “Đối thủ” là tỷ lệ câu trả lời AI chọn đối thủ nhưng không nhắc tới thương hiệu của bạn.
              </p>
            </div>
          )}

          <LocalBusinessCard profile={technical?.local_business} report />

          {synthesis && (
            <div className="space-y-3">
              <div className="space-y-3" data-pdf-keep>
                <div className="text-xs font-semibold text-slate-900">1.1. Điểm mạnh & điểm yếu</div>
                <StrengthsWeaknesses
                  strengths={synthesis.strengths}
                  weaknesses={synthesis.weaknesses.length > 0 ? synthesis.weaknesses : synthesis.top_findings}
                  variant="report"
                />
              </div>
              <UnbrandedDiagnosis audit={audit} report />
            </div>
          )}

          {depth.showIab && <IabPanel audit={audit} brand={brand} variant="report" />}

          {synthesis && (
            <div className="space-y-2.5 text-xs leading-relaxed text-slate-700" data-pdf-keep>
              <div className="text-xs font-semibold text-slate-900">{insightNumber}. Nhận định tổng quan</div>
              {synthesis.executive_summary.split('\n\n').map((p, i) => (
                <p key={i}>{friendlyCopy(p)}</p>
              ))}
            </div>
          )}
        </section>

        {/* Section 2: AI Visibility Funnel + Top 3/5/10 */}
        {scores && (
          <section className="space-y-3 print-avoid-break" data-pdf-keep>
            <h2 className="border-b border-slate-200 pb-2 font-display text-lg font-bold text-slate-900">
              {isZeroDiscovery
                ? `${aiVisibilityNumber}. AI tự gợi ý: 0/${unbrandedCount} lượt`
                : `${aiVisibilityNumber}. Điểm khám phá & phễu Top 10 → Top 3 (${discoveryText})`}
            </h2>
            <p className="text-xs text-slate-600">
              {isZeroDiscovery ? (
                <>
                  Khách chưa biết thương hiệu: <strong className="text-blue-700">0/{unbrandedCount} lượt</strong>{' '}
                  được nhắc · <strong className="text-blue-700">{unbrandedRecommendedRate.toFixed(1)}%</strong>{' '}
                  được gợi ý. Khách đã biết (điểm phòng thủ):{' '}
                  <strong className="text-slate-900">{brandDefenseScore?.toFixed(1) ?? '—'}</strong>.
                </>
              ) : (
                <>
                  Khách chưa biết thương hiệu (điểm khám phá):{' '}
                  <strong className="text-blue-700">{discoveryText}</strong> · Khách đã biết
                  (điểm phòng thủ):{' '}
                  <strong className="text-slate-900">{brandDefenseScore?.toFixed(1) ?? '—'}</strong>
                </>
              )}
            </p>
            <p className="text-[10px] leading-relaxed text-slate-500">
              Phễu dưới đây chỉ tính {scores.unbranded_count} câu trả lời thuộc câu hỏi không chứa
              tên thương hiệu.
            </p>

            <div className="grid grid-cols-1 gap-x-6 sm:grid-cols-2">
              {funnelRows.map((item) => (
                <div
                  key={item.label}
                  className="flex items-center justify-between gap-4 border-b border-slate-100 py-2"
                >
                  <div>
                    <div className="text-[11px] font-semibold text-slate-900">{item.label}</div>
                    <div className="mt-0.5 text-[9px] leading-relaxed text-slate-500">
                      {item.desc}
                    </div>
                  </div>
                  <div
                    className={`shrink-0 font-mono text-sm font-bold ${
                      item.danger ? 'text-red-700' : 'text-slate-900'
                    }`}
                  >
                    {item.value.toFixed(1)}%
                  </div>
                </div>
              ))}
            </div>

            {depth.showCategoryTable && (
              <div className="space-y-2">
                <div className="text-xs font-semibold text-slate-900">Điểm theo nhóm nhu cầu</div>
                <div className="grid grid-cols-1 gap-x-6 sm:grid-cols-2">
                  {scores.by_category.map((category) => {
                    const branded =
                      category.scope_key === 'brand' || category.scope_key === 'comparison';
                    return (
                      <div key={category.scope_key} className="py-1.5">
                        <div className="mb-1 flex items-center justify-between gap-2 text-[11px]">
                          <span className="font-medium text-slate-800">
                            {category.label}{' '}
                            <span className="text-slate-500">
                              · {branded ? 'Đã biết thương hiệu' : 'Chưa biết thương hiệu'}
                            </span>
                          </span>
                          <span className="font-mono font-semibold text-slate-900">
                            {category.score.toFixed(1)}
                          </span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                          <div
                            className={`h-full rounded-full ${
                              branded ? 'bg-slate-800' : 'bg-emerald-600'
                            }`}
                            style={{
                              width: `${Math.min(100, Math.max(0, category.score))}%`,
                            }}
                          />
                        </div>
                        <div className="mt-0.5 text-[9px] text-slate-500">
                          {category.sample_count} câu trả lời
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </section>
        )}

        {depth.showQuestionGroupAnalysis && categoryInsights.length > 0 && (
          <section className="space-y-3">
            <h2 className="border-b border-slate-200 pb-2 font-display text-lg font-bold text-slate-900">
              {aiVisibilityNumber}.1. Phân tích theo nhóm câu hỏi & mục đích tìm kiếm
            </h2>
            <p className="text-[11px] leading-relaxed text-slate-500">
              High theo dõi sâu hơn theo từng nhóm nhu cầu: mức nhắc tới, Top 3, đối thủ nổi bật và nguồn AI đang trích dẫn. Số liệu dùng mẫu tính điểm chính, không gồm lượt lặp xác minh.
            </p>
            <table className="w-full border-collapse border border-slate-200 text-left text-[11px]">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-100/80 text-slate-700">
                  <th className="px-2.5 py-2 font-semibold">Nhóm câu hỏi</th>
                  <th className="px-2 py-2 text-right font-semibold">Câu trả lời</th>
                  <th className="px-2 py-2 text-right font-semibold">Điểm</th>
                  <th className="px-2 py-2 text-right font-semibold">Nhắc tới</th>
                  <th className="px-2 py-2 text-right font-semibold">Top 3</th>
                  <th className="px-2.5 py-2 font-semibold">Đối thủ nổi bật</th>
                  <th className="px-2.5 py-2 font-semibold">Nguồn chính</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {categoryInsights.map((item) => (
                  <tr key={item.category} className="align-top">
                    <td className="px-2.5 py-2 font-semibold text-slate-900">{item.label}</td>
                    <td className="px-2 py-2 text-right font-mono">
                      {item.sample}
                      <div className="text-[9px] font-normal text-slate-500">
                        {item.questionCount} câu hỏi
                      </div>
                    </td>
                    <td className="px-2 py-2 text-right font-mono font-semibold">
                      {item.score !== null ? item.score.toFixed(1) : '—'}
                    </td>
                    <td className="px-2 py-2 text-right font-mono">{item.mentionedRate.toFixed(1)}%</td>
                    <td className="px-2 py-2 text-right font-mono">{item.top3Rate.toFixed(1)}%</td>
                    <td className="px-2.5 py-2 text-slate-700">
                      {item.topCompetitors.length > 0 ? item.topCompetitors.join(', ') : '—'}
                    </td>
                    <td className="px-2.5 py-2 font-mono text-[10px] text-slate-600">
                      {item.topSources.length > 0 ? item.topSources.join(', ') : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}

        {/* Section 3: Technical Readiness D1-D6 */}
        {technical && hasTechnicalSection && (
          <section className="space-y-3">
            <div className="space-y-3" data-pdf-keep>
              <h2 className="border-b border-slate-200 pb-2 font-display text-lg font-bold text-slate-900">
                {technicalNumber}. Điểm kỹ thuật AI ({technical.total_score.toFixed(1)}/100)
              </h2>
              <svg
              viewBox="0 0 640 176"
              className="w-full rounded border border-slate-200 bg-slate-50/50 p-2"
              role="img"
              aria-label="Biểu đồ điểm kỹ thuật 6 nhóm D1 đến D6"
            >
              {technical.dimensions.map((d, idx) => {
                const y = 10 + idx * 27;
                const barWidth = Math.max(4, (d.percentage / 100) * 340);
                return (
                  <g key={d.code}>
                    <text x="8" y={y + 13} fontSize="11" fill="#334155" fontFamily="sans-serif">
                      {d.code} · {technicalDimensionShortLabel(d.code, d.name)}
                    </text>
                    <rect x="220" y={y + 2} width="340" height="13" rx="2" fill="#e2e8f0" />
                    <rect
                      x="220"
                      y={y + 2}
                      width={barWidth}
                      height="13"
                      rx="2"
                      fill={
                        d.percentage >= 70 ? '#059669' : d.percentage >= 45 ? '#1d4ed8' : '#d97706'
                      }
                    />
                    <text
                      x="570"
                      y={y + 13}
                      fontSize="11"
                      fontWeight="600"
                      fill="#0f172a"
                      fontFamily="monospace"
                    >
                      {d.score}/{d.max_score}
                    </text>
                  </g>
                );
              })}
              </svg>
            </div>

            {depth.showTechnicalChecks && (
            <table className="w-full border-collapse border border-slate-200 text-left text-[11px]">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-100/80 text-slate-700">
                  <th className="px-2.5 py-2 font-semibold">Mã</th>
                  <th className="px-2.5 py-2 font-semibold">Tiêu chí kiểm tra</th>
                  <th className="px-2.5 py-2 font-semibold">Trạng thái</th>
                  <th className="px-2.5 py-2 text-right font-semibold">Điểm</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {technical.checks.map((c) => (
                  <tr key={c.id}>
                    <td className="px-2.5 py-1.5 font-mono font-semibold text-slate-700">{c.id}</td>
                    <td className="px-2.5 py-1.5">
                      <div className="font-medium text-slate-900">{plainTechReason(c)}</div>
                      {c.evidence_excerpt && (
                        <div className="text-[10px] text-slate-600">
                          {friendlyCopy(c.evidence_excerpt)}
                        </div>
                      )}
                    </td>
                    <td className="px-2.5 py-1.5 whitespace-nowrap font-semibold">
                      <span
                        className={
                          c.result === 'pass'
                            ? 'text-emerald-700'
                            : c.result === 'partial'
                            ? 'text-amber-700'
                            : 'text-red-700'
                        }
                      >
                        {c.result === 'pass'
                          ? 'Đạt'
                          : c.result === 'partial'
                          ? 'Một phần'
                          : 'Chưa đạt'}
                      </span>
                    </td>
                    <td className="px-2.5 py-1.5 text-right font-mono tabular-nums">
                      {c.score}/{c.max_score}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            )}
          </section>
        )}

        {/* Section 4: Brand vs Competitors */}
        {scores && (
          <section className="space-y-3">
            <div className="space-y-3" data-pdf-keep>
            <h2 className="border-b border-slate-200 pb-2 font-display text-lg font-bold text-slate-900">
              {competitorNumber}. So sánh Thương hiệu & Đối thủ
            </h2>
            <table className="w-full border-collapse border border-slate-200 text-left text-[11px]">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-100/80 text-slate-700">
                  <th className="px-2.5 py-1.5 font-semibold">Thương hiệu / Đối thủ</th>
                  <th className="px-2 py-1.5 text-right font-semibold">Được nhắc tới</th>
                  <th className="px-2 py-1.5 text-right font-semibold">Được gợi ý</th>
                  <th className="px-2 py-1.5 text-right font-semibold">Khi không được chọn</th>
                  <th className="px-2 py-1.5 text-right font-semibold">Vị trí TB</th>
                  <th className="px-2.5 py-1.5 text-right font-semibold">Tỷ lệ nhắc / thị phần</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {visibleCompetitors.map((comp) => (
                  <tr
                    key={comp.normalized_key}
                    className={comp.is_self ? 'bg-blue-50/80 font-semibold' : ''}
                  >
                    <td className="px-2.5 py-1.5 font-medium text-slate-900">
                      {comp.name}
                      {comp.is_self ? ' (Thương hiệu của bạn)' : ''}
                    </td>
                    <td className="px-2 py-1.5 text-right font-mono">{comp.mentions}</td>
                    <td className="px-2 py-1.5 text-right font-mono">{comp.recommendations}</td>
                    <td className="px-2 py-1.5 text-right font-mono">
                      {comp.is_self ? '—' : `${(comp.win_rate ?? 0).toFixed(1)}%`}
                    </td>
                    <td className="px-2 py-1.5 text-right font-mono">
                      {comp.avg_position !== null ? `#${comp.avg_position.toFixed(1)}` : '—'}
                    </td>
                    <td className="px-2.5 py-1.5 text-right">
                      <div className="font-mono">{(comp.mention_coverage ?? 0).toFixed(1)}%</div>
                      <div className="ml-auto mt-0.5 font-mono text-[9px] text-slate-500">
                        thị phần {comp.share_of_mentions.toFixed(1)}%
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="text-[9px] leading-relaxed text-slate-500">
              “Tỷ lệ nhắc” = số câu trả lời có nhắc thương hiệu / tổng câu trả lời hợp lệ.
              “Thị phần nhắc” = lượt nhắc của thương hiệu / tổng lượt nhắc của tất cả thương hiệu;
              đây không phải tỷ lệ được nhắc. “Khi không được chọn” = đối thủ xuất hiện khi{' '}
              {config.brand_name} không được gợi ý hoặc không vào Top 3.
            </p>
            </div>

            {depth.showCompetitorAttributes && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-[11px]" data-pdf-keep>
              <div className="rounded border border-slate-200 p-3">
                <div className="font-semibold text-emerald-700">Thuộc tính AI ghi nhận tích cực</div>
                <div className="mt-1 text-slate-700">
                  {scores.positive_attributes.length > 0
                    ? scores.positive_attributes.map((a) => `${friendlyCopy(a.text_vi ?? a.text)} (${a.count})`).join(' · ')
                    : 'Chưa đủ dữ liệu thuộc tính.'}
                </div>
              </div>
              <div className="rounded border border-slate-200 p-3">
                <div className="font-semibold text-red-700">Điểm hạn chế AI nêu ra</div>
                <div className="mt-1 text-slate-700">
                  {scores.negative_attributes.length > 0
                    ? scores.negative_attributes.map((a) => `${friendlyCopy(a.text_vi ?? a.text)} (${a.count})`).join(' · ')
                    : 'Chưa ghi nhận phản hồi tiêu cực.'}
                </div>
              </div>
            </div>
            )}
            <CompetitorAnalysisCard
              scores={scores}
              analysis={synthesis?.competitor_analysis}
              variant="report"
              compact={audit.config.audit_level === 'low'}
            />
          </section>
        )}

        {/* Section 5: Action Plan */}
        {synthesis && (
          <section className="space-y-3" data-pdf-break-before>
            <h2
              className="border-b border-slate-200 pb-2 font-display text-lg font-bold text-slate-900"
              data-pdf-keep
            >
              {actionNumber}. Kế hoạch hành động ưu tiên
            </h2>
            <p className="text-[10px] text-slate-500">
              Ưu tiên Cao → Thấp · Effort S (nhanh) / M (vừa) / L (lớn)
            </p>
            <table className="w-full border-collapse border border-slate-200 text-left text-[11px]">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-100/80 text-slate-700">
                  <th className="px-2.5 py-2 font-semibold">Mã</th>
                  <th className="px-2.5 py-2 font-semibold">Việc cần làm</th>
                  <th className="px-2 py-2 font-semibold">Ưu tiên</th>
                  <th className="px-2.5 py-2 text-right font-semibold">Effort</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {visibleActions.map((item) => (
                  <tr key={item.code} className="align-top">
                    <td className="whitespace-nowrap px-2.5 py-2 font-mono font-semibold text-slate-700">
                      {item.code}
                    </td>
                    <td className="px-2.5 py-2">
                      <div className="font-semibold text-slate-900">{friendlyCopy(item.title)}</div>
                      {item.description.trim() !== item.title.trim() && (
                        <div className="mt-0.5 text-slate-700">
                          {friendlyCopy(item.description)}
                        </div>
                      )}
                      {item.rationale && (
                        <div className="mt-1 text-[10px] text-slate-500">
                          <span className="font-semibold text-slate-600">Vì sao ưu tiên: </span>
                          {friendlyCopy(item.rationale)}
                        </div>
                      )}
                      {item.evidence_ref && (
                        <div className="mt-0.5 break-all font-mono text-[9px] text-slate-500">
                          Bằng chứng: {friendlyCopy(item.evidence_ref)}
                        </div>
                      )}
                    </td>
                    <td className="px-2 py-2 whitespace-nowrap text-center">
                      <span
                        className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                          item.priority === 'high'
                            ? 'border-red-200 bg-red-50 text-red-700'
                            : item.priority === 'medium'
                            ? 'border-amber-200 bg-amber-50 text-amber-700'
                            : 'border-slate-200 bg-slate-100 text-slate-600'
                        }`}
                      >
                        {item.priority === 'high'
                          ? 'Cao'
                          : item.priority === 'medium'
                          ? 'TB'
                          : 'Thấp'}
                      </span>
                    </td>
                    <td className="px-2.5 py-2 text-right">
                      <span className="inline-flex rounded-full bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-700">
                        {item.effort}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}

        {/* Section 6: Methodology */}
        {depth.showMethodology && (
        <section className="space-y-1.5 border-t border-slate-200 pt-4 text-[11px] text-slate-600">
          <h2 className="font-display text-sm font-bold text-slate-900" data-pdf-keep>
            {methodologyNumber}. Phương pháp, mẫu số & Giới hạn đo lường
          </h2>
          <p>
            Bộ câu hỏi gồm {ledger?.question_count ?? audit.questions.filter((q) => q.approved).length}{' '}
            câu thực chạy qua 5 nhóm, lặp {config.repeat_count} lần trên {config.platforms.length}{' '}
            nền tảng AI
            {iabGrade.selectiveRetry
              ? `, riêng ${iabGrade.selectiveRetry.questions} câu trọng yếu lặp thêm ${iabGrade.selectiveRetry.runs} lần`
              : ''}
            . Trong đó {ledger?.unbranded_question_count ?? 0} câu chưa chứa tên thương hiệu và{' '}
            {ledger?.branded_question_count ?? 0} câu có tên thương hiệu.
          </p>

          <table className="w-full border-collapse border border-slate-200 text-left text-[10px]">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-100/80 text-slate-700">
                <th className="px-2 py-1.5 font-semibold">Sổ mẫu</th>
                <th className="px-2 py-1.5 text-right font-semibold">Số lượt</th>
                <th className="px-2 py-1.5 font-semibold">Cách tính</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {[
                ['Lượt cơ sở dự kiến', ledger?.expected_responses ?? 0, 'Câu hỏi thực chạy × số lần lặp × số nền tảng'],
                ['Đã thu thập', ledger?.collected_responses ?? 0, 'Có bản ghi thành công hoặc lỗi'],
                ['Hợp lệ vào mẫu số', ledger?.valid_responses ?? validResponses, 'Thành công, đã phân tích, khớp câu hỏi'],
                ['Bị loại khỏi mẫu số', ledger?.excluded_responses ?? missingResponses, 'Lỗi + chưa thu thập + không khớp câu hỏi'],
                ['Lượt lặp xác minh', ledger?.retry_responses ?? 0, 'Chạy thêm, không cộng vào mẫu tính điểm'],
                ['Câu phủ định bị loại', ledger?.negative_mention_count ?? 0, 'Vẫn nằm trong mẫu nhưng không tính là được nhắc'],
              ].map(([label, value, note]) => (
                <tr key={String(label)}>
                  <td className="px-2 py-1.5 font-medium text-slate-900">{label}</td>
                  <td className="px-2 py-1.5 text-right font-mono">{value}</td>
                  <td className="px-2 py-1.5 text-slate-600">{note}</td>
                </tr>
              ))}
            </tbody>
          </table>

          {ledger && ledger.exclusion_reasons.length > 0 && (
            <p>
              <strong>Lý do loại:</strong>{' '}
              {ledger.exclusion_reasons
                .map((reason) => `${reason.label} (${reason.count})`)
                .join(' · ')}
              .
            </p>
          )}

          {ledger && ledger.platforms.length > 0 && (
            <table className="w-full border-collapse border border-slate-200 text-left text-[10px]">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-100/80 text-slate-700">
                  <th className="px-2 py-1.5 font-semibold">Nền tảng</th>
                  <th className="px-2 py-1.5 text-right font-semibold">Dự kiến</th>
                  <th className="px-2 py-1.5 text-right font-semibold">Hợp lệ</th>
                  <th className="px-2 py-1.5 text-right font-semibold">Phủ mẫu</th>
                  <th className="px-2 py-1.5 font-semibold">Mô hình · tìm kiếm web</th>
                  <th className="px-2 py-1.5 font-semibold">Lỗi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {ledger.platforms.map((platform) => (
                  <tr key={platform.platform}>
                    <td className="px-2 py-1.5 font-medium text-slate-900">
                      {SHORT_AI_NAME[platform.platform] ?? platform.platform}
                      {platform.status === 'unavailable' ? ' · N/A' : platform.status === 'low_coverage' ? ' · mẫu thấp' : ''}
                    </td>
                    <td className="px-2 py-1.5 text-right font-mono">{platform.expected_count}</td>
                    <td className="px-2 py-1.5 text-right font-mono">{platform.valid_count}</td>
                    <td className="px-2 py-1.5 text-right font-mono">{platform.coverage_pct.toFixed(0)}%</td>
                    <td className="px-2 py-1.5 text-slate-600">
                      {platform.models.join(', ') || '—'} · bật{' '}
                      {platform.web_search_enabled_count}/{platform.collected_count} · dùng{' '}
                      {platform.web_search_used_count}/{platform.collected_count}
                      {platform.web_search_unknown_count > 0
                        ? ` · không rõ ${platform.web_search_unknown_count}`
                        : ''}
                    </td>
                    <td className="px-2 py-1.5 text-slate-600">
                      {platform.failure_reasons.length > 0 ? platform.failure_reasons.join(', ') : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          <p>
            <strong>Công thức điểm:</strong> {SCORING_RULES.answerScore} {SCORING_RULES.visibilityScore}{' '}
            {SCORING_RULES.discoveryScore} {SCORING_RULES.brandDefenseScore} {geoFormula}.
          </p>
          <p>
            <strong>Chỉ số:</strong> {SCORING_RULES.mentionedRate} {SCORING_RULES.recommendedRate}{' '}
            {SCORING_RULES.shareOfMentions} {SCORING_RULES.confidenceInterval}
          </p>
          <p>
            <strong>Chuẩn đo:</strong> khung IAB 4 lớp Hiện diện → Nổi bật → Mô tả → Thuyết phục. Mức
            đo hiện tại: <strong>{iabGrade.level === 'Directional' ? 'Định hướng' : 'Khám phá'}</strong>{' '}
            ({iabGrade.uniqueQueries} câu hỏi · {iabGrade.repeats} lần lặp · {iabGrade.intents} nhóm nhu cầu ·{' '}
            {iabGrade.platforms} nền tảng).
          </p>
          <p>
            <strong>Đã đo:</strong> tỷ lệ được nhắc, tỷ lệ trích dẫn website, thị phần nhắc, vị trí, Top
            3/5/10, sắc thái và mức gợi ý. <strong>Chưa đo:</strong> tỷ lệ ảo giác, tỷ lệ sai thông tin,
            tỷ lệ click sau trích dẫn — cần kiểm tra thủ công và dữ liệu analytics.
          </p>
          <p>
            <strong>Lưu ý:</strong> Kết quả thu thập qua API kèm tìm kiếm web phản ánh độ hiện diện tại
            thời điểm đo, có thể dao động so với giao diện trò chuyện cá nhân hóa. Câu trả lời gốc, mô
            hình, thời điểm và trạng thái tìm kiếm web được lưu cho từng lượt trong tab Bằng chứng và
            file JSON. Điểm khám phá và điểm phòng thủ thể hiện kết quả khi câu hỏi không nêu và có nêu tên thương hiệu.
          </p>
        </section>
        )}

        </>}
        {/* Condensed Executive Appendix */}
        {showAppendix && groupedAppendix.length > 0 && (
          <section className="space-y-3 border-t border-slate-200 pt-5">
            <div data-pdf-keep>
              <h2 className="font-display text-lg font-bold text-slate-900">
                Phụ lục: {depth.appendix === 'full' ? 'Bằng chứng & Nguồn trích dẫn đầy đủ' : 'Tóm tắt Bằng chứng & Nguồn trích dẫn'}
              </h2>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Tổng hợp theo từng câu hỏi ({groupedAppendix.length} câu), trích nguồn chính và phát hiện trọng tâm.
                Nội dung hiển thị bằng tiếng Việt; bản gốc được lưu trong JSON và mục Bằng chứng để bảo toàn dữ liệu.
              </p>
            </div>

            <table className="w-full border-collapse border border-slate-200 text-left text-[11px]">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-100/80 text-slate-700">
                  <th className="px-2 py-2 font-semibold">#</th>
                  <th className="px-2.5 py-2 font-semibold">Câu hỏi & Nhóm</th>
                  <th className="px-2.5 py-2 font-semibold">Kết quả theo AI</th>
                  <th className="px-2.5 py-2 font-semibold">Bằng chứng & Nguồn chính</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {groupedAppendix.map((group, idx) => {
                  // Collapse repeat runs per platform into most informative status
                  const byAiSummary = Array.from(
                    group.items.reduce((acc, item) => {
                      const prev = acc.get(item.platform);
                      if (!prev || (item.analysis?.brand_mentioned && !prev.analysis?.brand_mentioned)) {
                        acc.set(item.platform, item);
                      }
                      return acc;
                    }, new Map<string, AIResponseRecord>())
                  ).map(([plat, item]) => {
                    const label = SHORT_AI_NAME[plat] ?? plat;
                    const lvl = item.analysis
                      ? VISIBILITY_LEVEL_LABELS[item.analysis.visibility_level]
                      : 'Chưa phân loại';
                    const pos =
                      item.analysis?.brand_position != null
                        ? ` (#${item.analysis.brand_position})`
                        : '';
                    return `${label}: ${lvl}${pos}`;
                  });

                  const { quote: rawSummaryQuote, topSuggested } = buildAppendixEvidenceSummary(
                    language === 'vi' ? group.items : group.items.map(item => ({
                      ...item,
                      analysis: item.analysis && { ...item.analysis, evidence_quote_vi: undefined },
                    })),
                    config.brand_name,
                    [...config.brand_aliases, ...(config.owned_products ?? [])]
                  );
                  const shortQuote = cleanShortQuote(
                    rawSummaryQuote,
                    depth.appendix === 'full' ? 180 : 90
                  );

                  // Full appendix keeps more source domains and longer quotes;
                  // Medium summary stays compact.
                  const topDomains = Array.from(
                    new Set(
                      group.items
                        .flatMap((r) =>
                          r.citations
                            .filter((c) => c.is_alive !== false)
                            .map((c) => c.domain)
                        )
                        .filter(Boolean)
                    )
                  ).slice(0, depth.appendix === 'full' ? 5 : 2);

                  return (
                    <tr key={group.questionId} className="align-top">
                      <td className="px-2 py-1.5 font-mono text-slate-500">{idx + 1}</td>
                      <td className="px-2.5 py-1.5">
                        <div className="font-medium text-slate-900">
                          {group.question?.text_vi ?? group.question?.text ?? group.questionId}
                        </div>
                        {group.question && (
                          <div className="mt-0.5 text-[9px] leading-relaxed text-slate-400">
                            {CATEGORY_LABELS[group.question.category]}
                          </div>
                        )}
                      </td>
                      <td className="px-2.5 py-1.5 text-slate-700">
                        {byAiSummary.join(' · ')}
                      </td>
                      <td className="px-2.5 py-1.5 text-slate-700">
                        {shortQuote ? (
                          <div translate="no">&ldquo;{shortQuote}&rdquo;</div>
                        ) : topSuggested.length > 0 ? (
                          <div>
                            <span className="font-medium text-slate-800">AI gợi ý:</span>{' '}
                            {topSuggested.join(', ')}
                          </div>
                        ) : (
                          <div>—</div>
                        )}
                        {shortQuote && topSuggested.length > 0 && (
                          <div className="mt-0.5 text-[10px] text-slate-600">
                            Top gợi ý: {topSuggested.slice(0, 3).join(', ')}
                          </div>
                        )}
                        {topDomains.length > 0 && (
                          <div className="mt-0.5 font-mono text-[10px] text-slate-500">
                            Nguồn: <span translate="no">{topDomains.join(', ')}</span>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>
        )}
      </article>

      {exportProgress && (
        <div
          className="no-print fixed inset-0 z-[70] flex items-center justify-center bg-ink/40 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Đang chuẩn bị báo cáo"
        >
          <div className="w-full max-w-sm rounded-feature bg-canvas p-6 shadow-modal">
            <div className="flex items-center gap-2 font-display text-base font-semibold text-ink">
              <Loader2 className="h-4 w-4 animate-spin text-brand" />
              Đang chuẩn bị báo cáo
            </div>
            <p className="mt-2 text-xs text-slate-ink">{exportProgress.step}</p>
            <div className="mt-4 h-2 w-full overflow-hidden rounded-pill bg-hairline-soft">
              <div
                className="h-full rounded-pill bg-brand transition-all duration-200"
                style={{ width: `${Math.max(4, Math.round(exportProgress.pct * 100))}%` }}
              />
            </div>
            <div className="mt-1.5 text-right font-mono text-[10px] text-muted-ink">
              {Math.round(exportProgress.pct * 100)}%
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
