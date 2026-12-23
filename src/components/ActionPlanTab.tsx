import { useState } from 'react';
import { ArrowUpRight, Download, RefreshCw } from 'lucide-react';
import {
  ACTION_CATEGORY_LABEL,
  ACTION_PRIORITY_LABEL,
  buildActionPlanMarkdown,
} from '../lib/actionPlanMarkdown';
import { friendlyCopy } from '../lib/copy';
import { getReportDepthForConfig } from '../lib/reportDepth';
import type { ActionPlanItem, AuditRun } from '../types/audit';

interface ActionPlanTabProps {
  audit: AuditRun;
  toggle?:(code:string,done:boolean)=>void;
  onResynthesize: () => Promise<void>;
  busyAction: string | null;
}

const PRIORITY_TONE: Record<ActionPlanItem['priority'], string> = {
  high: 'bg-coral-light text-[#600000]',
  medium: 'bg-yellow-light text-[#746019]',
  low: 'bg-surface text-slate-ink',
};

const CATEGORY_TONE: Record<ActionPlanItem['category'], string> = {
  technical: 'bg-teal-light text-slate-ink',
  content: 'bg-lavender text-brand-dark',
  brand: 'bg-rose-light text-[#600000]',
};

export function ActionPlanTab({
  audit,
  toggle,
  onResynthesize,
  busyAction,
}: ActionPlanTabProps) {
  const [catFilter, setCatFilter] = useState<'ALL' | ActionPlanItem['category']>('ALL');
  const synthesis = audit.synthesis;
  const depth = getReportDepthForConfig(audit.config);

  if (!synthesis) {
    return (
      <div className="ui-feature-card py-12 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-[14px] bg-yellow-light text-ink">
          <ArrowUpRight className="h-5 w-5" />
        </div>
        <h3 className="mt-4 font-display text-xl font-semibold text-ink">Chưa có kế hoạch hành động</h3>
        <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-slate-ink">
          Hoàn tất thu thập & chấm điểm để hệ thống tổng hợp gợi ý ưu tiên từ số liệu thực tế.
        </p>
        {audit.scores && (
          <button type="button" onClick={onResynthesize} disabled={busyAction !== null} className="ui-btn-primary mt-5">
            <RefreshCw className="h-4 w-4" />
            <span>Tổng hợp kế hoạch hành động ngay</span>
          </button>
        )}
      </div>
    );
  }

  const visiblePlan = toggle?synthesis.action_plan:synthesis.action_plan.slice(0, depth.recommendationLimit);
  const items = visiblePlan.filter((item) =>
    catFilter === 'ALL' ? true : item.category === catFilter
  );

  const downloadMarkdown = () => {
    const markdown = buildActionPlanMarkdown(audit, synthesis);
    const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const slug = audit.config.brand_name
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'website';
    const link = document.createElement('a');
    link.href = url;
    link.download = `geospot-ke-hoach-${slug}.md`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className="space-y-5">
      <div className="ui-feature-card">
        <div className="flex flex-col gap-3 border-b border-hairline-soft pb-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <span className="ui-label">Chiến lược & thực thi</span>
            <h2 className="mt-1 font-display text-xl font-semibold tracking-tight text-ink">
              Kế hoạch hành động
            </h2>
            <p className="mt-1 max-w-xl text-xs leading-relaxed text-slate-ink">
              {toggle?'Kế hoạch 30 / 60 / 90 ngày · '+(audit.completed_actions?.length??0)+'/'+visiblePlan.length+' việc đã hoàn thành':<>Mỗi việc làm đều gắn với số liệu và vấn đề kỹ thuật đã phát hiện.
              {' '}
              <span className="font-semibold text-ink">{depth.label}</span> hiển thị tối đa{' '}
              {depth.recommendationLimit === Number.MAX_SAFE_INTEGER
                ? 'toàn bộ'
                : `${depth.recommendationLimit} đầu việc`}
              .</>}
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <button type="button" onClick={downloadMarkdown} className="ui-btn-secondary">
              <Download className="h-3.5 w-3.5" />
              <span>Tải Markdown cho AI</span>
            </button>
            {!toggle&&<button type="button" onClick={onResynthesize} disabled={busyAction !== null} className="ui-btn-secondary">
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Tổng hợp lại</span>
            </button>}
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 lg:grid-cols-2">
          <div className="rounded-card bg-teal-light p-4">
            <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.1em] text-slate-ink">
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-canvas/70">+</span>
              Điểm mạnh cần duy trì
            </div>
            <ul className="mt-3 space-y-2 text-[13px] leading-relaxed text-ink">
              {toggle&&!synthesis.strengths.length&&<li>Chưa ghi nhận chỉ số đạt ngưỡng 75 điểm.</li>}
              {synthesis.strengths.map((strength, index) => (
                <li key={index} className="flex gap-2">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-success" />
                  <span>{friendlyCopy(strength)}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="rounded-card bg-coral-light p-4">
            <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.1em] text-[#600000]">
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-canvas/70">−</span>
              Điểm yếu trọng tâm
            </div>
            <ul className="mt-3 space-y-2 text-[13px] leading-relaxed text-[#3d0000]">
              {toggle&&!synthesis.weaknesses.length&&<li>Chưa ghi nhận chỉ số dưới ngưỡng 75 điểm.</li>}
              {synthesis.weaknesses.map((weakness, index) => (
                <li key={index} className="flex gap-2">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#c71515]" />
                  <span>{friendlyCopy(weakness)}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex w-fit items-center gap-1 rounded-pill border border-hairline bg-canvas p-1">
          {(['ALL', 'technical', 'content', 'brand'] as const).filter(category=>!toggle||category==='ALL'||visiblePlan.some(item=>item.category===category)).map((category) => (
            <button
              key={category}
              type="button"
              aria-pressed={catFilter === category}
              onClick={() => setCatFilter(category)}
              className={`ui-tab ${catFilter === category ? 'ui-tab-active' : ''}`}
            >
              {category === 'ALL' ? `Tất cả (${visiblePlan.length})` : ACTION_CATEGORY_LABEL[category]}
            </button>
          ))}
        </div>
        <span className="ui-pill bg-surface text-slate-ink">{items.length} việc cần làm</span>
      </div>

      <div className="grid grid-cols-1 gap-3">
        {items.map((item) => (
          <div key={item.code} className="ui-card p-5 transition-colors hover:border-hairline">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex min-w-0 items-start gap-3">
                <span className="inline-flex min-h-8 shrink-0 items-center rounded-pill bg-brand px-2.5 font-mono text-[10px] font-bold text-white">
                  {item.code}
                </span>
                <div className="min-w-0">
                  <h3 className="break-words font-display text-[15px] font-semibold leading-snug text-ink">{friendlyCopy(item.title)}</h3>
                  <p className="mt-1 break-words text-[13px] leading-relaxed text-slate-ink">{friendlyCopy(item.description)}</p>
                </div>
              </div>
              <div className="flex min-w-0 max-w-full flex-wrap items-center gap-1.5">
                {toggle&&<label className="ui-pill bg-teal-light"><input type="checkbox" disabled={!!busyAction} checked={!!audit.completed_actions?.includes(item.code)} onChange={e=>toggle(item.code,e.target.checked)}/> Hoàn thành · Ngày {30*(1+Math.floor(visiblePlan.indexOf(item)/2))}</label>}
                <span className={`ui-pill ${CATEGORY_TONE[item.category]}`}>{ACTION_CATEGORY_LABEL[item.category]}</span>
                <span className={`ui-pill ${PRIORITY_TONE[item.priority]}`}>{ACTION_PRIORITY_LABEL[item.priority]}</span>
                <span className="ui-pill bg-surface text-slate-ink">Effort {item.effort}</span>
              </div>
            </div>
            <div className="mt-3 rounded-card bg-surface px-3.5 py-2.5 text-[11px] leading-relaxed text-slate-ink">
              <div>
                <span className="font-semibold text-ink">Vì sao ưu tiên: </span>
                {friendlyCopy(item.rationale)}
              </div>
              {item.evidence_ref ? (
                <div className="mt-1 break-all font-mono text-[10px] text-muted-ink">
                  Bằng chứng: {friendlyCopy(item.evidence_ref)}
                </div>
              ) : null}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
