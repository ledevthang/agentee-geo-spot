import {personalCategories} from '../lib/personV2';
import { identityLabels, groupLabels } from '../lib/person';
import { useState } from 'react';
import { Check, ChevronDown, ChevronUp, ExternalLink, RefreshCw } from 'lucide-react';
import {
  CATEGORY_LABELS,
  PLATFORM_LABELS,
  VISIBILITY_LEVEL_LABELS,
} from '../lib/scoring';
import type {
  AIPlatform,
  AIResponseRecord,
  AuditRun,
  HumanReviewLabel,
  VisibilityLevel,
} from '../types/audit';

interface EvidenceQATabProps {
  audit: AuditRun;
  onSaveQA: (responseId: string, label: Omit<HumanReviewLabel, 'reviewed_at'>) => Promise<void>;
  onReanalyze: () => Promise<void>;
  busyAction: string | null;
}

const LEVELS: VisibilityLevel[] = [
  'recommended',
  'evaluated',
  'positioned',
  'linked',
  'mentioned',
  'source_only',
  'absent',
];

const MENTION_TYPE_LABELS: Record<string, string> = {
  none: 'Không nhắc',
  negative_absence: 'Phủ định — không có trong danh sách',
  negative_mention: 'Phủ định — đánh giá tiêu cực',
  neutral_listing: 'Nhắc trung tính',
  evaluated: 'Được đánh giá',
  recommended: 'Được gợi ý',
};

function webSearchLabel(response: AIResponseRecord): string {
  if (typeof response.web_search_enabled !== 'boolean') return 'Không rõ (dữ liệu cũ)';
  if (response.web_search_enabled === false) return 'Không bật';
  return response.web_search_used ? 'Có bật · đã dùng' : 'Có bật · chưa thấy dùng';
}

