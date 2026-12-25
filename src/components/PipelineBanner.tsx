import { AlertCircle, CheckCircle2, Loader2, Play, RefreshCw } from 'lucide-react';
import type { AuditRun } from '../types/audit';
import { googleModeFailure } from '../lib/googleAiMode';

interface PipelineBannerProps {
  audit: AuditRun;
  onGoToQuestions: () => void;
  onRunCollection: () => void;
  onResumeCollection: () => void;
  onRetryCrawl: () => void;
  busyAction: string | null;
}

const STEPS = [
  { key: 'crawl', label: 'Crawl kỹ thuật D1–D6' },
  { key: 'questions', label: 'Sinh & duyệt câu hỏi' },
  { key: 'collect', label: 'Hỏi AI & phân tích' },
  { key: 'report', label: 'Chấm điểm & báo cáo' },
];

function getStepIndex(status: AuditRun['status']): number {
  switch (status) {
    case 'created':
    case 'crawling':
      return 0;
    case 'awaiting_profile':
    case 'questions_ready':
    case 'awaiting_approval':
      return 1;
    case 'collecting':
    case 'analyzing':
      return 2;
    case 'scoring':
    case 'reporting':
    case 'done':
    case 'partial':
      return 3;
    default:
      return 0;
  }
}

export function PipelineBanner({
  audit,
  onGoToQuestions,
  onRunCollection,
  onResumeCollection,
  onRetryCrawl,
  busyAction,
}: PipelineBannerProps) {
  const isRunning =
    audit.status === 'crawling' ||
    audit.status === 'questions_ready' ||
    audit.status === 'collecting' ||
    audit.status === 'analyzing' ||
    audit.status === 'scoring' ||
    audit.status === 'reporting';

  const profileOnly=audit.config.entity_type==='person'&&(audit.config.person_version!==3||!audit.config.person_profile?.confirmed)
  const steps = audit.status === 'awaiting_profile'
    ? STEPS.map(step => step.key === 'questions' ? { ...step, label: audit.config.entity_type === 'person' ? 'Xác nhận hồ sơ' : 'Tạo câu hỏi' } : step)
    : STEPS;
  const currentIdx = getStepIndex(audit.status);
  const approvedCount = audit.questions.filter((q) => q.approved).length;

  return (
    <div className="no-print ui-card mb-6 p-4">
      <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
        <div className="flex-1">
          <div className="sm:hidden">
            <div className="flex items-center justify-between gap-2 text-[11px] font-semibold">
              <span className="text-brand">
                Bước {Math.min(currentIdx + 1, STEPS.length)}/{STEPS.length}
              </span>
              <span className="truncate text-muted-ink">{currentIdx===0 && profileOnly ? 'Hồ sơ cá nhân' : steps[currentIdx]?.label}</span>
            </div>
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-pill bg-hairline-soft">
              <div
                className="h-full rounded-pill bg-success transition-all duration-300"
                style={{ width: `${((currentIdx + 1) / STEPS.length) * 100}%` }}
              />
            </div>
          </div>

          <div className="hidden flex-wrap items-center gap-1 pb-1 sm:flex xl:flex-nowrap">
            {steps.map((step, idx) => {
              const done =
                audit.status === 'done' ||
                audit.status === 'partial' ||
                idx < currentIdx;
              const active = !done && idx === currentIdx && audit.status !== 'failed';
              return (
                <div key={step.key} className="flex shrink-0 items-center gap-2">
                  <div
                    className={`flex h-7 w-7 items-center justify-center rounded-full text-[10px] font-bold ${
                      done
                        ? 'bg-success text-white'
                        : active
                        ? 'bg-brand text-white'
                        : 'border border-hairline bg-surface text-muted-ink'
                    }`}
                  >
                    {done ? (
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    ) : active && isRunning ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      idx + 1
                    )}
                  </div>
                  <span
                    className={`whitespace-nowrap text-[11px] font-semibold ${
                      done ? 'text-success' : active ? 'text-brand' : 'text-muted-ink'
                    }`}
                  >
                    {idx===0 && profileOnly ? 'Hồ sơ cá nhân' : step.label}
                  </span>
                  {idx < STEPS.length - 1 && (
                    <span
                      className={`mx-1 h-px w-4 ${idx < currentIdx ? 'bg-success' : 'bg-hairline'}`}
                      aria-hidden="true"
                    />
                  )}
                </div>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {audit.status==='awaiting_profile'&&<button className="ui-btn-primary" onClick={onGoToQuestions}>{audit.config.entity_type === 'person' ? 'Hoàn thiện hồ sơ' : 'Mở tab Câu hỏi'}</button>}
          {audit.status === 'awaiting_approval' && (
            <>
              <button type="button" onClick={onGoToQuestions} className="ui-btn-secondary px-3.5 py-2">
                Rà soát {audit.questions.length} câu hỏi
              </button>
              {audit.config.person_version!==2&&<button
                type="button"
                onClick={() => onRunCollection()}
                disabled={busyAction !== null || approvedCount === 0 || (audit.config.person_version===3 && audit.questions.some(q=>q.validation_flags?.length))}
                className="ui-btn-primary px-3.5 py-2"
              >
                <Play className="h-3.5 w-3.5" />
                <span>Chạy thu thập AI ({approvedCount} câu)</span>
              </button>}
            </>
          )}

          {audit.status === 'partial' && (
            <button
              type="button"
              onClick={onResumeCollection}
              disabled={busyAction !== null}
              className="ui-btn-primary px-3.5 py-2"
            >
              <Play className="h-3.5 w-3.5" />
              <span>Chạy tiếp phần thiếu</span>
            </button>
          )}

          {audit.status === 'failed' && (
            <button
              type="button"
              onClick={onRetryCrawl}
              disabled={busyAction !== null}
              className="ui-btn-primary px-3.5 py-2"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Chạy lại quy trình</span>
            </button>
          )}
        </div>
      </div>

      {!audit.config.person_version&&audit.status==='awaiting_approval'&&!!audit.config.person_profile?.missing?.length&&<p role="status" className="mt-3 rounded-card bg-yellow-light p-3 text-xs text-[#746019]">
        Hồ sơ chưa đầy đủ. <button type="button" className="font-semibold underline" onClick={onGoToQuestions}>Xem và bổ sung thông tin</button> hoặc tiếp tục đo AI.
      </p>}
      {(audit.progress_message || audit.error_message) && (
        <div
          className={`mt-3 flex items-center gap-2 border-t border-hairline-soft pt-3 text-xs ${
            audit.status === 'failed' ? 'text-[#9b1c1c]' : 'text-slate-ink'
          }`}
        >
          {audit.status === 'failed' ? (
            <AlertCircle className="h-4 w-4 shrink-0 text-[#c71515]" />
          ) : isRunning ? (
            <Loader2 className="h-4 w-4 shrink-0 animate-spin text-brand-blue" />
          ) : null}
          <span>{audit.error_message || googleModeFailure(audit) || (audit.status === 'awaiting_profile' && audit.config.entity_type !== 'person'
            ? 'Mở tab Câu hỏi để tạo câu hỏi từ thông tin website hoặc chỉnh sửa thông tin trước.'
            : audit.progress_message)}</span>
        </div>
      )}
    </div>
  );
}
