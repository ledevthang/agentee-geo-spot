import { useState } from 'react';
import { AlertTriangle, CheckCircle2, ExternalLink, RefreshCw, XCircle } from 'lucide-react';
import { friendlyCopy, technicalDimensionLabel } from '../lib/copy';
import { businessTypeLabel } from '../lib/businessType';
import type { AuditRun, TechCheckResult, TechDimensionCode } from '../types/audit';

interface TechnicalTabProps {
  audit: AuditRun;
  onRecrawl: () => void;
  busyAction: string | null;
}

const RESULT_LABELS: Record<TechCheckResult, string> = {
  pass: 'Đạt',
  partial: 'Một phần',
  fail: 'Chưa đạt',
  na: 'Không áp dụng',
};

const RESULT_TONE: Record<TechCheckResult, string> = {
  pass: 'bg-success/10 text-success',
  partial: 'bg-yellow-light text-[#746019]',
  fail: 'bg-coral-light text-[#600000]',
  na: 'bg-surface text-muted-ink',
};

export function TechnicalTab({ audit, onRecrawl, busyAction }: TechnicalTabProps) {
  const [dimFilter, setDimFilter] = useState<'ALL' | TechDimensionCode>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | TechCheckResult>('ALL');

  const tech = audit.technical;
  if (!tech) {
    return (
      <div className="ui-feature-card py-12 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-[14px] bg-teal-light text-ink">
          <RefreshCw className="h-5 w-5" />
        </div>
        <h3 className="mt-4 font-display text-xl font-semibold text-ink">
          Chưa có kết quả crawl kỹ thuật
        </h3>
        <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-slate-ink">
          Chạy crawl website để chấm điểm D1–D6 và xem bằng chứng.
        </p>
        <button type="button" onClick={onRecrawl} disabled={busyAction !== null || (audit.config.person_version===3 && (!audit.config.person_profile?.confirmed || audit.status==='crawling'))} className="ui-btn-primary mt-5">
          <RefreshCw className="h-4 w-4" />
          <span>Chạy Crawl kỹ thuật</span>
        </button>
      </div>
    );
  }

  const filteredChecks = tech.checks.filter((c) => {
    if (dimFilter !== 'ALL' && c.dimension !== dimFilter) return false;
    if (statusFilter !== 'ALL' && c.result !== statusFilter) return false;
    return true;
  });

  return (
    <div className="space-y-5">
      <div className="ui-feature-card">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <span className="ui-pill bg-teal-light text-slate-ink">Điểm kỹ thuật AI</span>
            <span className="ml-1.5 ui-pill bg-surface text-slate-ink">
              {businessTypeLabel(tech.business_type)}
            </span>
            <div className="mt-3 flex flex-wrap items-end gap-3">
              <span className="font-mono text-[48px] font-semibold leading-none tracking-[-0.05em] text-ink">
                {tech.total_score.toFixed(1)}
              </span>
              <span className="mb-1 font-mono text-sm text-muted-ink">/ 100</span>
              <span className="mb-1 ui-pill bg-yellow-light text-[#746019]">{tech.readiness_tier}</span>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-slate-ink">
              {tech.pages_crawled} trang đã crawl · Sitemap:{' '}
              {tech.sitemap_found ? `Có (${tech.sitemap_urls_count} URL)` : 'Không'} · Robots:{' '}
              {tech.robots_blocks_ai.length > 0 ? `Chặn ${tech.robots_blocks_ai.join(', ')}` : 'Cho phép bot AI'}
            </p>
          </div>
          <button type="button" onClick={onRecrawl} disabled={busyAction !== null} className="ui-btn-secondary shrink-0">
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Crawl lại website</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
        {tech.dimensions.map((dimension) => {
          const tone = dimension.percentage >= 70 ? 'bg-teal-light' : dimension.percentage >= 45 ? 'bg-yellow-light' : 'bg-coral-light';
          const active = dimFilter === dimension.code;
          return (
            <button
              key={dimension.code}
              type="button"
              onClick={() => setDimFilter(active ? 'ALL' : dimension.code)}
              className={`rounded-card p-3.5 text-left transition-all ${tone} ${
                active ? 'ring-2 ring-ink ring-offset-2 ring-offset-surface' : 'hover:brightness-[0.98]'
              }`}
            >
              <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-ink/70">{dimension.code}</div>
              <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-ink">
                {dimension.score}
                <span className="text-xs font-normal text-slate-ink/60">/{dimension.max_score}</span>
              </div>
              <div
                className="mt-1 line-clamp-2 text-[10px] font-semibold leading-snug text-slate-ink"
                title={technicalDimensionLabel(dimension.code, dimension.name)}
              >
                {technicalDimensionLabel(dimension.code, dimension.name)}
              </div>
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 rounded-pill border border-hairline bg-canvas p-1">
          {(['ALL', 'fail', 'partial', 'pass'] as const).map((status) => (
            <button
              key={status}
              type="button"
              aria-pressed={statusFilter === status}
              onClick={() => setStatusFilter(status)}
              className={`ui-tab ${statusFilter === status ? 'ui-tab-active' : ''}`}
            >
              {status === 'ALL' ? 'Tất cả tiêu chí' : RESULT_LABELS[status]}
            </button>
          ))}
        </div>
        <div className="text-[11px] text-muted-ink">
          Hiển thị {filteredChecks.length} / {tech.checks.length} tiêu chí
        </div>
      </div>

      <div className="ui-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="ui-table min-w-[720px]">
            <thead>
              <tr>
                <th>Mã</th>
                <th>Tiêu chí & bằng chứng</th>
                <th className="whitespace-nowrap">Trạng thái</th>
                <th className="text-right whitespace-nowrap">Điểm</th>
              </tr>
            </thead>
            <tbody>
              {filteredChecks.map((check) => (
                <tr key={check.id} className="align-top">
                  <td className="whitespace-nowrap font-mono text-[11px] font-semibold text-muted-ink">{check.id}</td>
                  <td>
                    <div className="font-semibold text-ink">{friendlyCopy(check.criterion)}</div>
                    <div className="mt-0.5 text-[11px] leading-relaxed text-muted-ink">{friendlyCopy(check.description)}</div>
                    {check.evidence_excerpt && (
                      <div className="mt-2 text-[11px] leading-relaxed text-slate-ink">
                        <span className="font-semibold text-ink">Bằng chứng: </span>
                        {friendlyCopy(check.evidence_excerpt)}
                      </div>
                    )}
                    {check.evidence_url && (
                      <a href={check.evidence_url} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-[10px] font-semibold text-brand-blue hover:underline">
                        {check.evidence_url}
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </td>
                  <td className="whitespace-nowrap">
                    <span className={`ui-pill ${RESULT_TONE[check.result]}`}>
                      {check.result === 'pass' ? <CheckCircle2 className="h-3.5 w-3.5" /> : check.result === 'partial' ? <AlertTriangle className="h-3.5 w-3.5" /> : check.result === 'fail' ? <XCircle className="h-3.5 w-3.5" /> : null}
                      {RESULT_LABELS[check.result]}
                    </span>
                  </td>
                  <td className="whitespace-nowrap text-right font-mono text-sm font-semibold text-ink">
                    {check.score}/{check.max_score}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="ui-feature-card">
        <span className="ui-label">Bằng chứng crawl</span>
        <h3 className="mt-1 font-display text-lg font-semibold text-ink">
          Danh sách trang đã crawl
        </h3>
        <p className="mt-1 text-[11px] text-muted-ink">AI đọc website với danh tính ChatGPT-User</p>
        <div className="mt-4 overflow-x-auto">
          <table className="ui-table min-w-[720px]">
            <thead>
              <tr>
                <th>URL</th>
                <th className="text-right">HTTP</th>
                <th className="text-right">Từ (HTML)</th>
                <th>Dữ liệu có cấu trúc</th>
                <th className="text-right">PDF</th>
                <th>Ghi chú</th>
              </tr>
            </thead>
            <tbody>
              {tech.pages.map((page) => {
                const isErrorStatus = page.status_code >= 400;
                return (
                  <tr key={page.url}>
                    <td className="max-w-xs truncate font-semibold" title={page.url}>
                      {isErrorStatus ? (
                        <span className="text-muted-ink">{page.url}</span>
                      ) : (
                        <a href={page.url} target="_blank" rel="noreferrer" className="text-brand-blue hover:underline">
                          {page.url}
                        </a>
                      )}
                    </td>
                    <td className={`text-right font-mono tabular-nums font-semibold ${isErrorStatus ? 'text-[#c71515]' : 'text-ink'}`}>
                      {page.status_code}
                    </td>
                    <td className="text-right font-mono tabular-nums">{page.word_count}</td>
                    <td>{page.schema_types.length > 0 ? page.schema_types.join(', ') : 'Không có'}</td>
                    <td className="text-right font-mono tabular-nums">{page.pdf_links_count}</td>
                    <td>
                      {[
                        isErrorStatus ? `Lỗi HTTP ${page.status_code}` : null,
                        !isErrorStatus && page.is_js_shell ? 'JS Shell' : null,
                        page.has_faq_pattern ? 'FAQ' : null,
                        page.has_table ? 'Bảng' : null,
                      ]
                        .filter(Boolean)
                        .join(' · ') || 'Bình thường'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
