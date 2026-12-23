import { useState } from 'react';
import type { AuditRun, AuditQuestion } from '../types/audit';
import { profileFields, profileLabels, personV2Dimensions, type ProfileFields } from '../lib/person';
import { reviewIssue, missingFields, requiredFields, reviewSet } from '../lib/personV2';

export function PersonReview({
  audit,
  busy,
  submit,
  run,
  renderQuestions,
}: {
  audit: AuditRun;
  busy: boolean;
  submit: (path: string, body?: object) => void;
  run: () => void;
  renderQuestions: (edit: () => void) => React.ReactNode;
}) {
  const c = audit.config,
    p = c.person_profile!;
  const original = profileFields(c);
  const [fields, setFields] = useState(original);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(audit.questions);
  const missing = missingFields(fields);
  const editable = audit.status === 'awaiting_approval' && !audit.responses.length;
  if (audit.status === 'awaiting_profile' || editing) {
    const save = (action: string) => submit('person-profile/' + action, { person_fields: fields });
    return (
      <section className="ui-feature-card space-y-5 text-sm">
        <h2 className="font-display text-xl font-semibold">Xác nhận hồ sơ nhân hiệu</h2>
        <p>
          Kiểm tra đúng người và chuyên môn trước khi tạo câu hỏi. Thông tin bạn xác nhận dùng để đối
          chiếu, chưa phải bằng chứng công khai.
        </p>
        {p.unreadable && (
          <p role="status" className="bg-yellow-light rounded-card p-3">
            Không đọc được website. Hãy nhập hồ sơ thủ công. Dữ liệu đối chiếu từ website bị hạn chế.
          </p>
        )}
        {p.ambiguous && (
          <p role="status" className="bg-yellow-light rounded-card p-3">
            Có nhiều hồ sơ trên website. Hãy xác định đúng người qua tên, vai trò và tổ chức.
          </p>
        )}
        <fieldset disabled={busy} className="grid gap-4 sm:grid-cols-2">
          {(Object.keys(profileLabels) as (keyof ProfileFields)[]).map((k) => {
            const reason = requiredFields[k as keyof typeof requiredFields];
            const source =
              fields[k] === original[k]
                ? p.sources?.[k]
                : fields[k] === p.suggestion
                  ? 'ai'
                  : 'self_reported';
            return (
              <label key={k} className="space-y-1 font-semibold">
                {k === 'industry' ? 'Lĩnh vực chính' : profileLabels[k]}
                {reason ? ' *' : ''}
                {fields[k] && (
                  <span className="ml-2 text-xs font-normal text-brand">
                    {source === 'website' ? 'Từ website' : source === 'ai' ? 'Gợi ý AI' : 'Bạn cung cấp'}
                  </span>
                )}
                <input
                  className="ui-input font-normal"
                  value={fields[k] || ''}
                  required={!!reason}
                  onChange={(e) => setFields({ ...fields, [k]: e.target.value })}
                />
                <span className="block text-xs font-normal text-slate-ink">
                  {reason || (k === 'profiles' ? 'Tối đa 5 URL, phân cách bằng dấu phẩy' : 'Tùy chọn')}
                </span>
                {k === 'positioning' && p.suggestion && (
                  <button
                    className="text-xs text-brand underline"
                    type="button"
                    onClick={() => setFields({ ...fields, positioning: p.suggestion })}
                  >
                    Dùng gợi ý AI · {p.suggestion}
                  </button>
                )}
              </label>
            );
          })}
        </fieldset>
        <p role="status">
          {missing.length
            ? 'Còn thiếu · ' + missing.map((k) => profileLabels[k]).join(', ')
            : 'Đã đủ thông tin bắt buộc'}
        </p>
        {editing && <p>Lưu hồ sơ sẽ thay thế bộ câu hỏi hiện tại.</p>}
        <div className="flex flex-wrap gap-2">
          {editing && (
            <button className="ui-btn-secondary" onClick={() => setEditing(false)}>
              Quay lại
            </button>
          )}
          <button className="ui-btn-secondary" disabled={busy} onClick={() => save('draft')}>
            Lưu nháp
          </button>
          <button
            className="ui-btn-primary"
            disabled={busy || !!missing.length}
            onClick={() => save('confirm')}
          >
            {busy ? 'Đang xử lý…' : 'Xác nhận đúng người và tạo câu hỏi'}
          </button>
        </div>
      </section>
    );
  }
  if (!p.confirmed || ['crawling', 'questions_ready', 'created', 'failed'].includes(audit.status))
    return <p>{audit.progress_message}</p>;
  if (c.person_questions === 'brand') return renderQuestions(() => setEditing(true));
  const checked = reviewSet(c, audit.questions, draft);
  const dirty = draft !== audit.questions;
  const patch = (q: AuditQuestion, change: Partial<AuditQuestion>) =>
    setDraft(draft.map((o) => (o.id === q.id ? { ...o, ...change } : o)));
  const issue = reviewIssue(c, checked);
  const incomplete = !!issue;
  const sections = personV2Dimensions.map(([label], i) => [
    i ? 'expertise' : 'identity',
    label + ' · 50%',
  ]);
  return (
    <div className="space-y-4">
      <section className="ui-feature-card space-y-3">
        <h2 className="font-display text-xl font-semibold">
          {c.brand_name} · {p.role}
        </h2>
        <p className="text-sm">
          {p.specialties} · {p.positioning}
        </p>
        {editable && (
          <div className="flex flex-wrap gap-2">
            <button disabled={busy} className="ui-btn-secondary" onClick={() => setEditing(true)}>
              Sửa hồ sơ
            </button>
            <button
              disabled={busy}
              className="ui-btn-secondary"
              onClick={() => {
                if (window.confirm('Thay thế toàn bộ câu hỏi?')) submit('questions/generate');
              }}
            >
              Tạo lại tất cả
            </button>
            {dirty && (
              <button
                disabled={busy}
                className="ui-btn-secondary"
                onClick={() => submit('questions', { questions: draft })}
              >
                Lưu chỉnh sửa
              </button>
            )}
            <button disabled={busy || dirty || incomplete} className="ui-btn-primary" onClick={run}>
              Duyệt và chạy AI
            </button>
          </div>
        )}
        {editable && (
          <p role="status" className="text-sm">
            {busy
              ? 'Đang xử lý…'
              : incomplete
                ? issue
                : dirty
                  ? 'Lưu chỉnh sửa trước khi chạy hoặc tạo lại từng câu.'
                  : 'Kiểm tra từng câu trước khi chạy AI.'}
          </p>
        )}
      </section>
      {sections.map(([key, label]) => {
        const rows = checked.filter((q) => q.person_group === key);
        return (
          <section key={label} className="space-y-3">
            <h3 className="font-semibold">
              {label} · {rows.filter((q) => q.approved).length}/{rows.length} đã duyệt
            </h3>
            {rows.map((q) => (
              <fieldset
                disabled={!editable || busy}
                key={q.id}
                className="ui-card space-y-2 p-4 text-sm"
              >
                <div className="flex items-start gap-3">
                  <input
                    type="checkbox"
                    aria-label={'Duyệt ' + q.id}
                    checked={q.approved}
                    disabled={!!q.validation_flags?.length}
                    onChange={(e) => patch(q, { approved: e.target.checked })}
                  />
                  <textarea
                    className="w-full resize-y"
                    rows={2}
                    aria-label={'Câu hỏi ' + q.id}
                    value={draft.find((o) => o.id === q.id)?.text}
                    onChange={(e) => patch(q, { text: e.target.value, approved: true })}
                  />
                </div>
                {q.text_vi && q.text_vi !== q.text && (
                  <p className="text-sm text-slate-ink">{q.text_vi}</p>
                )}
                {!!q.validation_flags?.length && (
                  <p className="text-red-700">
                    {!q.text
                      ? audit.questions.find((o) => o.id === q.id)?.validation_flags?.join(', ') ||
                        'Nhập câu hỏi'
                      : q.validation_flags.join(', ')}
                  </p>
                )}
                <details className="text-xs text-slate-ink">
                  <summary className="cursor-pointer">Tại sao câu hỏi này được chọn?</summary>
                  <p className="mt-2">
                    {q.purpose}
                    {q.topic && ' · ' + (q.positioning_probe ? 'Định vị' : q.topic)}
                  </p>
                  <p>Dữ kiện đã cung cấp · {q.supplied_facts?.join(', ') || '—'}</p>
                </details>
                {editable && (
                  <div className="flex gap-4 text-xs font-semibold text-brand">
                    <button disabled={dirty} onClick={() => submit('questions/' + q.id + '/regenerate')}>
                      Tạo lại câu này
                    </button>
                    <button onClick={() => setDraft(draft.filter((o) => o.id !== q.id))}>Loại bỏ</button>
                  </div>
                )}
              </fieldset>
            ))}
          </section>
        );
      })}
    </div>
  );
}
