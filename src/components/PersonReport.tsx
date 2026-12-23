import { useRef, useState } from 'react';
import type { AuditRun } from '../types/audit';
import type { BrandGroup } from '../lib/brands';
import { exportElementToPdf } from '../lib/pdfExport';
import { identityLabels } from '../lib/person';

export function PersonProgress({
  brand,
  selectedId,
  select,
  busy,
  repeat,
}: {
  brand: BrandGroup;
  selectedId: string | null;
  select: (id: string) => void;
  busy: boolean;
  repeat: (id: string) => void;
}) {
  const selected = brand.audits.find((a) => a.id === selectedId) ?? brand.latest;
  const previous = brand.audits
    .slice(brand.audits.indexOf(selected) + 1)
    .find((a) => a.comparison_key === selected.comparison_key && a.personal?.total != null);
  return (
    <section className="ui-feature-card space-y-4">
      <h2 className="text-xl font-bold">{brand.name} · Lịch sử nhân hiệu</h2>
      <p className="text-sm">
        {selected.config.person_profile?.role} · {selected.config.industry} · {selected.config.market}
      </p>
      {selected.personal && (
        <button
          className="rounded-card bg-brand px-4 py-2 text-sm font-semibold text-white"
          disabled={busy}
          onClick={() => repeat(selected.id)}
        >
          Tạo lần đo mới với cùng câu hỏi
        </button>
      )}
      <p className="text-xs text-slate-ink">
        Chọn lần đo để xem báo cáo. Chỉ đối chiếu khi cùng bộ câu hỏi, chuyên môn và nền tảng.
      </p>
      {previous && selected.personal?.total != null && (
        <div className="grid gap-3 sm:grid-cols-3">
          {selected.personal.metrics.map((m, i) => (
            <div className="rounded-card bg-surface p-3 text-sm" key={m.label}>
              {m.label}
              <strong className="block text-lg">
                {previous.personal!.metrics[i].value} → {m.value}
              </strong>
            </div>
          ))}
        </div>
      )}
      {brand.audits.map((a) => (
        <button
          key={a.id}
          className="flex w-full flex-wrap items-center justify-between gap-3 border-t border-hairline py-3 text-left text-sm"
          onClick={() => select(a.id)}
        >
          <span>
            {new Date(a.created_at).toLocaleString('vi-VN')} · {a.config.platforms?.join(', ')}
          </span>
          <strong>
            {a.personal?.total == null ? 'Chưa đủ mẫu' : a.personal.total + '/100'} · Xem phiên →
          </strong>
        </button>
      ))}
    </section>
  );
}