export function EvidenceQATab({
  audit,
  onSaveQA,
  onReanalyze,
  busyAction,
}: EvidenceQATabProps) {
  const [platformFilter, setPlatformFilter] = useState<'ALL' | AIPlatform>('ALL');
  const [qaFilter, setQaFilter] = useState<'ALL' | 'LOW_CONF' | 'REVIEWED' | 'FAILED'>('ALL');
  const [expandedId, setExpandedId] = useState<string | null>(
    audit.responses[0]?.id ?? null
  );
  const [qaDrafts, setQaDrafts] = useState<
    Record<string, { brand_mentioned: boolean; visibility_level: VisibilityLevel; is_top3: boolean }>
  >({});

  const questionMap = new Map(audit.questions.map((q) => [q.id, q]));

  const filteredResponses = audit.responses.filter((r) => {
    if (platformFilter !== 'ALL' && r.platform !== platformFilter) return false;
    if (qaFilter === 'LOW_CONF') {
      return r.status === 'success' && (r.analysis?.confidence ?? 1) < 0.78;
    }
    if (qaFilter === 'REVIEWED') {
      return Boolean(r.analysis?.reviewed);
    }
    if (qaFilter === 'FAILED') {
      return r.status !== 'success';
    }
    return true;
  });

  const getDraft = (r: AIResponseRecord) => {
    if (qaDrafts[r.id]) return qaDrafts[r.id];
    const base = r.analysis?.human_label ?? r.analysis;
    return {
      brand_mentioned: base?.brand_mentioned ?? false,
      visibility_level: base?.visibility_level ?? ('absent' as VisibilityLevel),
      is_top3: base?.is_top3 ?? false,
    };
  };

  const setDraftField = (
    r: AIResponseRecord,
    patch: Partial<{
      brand_mentioned: boolean;
      visibility_level: VisibilityLevel;
      is_top3: boolean;
    }>
  ) => {
    const current = getDraft(r);
    setQaDrafts((prev) => ({
      ...prev,
      [r.id]: { ...current, ...patch },
    }));
  };

  const v2=audit.config.person_version===2;
  const qa = audit.scores?.qa_agreement;

  return (
    <div className="space-y-6">
      {/* QA Agreement Scorecard & Reanalyze */}
      <div className="ui-feature-card flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <span className="ui-label">Bằng chứng & QA thủ công</span>
          <h2 className="mt-1 font-display text-xl font-semibold tracking-tight text-ink">
            Bằng chứng nguyên văn & kiểm chứng QA
          </h2>
          <p className="mt-1 text-[11px] leading-relaxed text-slate-ink">
            Câu trả lời gốc được giữ nguyên ngôn ngữ AI để bảo toàn bằng chứng.
          </p>
          <div className="mt-3 flex flex-wrap gap-1.5 text-[11px]">
            <span className="ui-pill bg-teal-light text-slate-ink">
              Đã rà soát <strong className="font-mono">{qa?.reviewed_count ?? 0}</strong> mẫu
            </span>
            <span className="ui-pill bg-rose-light text-[#600000]">
              Khớp nhắc tới {qa?.brand_mentioned_agreement !== null && qa?.brand_mentioned_agreement !== undefined ? `${qa.brand_mentioned_agreement}%` : '—'}
            </span>
            {!v2&&<><span className="ui-pill bg-yellow-light text-[#746019]">
              Khớp Top 3 {qa?.is_top3_agreement !== null && qa?.is_top3_agreement !== undefined ? `${qa.is_top3_agreement}%` : '—'}
            </span>
            <span className="ui-pill bg-teal-light text-brand-dark">
              Khớp mức hiển thị {qa?.visibility_level_agreement !== null && qa?.visibility_level_agreement !== undefined ? `${qa.visibility_level_agreement}%` : '—'}
            </span></>}
          </div>
        </div>

        <button
          type="button"
          onClick={onReanalyze}
          disabled={busyAction !== null || audit.responses.length === 0}
          className="ui-btn-secondary shrink-0"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          <span>Phân loại lại dữ liệu thô</span>
        </button>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap items-center gap-1 rounded-card sm:rounded-pill border border-hairline bg-canvas p-1">
            {(['ALL', 'gemini', 'chatgpt', 'claude', 'deepseek', 'google_ai_mode'] as const).map((p) => (
              <button
                key={p}
                type="button"
                aria-pressed={platformFilter === p}
                onClick={() => setPlatformFilter(p)}
                className={`ui-tab ${platformFilter === p ? 'ui-tab-active' : ''}`}
              >
                {p === 'ALL' ? 'Tất cả AI' : p === 'google_ai_mode' ? 'Google AI Mode' : p.toUpperCase()}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1 rounded-card sm:rounded-pill border border-hairline bg-canvas p-1">
            {(
              [
                { id: 'ALL', label: 'Mọi câu trả lời' },
                { id: 'LOW_CONF', label: 'Tin cậy thấp' },
                { id: 'REVIEWED', label: 'Đã chấm QA' },
                { id: 'FAILED', label: 'Lỗi/thiếu' },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                aria-pressed={qaFilter === f.id}
                onClick={() => setQaFilter(f.id)}
                className={`ui-tab ${qaFilter === f.id ? 'ui-tab-active' : ''}`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        <span className="ui-pill bg-surface text-slate-ink">
          {filteredResponses.length} / {audit.responses.length} lượt gọi
        </span>
      </div>

      {/* Responses Accordion List */}
      {filteredResponses.length === 0 ? (
        <div className="ui-card px-5 py-10 text-center text-sm text-muted-ink">
          Không có bản ghi nào khớp bộ lọc hiện tại.
        </div>
      ) : (
        <div className="space-y-3">
          {filteredResponses.map((resp) => {
            const q = questionMap.get(resp.question_id);
            const isExpanded = expandedId === resp.id;
            const effectiveLevel =
              resp.analysis?.reviewed && resp.analysis.human_label
                ? resp.analysis.human_label.visibility_level
                : resp.analysis?.visibility_level;
            const draft = getDraft(resp);

            return (
              <div key={resp.id} className="ui-card overflow-hidden">
                <button
                  type="button"
                  onClick={() => setExpandedId(isExpanded ? null : resp.id)}
                  aria-expanded={isExpanded}
                  className="flex w-full items-start justify-between gap-4 px-5 py-4 text-left transition-colors hover:bg-surface/70"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted-ink">
                      <span className="font-semibold text-ink">
                        {PLATFORM_LABELS[resp.platform]}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">Lần #{resp.run_index}</span>
                      {q && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{v2&&audit.config.person_questions?personalCategories[q.category]:q.person_group ? groupLabels[q.person_group] : CATEGORY_LABELS[q.category]}</span>
                        </>
                      )}
                      {resp.analysis && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono">
                            Tin cậy {(resp.analysis.confidence * 100).toFixed(0)}%
                          </span>
                        </>
                      )}
                      {resp.analysis?.person && <span className="ui-pill bg-teal-light text-ink">{identityLabels[resp.analysis.person.identity]}</span>}
                      {resp.analysis?.reviewed && (
                        <span className="ui-pill bg-success/10 text-success">Đã chấm QA</span>
                      )}
                    </div>
                    <div className="mt-1.5 text-[13px] font-semibold leading-snug text-ink">
                      {q?.text_vi ?? q?.text ?? resp.question_id}
                    </div>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    {resp.status !== 'success' ? (
                      <span className="ui-pill bg-coral-light text-[#600000]">Lượt thiếu</span>
                    ) : v2 ? null : (
                      <span
                        className={`ui-pill ${
                          effectiveLevel === 'recommended'
                            ? 'bg-success/10 text-success'
                            : effectiveLevel === 'absent'
                            ? 'bg-surface text-muted-ink'
                            : 'bg-lavender text-brand-blue'
                        }`}
                      >
                        {effectiveLevel ? VISIBILITY_LEVEL_LABELS[effectiveLevel] : 'Chưa phân loại'}
                      </span>
                    )}
                    {isExpanded ? (
                      <ChevronUp className="h-4 w-4 text-muted-ink" />
                    ) : (
                      <ChevronDown className="h-4 w-4 text-muted-ink" />
                    )}
                  </div>
                </button>

                {isExpanded && (
                  <div className="space-y-4 border-t border-hairline-soft bg-surface/60 px-5 py-4">
                    <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 rounded-card border border-hairline bg-canvas px-3.5 py-3 text-[11px] sm:grid-cols-4">
                      <div>
                        <div className="text-[9px] uppercase tracking-[0.08em] text-muted-ink">Mô hình</div>
                        <div className="mt-0.5 font-mono text-ink">
                          {resp.model || '—'}
                          {resp.served_from_cache ? ' · cache 24h' : ''}
                        </div>
                      </div>
                      <div>
                        <div className="text-[9px] uppercase tracking-[0.08em] text-muted-ink">Thời điểm chạy</div>
                        <div className="mt-0.5 text-ink">
                          {new Date(resp.timestamp).toLocaleString('vi-VN')}
                        </div>
                      </div>
                      <div>
                        <div className="text-[9px] uppercase tracking-[0.08em] text-muted-ink">Tìm kiếm web</div>
                        <div className="mt-0.5 text-ink">{webSearchLabel(resp)}</div>
                      </div>
                      <div>
                        <div className="text-[9px] uppercase tracking-[0.08em] text-muted-ink">Prompt / token</div>
                        <div className="mt-0.5 font-mono text-ink">
                          {resp.prompt_version ?? '—'} · {resp.tokens_in.toLocaleString()}/
                          {resp.tokens_out.toLocaleString()}
                        </div>
                      </div>
                    </div>

                    {resp.status !== 'success' ? (
                      <div className="text-sm text-[#9b1c1c]">
                        Lỗi thu thập: {resp.error_message || 'Không có phản hồi.'} (Đã loại khỏi mẫu số tính điểm.)
                      </div>
                    ) : (
                      <>
                        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                          <div className="lg:col-span-7 space-y-3">
                            <div>
                              <div className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-ink">
                                Câu trả lời gốc của AI
                              </div>
                              <div className="mt-1.5 whitespace-pre-wrap rounded-card border border-hairline bg-canvas p-3.5 text-[13px] leading-relaxed text-ink">
                                {resp.raw_response}
                              </div>
                            </div>

                            {resp.citations.length > 0 && (
                              <div>
                                <div className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-ink">
                                  Nguồn trích dẫn ({resp.citations.length})
                                </div>
                                <ul className="mt-1.5 space-y-1">
                                  {resp.citations.map((c, idx) => {
                                    const isDead = c.is_alive === false;
                                    return (
                                      <li key={idx} className="text-xs">
                                        <a
                                          href={c.url}
                                          target="_blank"
                                          rel="noreferrer"
                                          className={`inline-flex items-center gap-1 hover:underline ${
                                            isDead
                                              ? 'text-muted-ink line-through'
                                              : 'text-brand-blue'
                                          }`}
                                        >
                                          <span>
                                            {c.title || c.domain} ({c.domain})
                                          </span>
                                          <ExternalLink className="h-3 w-3 shrink-0" />
                                        </a>
                                        {c.is_brand_domain && !isDead && (
                                          <span className="ml-2 font-semibold text-success">
                                            · Domain thương hiệu
                                          </span>
                                        )}
                                        {isDead && (
                                          <span className="ml-2 font-semibold text-[#c71515]">
                                            · {c.http_status ? `HTTP ${c.http_status}` : 'Không phản hồi'} (Link lỗi)
                                          </span>
                                        )}
                                      </li>
                                    );
                                  })}
                                </ul>
                              </div>
                            )}
                          </div>

                          <div className="space-y-5 lg:col-span-5 lg:border-l lg:border-hairline lg:pl-5">
                            {resp.analysis && (
                              <div className="space-y-3">
                                <div className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-ink">
                                  Kết quả phân loại tự động (LLM + Code)
                                </div>
                                {v2?<div className="space-y-2 text-sm">
                                  <strong>{q?.purpose}</strong>
                                  {audit.config.person_questions&&q&&!q.has_brand_name&&<p>Câu ẩn danh · Chỉ dùng để đối chiếu</p>}
                                  {audit.config.person_questions&&q?.has_brand_name&&<p>{resp.analysis.person?.positioning_quote||resp.analysis.person?.expertise_quote||resp.analysis.person?.topics.join(', ')||'Chưa đủ căn cứ về chuyên môn và định vị'}</p>}
                                  <p>Dữ kiện trong câu hỏi · {q?.supplied_facts?.join(', ')}</p>
                                  {q?.person_group==='expertise'&&<p>{q.positioning_probe?'Định vị':q.topic} · {(q.positioning_probe?resp.analysis.person?.positioning_quote:resp.analysis.person?.expertise_quote)||'Chưa đủ căn cứ'}</p>}
                                </div>:<><div className="grid grid-cols-2 gap-2 text-xs">
                                  <div>
                                    <span className="text-muted-ink">Nhắc tới:</span>{' '}
                                    <strong className="text-ink">{resp.analysis.brand_mentioned ? 'Có' : 'Không'}</strong>
                                  </div>
                                  <div>
                                    <span className="text-muted-ink">Top 3:</span>{' '}
                                    <strong className="text-ink">{resp.analysis.is_top3 ? 'Có' : 'Không'}</strong>
                                  </div>
                                  <div>
                                    <span className="text-muted-ink">Vị trí:</span>{' '}
                                    <strong className="font-mono text-ink">
                                      {resp.analysis.brand_position ?? '—'}
                                    </strong>
                                  </div>
                                  <div>
                                    <span className="text-muted-ink">Trích URL:</span>{' '}
                                    <strong className="text-ink">{resp.analysis.brand_url_cited ? 'Có' : 'Không'}</strong>
                                  </div>
                                </div>
                                <div className="text-[10px] leading-relaxed text-slate-500">
                                  Kiểu nhắc:{' '}
                                  <strong className="text-slate-700">
                                    {MENTION_TYPE_LABELS[resp.analysis.brand_mention_type ?? 'none'] ?? '—'}
                                  </strong>{' '}
                                  · Sắc thái: <strong className="text-slate-700">{resp.analysis.sentiment ?? '—'}</strong>{' '}
                                  · Độ mạnh gợi ý: <strong className="text-slate-700">{resp.analysis.recommendation_strength ?? 0}/3</strong>
                                </div></>}

                                {(resp.analysis.evidence_quote_vi || resp.analysis.evidence_quote) && (
                                  <div className="border-t border-hairline pt-2 text-xs leading-relaxed text-slate-ink">
                                    <span className="font-semibold text-ink">Bằng chứng: </span>
                                    &ldquo;{resp.analysis.evidence_quote_vi ?? resp.analysis.evidence_quote}&rdquo;
                                    {resp.analysis.evidence_quote_vi && resp.analysis.evidence_quote && (
                                      <details className="mt-1 text-[10px] text-muted-ink">
                                        <summary className="cursor-pointer">Xem bản gốc</summary>
                                        <div className="mt-1">&ldquo;{resp.analysis.evidence_quote}&rdquo;</div>
                                      </details>
                                    )}
                                  </div>
                                )}

                                {!v2 && resp.analysis.providers_listed.length > 0 && (
                                  <div className="border-t border-hairline pt-2 text-xs leading-relaxed text-slate-ink">
                                    <span className="font-semibold text-ink">Đơn vị được liệt kê: </span>
                                    {resp.analysis.providers_listed
                                      .map(
                                        (p) =>
                                          `#${p.position} ${p.name}${
                                            p.recommended ? ' (Được gợi ý)' : ''
                                          }`
                                      )
                                      .join(', ')}
                                  </div>
                                )}
                              </div>
                            )}

                            {/* Human QA Override Panel */}
                            {resp.analysis && (
                              <div className="space-y-3 border-t border-hairline pt-4">
                                <div className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-ink">
                                  Chấm kiểm chứng thủ công
                                </div>

                                <div className="grid grid-cols-2 gap-3 text-xs">
                                  <label className="flex items-center gap-2 text-slate-ink">
                                    <input
                                      type="checkbox"
                                      checked={draft.brand_mentioned}
                                      onChange={(e) =>
                                        setDraftField(resp, { brand_mentioned: e.target.checked })
                                      }
                                      className="h-4 w-4 accent-[#1c1c1e]"
                                    />
                                    <span>{v2?'Nhận diện đúng người':'Nhắc tới thương hiệu'}</span>
                                  </label>

                                  {!v2&&<label className="flex items-center gap-2 text-slate-ink">
                                    <input
                                      type="checkbox"
                                      checked={draft.is_top3}
                                      onChange={(e) =>
                                        setDraftField(resp, { is_top3: e.target.checked })
                                      }
                                      className="h-4 w-4 accent-[#1c1c1e]"
                                    />
                                    <span>Nằm trong Top 3</span>
                                  </label>}
                                </div>

                                {!v2&&<div>
                                  <label
                                    htmlFor={`qa-level-${resp.id}`}
                                    className="block text-[11px] font-semibold text-muted-ink"
                                  >
                                    Mức hiển thị chuẩn
                                  </label>
                                  <select
                                    id={`qa-level-${resp.id}`}
                                    value={draft.visibility_level}
                                    onChange={(e) =>
                                      setDraftField(resp, {
                                        visibility_level: e.target.value as VisibilityLevel,
                                      })
                                    }
                                    className="ui-input mt-1 h-9 text-xs"
                                  >
                                    {LEVELS.map((lvl) => (
                                      <option key={lvl} value={lvl}>
                                        {VISIBILITY_LEVEL_LABELS[lvl]}
                                      </option>
                                    ))}
                                  </select>
                                </div>}

                                <button
                                  type="button"
                                  onClick={() => onSaveQA(resp.id, draft)}
                                  disabled={busyAction !== null}
                                  className="ui-btn-primary px-3.5 py-2"
                                >
                                  <Check className="h-3.5 w-3.5" />
                                  <span>Lưu QA & tính lại điểm</span>
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      </>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
