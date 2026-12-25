import { useState } from 'react';
import { canReviewBusiness, businessFields, type BusinessFields } from '../lib/businessProfile';
import type { AuditRun } from '../types/audit';

const inputs: [keyof BusinessFields, string, string, boolean?][] = [
  ['brand_name', 'Tên thương hiệu', 'Marketing365', true],
  ['industry', 'Ngành nghề', 'Đào tạo tiếp thị số', true],
  ['market', 'Thị trường mục tiêu', 'Việt Nam', true],
  ['language', 'Ngôn ngữ câu hỏi', 'Tiếng Việt', true],
  ['services', 'Sản phẩm, dịch vụ chính', 'Khóa học SEO, tư vấn nội dung'],
  ['audience', 'Khách hàng mục tiêu', 'Chủ doanh nghiệp nhỏ, nhân viên marketing'],
  ['competitors', 'Đối thủ cạnh tranh', 'Tên các đối thủ, cách nhau bằng dấu phẩy'],
  ['brand_aliases', 'Tên gọi khác của thương hiệu', 'Các tên khác, cách nhau bằng dấu phẩy'],
  [
    'owned_products',
    'Tên riêng của sản phẩm hoặc thương hiệu con',
    'Chỉ nhập tên riêng dùng để nhận diện thương hiệu',
  ],
];

export function BusinessSummary({
  audit,
  onEdit,
  busy,
}: {
  audit: AuditRun;
  onEdit?: () => void;
  busy?: boolean;
}) {
  if (audit.config.entity_type === 'person') return null;
  const current = businessFields(audit.config);
  const details = (items: typeof inputs) => (
    <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {items.map(([key, label]) => (
        <div key={key} className="min-w-0">
          <dt className="text-xs text-muted-ink">{label}</dt>
          <dd className="mt-1 break-words text-sm font-medium">{current[key] || 'Chưa có thông tin'}</dd>
        </div>
      ))}
    </dl>
  );
  return (
    <section aria-label="Thông tin website" className="ui-card mb-5 p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-semibold">Thông tin website</h2>
          <p className="break-words text-sm text-muted-ink">{audit.config.website_url}</p>
        </div>
        {onEdit && canReviewBusiness(audit) && (
          <button type="button" disabled={busy} className="ui-btn-secondary" onClick={onEdit}>
            Chỉnh sửa thông tin
          </button>
        )}
      </div>
      {details(inputs.slice(0, 4))}
      <details className="mt-4 border-t border-hairline pt-3">
        <summary className="cursor-pointer text-sm font-medium text-brand-dark">
          Sản phẩm, khách hàng, đối thủ và tên gọi khác
        </summary>
        <div className="mt-3">{details(inputs.slice(4))}</div>
      </details>
    </section>
  );
}

export function BusinessReview({
  audit,
  busy,
  editing,
  setEditing,
  submit,
}: {
  audit: AuditRun;
  busy: boolean;
  editing: boolean;
  setEditing: (next: boolean) => void;
  submit: (fields: BusinessFields) => Promise<void>;
}) {
  const [fields, setFields] = useState(() => businessFields(audit.config));
  const [error, setError] = useState('');
  const current = businessFields(audit.config);
  const editable = canReviewBusiness(audit);
  const pending = editable && audit.status === 'awaiting_profile';
  if (!editable || (!pending && !editing)) {
    return (
      <BusinessSummary
        audit={audit}
        busy={busy}
        onEdit={() => {
          setFields(current);
          setError('');
          setEditing(true);
        }}
      />
    );
  }
  return (
    <section aria-label="Thông tin website" className="ui-card mb-5 p-5">
      <h2 className="font-semibold">Thông tin website</h2>
      <p className="mb-4 break-words text-sm text-muted-ink">{audit.config.website_url}</p>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy) return;
          setError('');
          try {
            await submit(fields);
          } catch (err) {
            setError(err instanceof Error ? err.message : 'Không thể lưu hồ sơ.');
          }
        }}
      >
        {pending && (
          <p className="mb-4 text-sm">
            Kiểm tra và chỉnh sửa thông tin nhận diện từ website. AI chỉ tạo câu hỏi sau khi bạn xác
            nhận.
          </p>
        )}
        <fieldset disabled={busy} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {inputs.map(([key, label, hint, required]) => (
            <label key={key} className="text-sm font-medium">
              {label}
              {required ? ' *' : ''}
              <textarea
                rows={2}
                name={key}
                required={required}
                maxLength={1500}
                className="ui-input mt-1 h-auto w-full py-2 font-normal"
                placeholder={hint}
                value={fields[key]}
                onChange={(e) => setFields({ ...fields, [key]: e.target.value })}
              />
            </label>
          ))}
        </fieldset>
        <p className="mt-4 text-sm text-muted-ink">Các mục có dấu * là bắt buộc.</p>
        {!pending && (
          <p className="mt-2 rounded-card bg-yellow-light p-3 text-sm text-[#746019]">
            Khi lưu, bộ câu hỏi mới sẽ thay thế toàn bộ câu hỏi hiện tại, kể cả các câu đã chỉnh sửa.
          </p>
        )}
        {error && (
          <p role="alert" className="mt-3 text-sm text-red-700">
            {error}
          </p>
        )}
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          {!pending && (
            <button
              type="button"
              className="ui-btn-secondary"
              disabled={busy}
              onClick={() => setEditing(false)}
            >
              Hủy
            </button>
          )}
          <button className="ui-btn-primary" disabled={busy}>
            {busy ? 'Đang tạo câu hỏi…' : pending ? 'Xác nhận và tạo câu hỏi' : 'Lưu và tạo lại câu hỏi'}
          </button>
        </div>
      </form>
    </section>
  );
}