export function PersonReport({
  audit,
  mode,
  busy,
  toggle,
}: {
  audit: AuditRun;
  mode: 'overview' | 'action-plan' | 'report';
  busy: boolean;
  toggle: (code: string, value: boolean) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const c = audit.config,
    p = c.person_profile!,
    score = audit.scores?.personal;
  const rows = audit.responses.filter(
    (r) =>
      r.run_index <= c.repeat_count &&
      r.status === 'success' &&
      r.analysis?.person &&
      audit.questions.some((q) => q.id === r.question_id && q.approved && !q.validation_flags?.length),
  );
  const sources = new Map(
    rows.flatMap((r) => r.analysis!.person!.sources.map((s) => [s.url, s.kind] as const)),
  );
  const actions = audit.synthesis?.action_plan ?? [];
  async function download() {
    if (!ref.current || saving) return;
    setSaving(true);
    setError('');
    try {
      await exportElementToPdf({
        element: ref.current!,
        filename: 'Personal-GEO-' + audit.id + '.pdf',
        brandLabel: c.brand_name,
      });
    } catch {
      setError('Không thể xuất báo cáo PDF. Vui lòng thử lại.');
    } finally {
      setSaving(false);
    }
  }
  return (
    <div className="space-y-4">
      {mode === 'report' && score && (
        <button
          disabled={saving}
          onClick={download}
          className="rounded-card bg-brand px-4 py-2 text-sm text-white"
        >
          {saving ? 'Đang xuất…' : 'Tải báo cáo PDF'}
        </button>
      )}
      {error && <p role="alert">{error}</p>}
      <div ref={ref} className="space-y-5 bg-canvas p-2 text-sm leading-relaxed text-ink">
        <header className="rounded-feature bg-brand p-6 text-white">
          <div className="text-xs font-semibold uppercase tracking-widest">
            Personal GEO · {new Date(audit.created_at).toLocaleDateString('vi-VN')}
          </div>
          <h2 className="my-2 text-2xl font-semibold">{c.brand_name}</h2>
          <p>{[p.role, p.organization, c.market].filter(Boolean).join(' · ')}</p>
          <p className="mt-2">
            {c.industry} · {c.platforms.join(' / ')}
          </p>
          <div className="mt-4 text-3xl font-bold">
            {score?.total == null ? 'Chưa đủ dữ liệu' : score.total + ' / 100'}
          </div>
          <div className="text-xs">
            {score
              ? score.count + '/' + score.expected + ' phản hồi hợp lệ · Không tính lượt thử lại'
              : 'Duyệt câu hỏi và thu thập phản hồi AI để xem kết quả.'}
          </div>
        </header>
        <p>
          Hồ sơ tự khai, chưa xác minh. Điểm phản ánh mức độ khớp với thông tin đã nhập.{' '}
          {c.brand_aliases.length > 0 && 'Tên khác · ' + c.brand_aliases.join(', ')}
        </p>
        {mode !== 'action-plan' && (
          <>
            {score && (
              <section className="ui-feature-card space-y-4">
                <h2 className="text-lg font-bold">Hiện diện trên AI</h2>
                {score.metrics.map((m) => (
                  <div data-pdf-keep key={m.label}>
                    <div className="flex justify-between gap-2">
                      <strong>
                        {m.label} · {m.weight}%
                      </strong>
                      <strong>
                        {m.value ?? 'Thiếu mẫu'}
                        {m.value != null && '/100'}
                      </strong>
                    </div>
                    <div className="my-2 h-2 overflow-hidden rounded-full bg-hairline">
                      <div className="h-full bg-brand" style={{ width: (m.value ?? 0) + '%' }} />
                    </div>
                    <div className="text-xs text-slate-ink">
                      {m.detail} · {m.hits}/{m.count} đạt · {m.expected} dự kiến
                    </div>
                  </div>
                ))}
                <p className="text-xs">
                  Điểm tổng dùng tỷ lệ chưa làm tròn của từng nhóm. Cần ít nhất một phản hồi hợp lệ ở mỗi
                  nhóm. {score.expected > score.count && 'Mẫu chưa đầy đủ.'}
                </p>
                <div className="flex flex-wrap gap-2">
                  {Object.entries(identityLabels).map(([key, label]) => (
                    <span key={key} className="ui-pill bg-surface">
                      {label} · {rows.filter((r) => r.analysis!.person!.identity === key).length}
                    </span>
                  ))}
                </div>
              </section>
            )}
            <section className="ui-feature-card space-y-3">
              <h2 className="text-lg font-bold">Khoảng cách định vị</h2>
              <p>Mong muốn · {p.positioning || c.industry}</p>
              {score?.topics.map((t) => (
                <div key={t.name} className="flex justify-between gap-2 border-t border-hairline pt-2">
                  <strong>{t.name}</strong>
                  <span>{t.count ? t.count + ' phản hồi gắn với cá nhân' : 'Chưa thấy liên kết'}</span>
                </div>
              ))}
              {score && score.peers.length > 0 && (
                <>
                  <h3 className="font-semibold">Lượt xuất hiện trong câu không nêu tên</h3>
                  <p>
                    {c.brand_name} · {score.metrics[0].hits} lần khớp hồ sơ
                  </p>
                  {score.peers.map((peer) => (
                    <p key={peer.name}>
                      {peer.name} · {peer.count} lần nhắc tên, chưa xác minh danh tính
                    </p>
                  ))}
                </>
              )}
            </section>
            {!!audit.person_sites?.length && (
              <section className="ui-feature-card space-y-3">
                <h2 className="text-lg font-bold">Hồ sơ công khai</h2>
                {audit.person_sites.map((site) => (
                  <div data-pdf-keep className="break-all border-t border-hairline pt-2" key={site.url}>
                    <strong>{site.url}</strong>
                    {site.readable ? (
                      <>
                        <p>
                          Tín hiệu tìm thấy ·{' '}
                          {[
                            site.name && 'Tên',
                            site.role && 'Chức danh',
                            site.organization && 'Tổ chức',
                            site.person_schema && 'Person',
                          ]
                            .filter(Boolean)
                            .join(', ') || 'Chưa thấy thông tin khớp'}
                        </p>
                        <p>sameAs · {site.same_as.join(', ') || 'Chưa thấy'}</p>
                      </>
                    ) : (
                      <p>Không đọc được hồ sơ. Không ảnh hưởng điểm.</p>
                    )}
                  </div>
                ))}
              </section>
            )}
            {score && (
              <section className="ui-feature-card space-y-2">
                <h2 className="text-lg font-bold">Nguồn liên quan · {sources.size}</h2>
                <p>
                  Đối chiếu URL và tiêu đề trích dẫn. Cần kiểm tra nội dung trước khi xác nhận thông tin.
                </p>
                {[...sources].map(([url, kind]) => (
                  <a
                    className="block break-all text-brand underline"
                    key={url}
                    href={url}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {{ owned: 'Cá nhân', organization: 'Tổ chức', external: 'Bên ngoài' }[kind]} · {url}
                  </a>
                ))}
                {rows
                  .filter((r) => r.analysis!.person!.identity === 'conflict')
                  .slice(0, 5)
                  .map((r) => (
                    <p data-pdf-keep key={r.id}>
                      {r.platform} · Cần đối chiếu “{r.analysis!.evidence_quote}”
                    </p>
                  ))}
              </section>
            )}
          </>
        )}
        {!!actions.length && (
          <section className="ui-feature-card space-y-4">
            <h2 className="text-lg font-bold">Kế hoạch 30 / 60 / 90 ngày</h2>
            <p>{audit.synthesis?.executive_summary}</p>
            {[30, 60, 90].map((day, i) => {
              const items = actions.slice(i * 2, i * 2 + 2);
              const done = items.filter((item) => audit.completed_actions?.includes(item.code)).length;
              return (
                <div key={day} data-pdf-keep className="space-y-2 border-t border-hairline pt-3">
                  <strong>
                    Ngày {day} · Hoàn thành {done}/{items.length}
                  </strong>
                  {items.map((item) => (
                    <label key={item.code} className="flex items-start gap-3">
                      {mode === 'action-plan' && (
                        <input
                          type="checkbox"
                          className="mt-1"
                          disabled={busy}
                          checked={!!audit.completed_actions?.includes(item.code)}
                          onChange={(e) => toggle(item.code, e.target.checked)}
                        />
                      )}
                      <span>
                        <strong>
                          {audit.completed_actions?.includes(item.code) ? '✓ ' : ''}
                          {item.rationale}
                        </strong>
                        <br />
                        {item.description}
                      </span>
                    </label>
                  ))}
                </div>
              );
            })}
          </section>
        )}
      </div>
    </div>
  );
}
