import type { AuditRun } from '../types/audit';
import { missingFields, requiredFields } from '../lib/personV2';
import { identityLabels, profileFields } from '../lib/person';
export function PersonDetails({ audit, report = false }: { audit: AuditRun; report?: boolean }) {
  const c = audit.config,
    p = c.person_profile!,
    score = audit.scores?.personal;
  const rows = audit.responses.filter(
    (r) =>
      r.run_index <= c.repeat_count &&
      r.status === 'success' &&
      r.analysis?.person &&
      audit.questions.some(
        (q) =>
          q.id === r.question_id &&
          (!c.person_questions || q.has_brand_name) &&
          q.approved &&
          !q.validation_flags?.length,
      ),
  );
  const sources = new Map(
    rows.flatMap((r) => r.analysis!.person!.sources.map((s) => [s.url, s.kind] as const)),
  );
  const actions = audit.synthesis?.action_plan ?? [];
  return (
    <div className="space-y-5 text-sm leading-relaxed text-ink">
      <p className="text-slate-ink">
        {[c.brand_name, p.role, p.organization, c.market].filter(Boolean).join(' · ')} ·{' '}
        {p.provenance === 'website'
          ? 'Dữ liệu từ website'
          : p.provenance === 'mixed'
            ? 'Hồ sơ tự khai và thông tin từ website'
            : 'Hồ sơ tự khai'}
        , chưa xác minh.
        {c.brand_aliases.length > 0 && ' Tên khác · ' + c.brand_aliases.join(', ')}
      </p>
      {c.person_version && (
        <p>
          Nhân hiệu V2 · Hồ sơ bắt buộc{' '}
          {Object.keys(requiredFields).length - missingFields(profileFields(c)).length}/
          {Object.keys(requiredFields).length} · {p.confirmed ? 'Đã xác nhận' : 'Chưa xác nhận'} · Không
          cộng vào điểm AI
        </p>
      )}
      <div className={report ? 'space-y-5' : 'grid gap-4 lg:grid-cols-2'}>
        {score && (
          <section className="ui-feature-card space-y-4">
            <h2 className="font-display text-lg font-semibold tracking-tight">Hiện diện trên AI</h2>
            {c.person_questions && (
              <p>
                Điểm dựa trên câu trực tiếp và so sánh có nêu danh tính. Ba nhóm ẩn danh chỉ dùng để đối
                chiếu trong tab Bằng chứng.
              </p>
            )}
            {score.metrics.map((m) => (
              <div data-pdf-keep key={m.label}>
                <div className="flex justify-between gap-2">
                  <strong>
                    {m.label} · {m.weight}%
                  </strong>
                  <strong>
                    {m.value ?? 'Chưa đủ dữ liệu'}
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
              Điểm tổng dùng tỷ lệ chưa làm tròn của từng nhóm. Cần đủ dữ liệu đối chiếu và ít nhất một
              phản hồi hợp lệ ở mỗi nhóm. {score.expected > score.count && 'Mẫu chưa đầy đủ.'}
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
          <h2 className="font-display text-lg font-semibold tracking-tight">Khoảng cách định vị</h2>
          <p>Mong muốn · {p.positioning || c.industry || 'Chưa cung cấp'}</p>
          {score?.topics.map((t) => (
            <div key={t.name} className="flex justify-between gap-2 border-t border-hairline pt-2">
              <strong>{t.name}</strong>
              <span>{t.count ? t.count + ' phản hồi gắn với cá nhân' : 'Chưa thấy liên kết'}</span>
            </div>
          ))}
          {c.person_version &&
            rows
              .filter(
                (r) => r.analysis?.person?.positioning_quote || r.analysis?.person?.expertise_quote,
              )
              .slice(0, 6)
              .map((r) => (
                <p data-pdf-keep key={r.id}>
                  {r.platform} · “
                  {r.analysis!.person!.positioning_quote || r.analysis!.person!.expertise_quote}”
                </p>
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
            <h2 className="font-display text-lg font-semibold tracking-tight">Hồ sơ công khai</h2>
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
            <h2 className="font-display text-lg font-semibold tracking-tight">
              Nguồn liên quan · {sources.size}
            </h2>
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
                  {r.platform} · Cần đối chiếu <span translate="no">“{r.analysis!.evidence_quote}”</span>
                </p>
              ))}
          </section>
        )}
      </div>
      {!!actions.length && (
        <section className="ui-feature-card space-y-4">
          <h2 className="font-display text-lg font-semibold tracking-tight">
            Kế hoạch 30 / 60 / 90 ngày
          </h2>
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
                  <div key={item.code} className="flex items-start gap-3">
                    <span>
                      <strong>
                        {audit.completed_actions?.includes(item.code) ? '✓ ' : ''}
                        {item.rationale}
                      </strong>
                      <br />
                      {item.description}
                    </span>
                  </div>
                ))}
              </div>
            );
          })}
        </section>
      )}
    </div>
  );
}
