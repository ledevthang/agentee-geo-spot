import { useState, type ReactNode } from 'react';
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
  children,
  onEdit,
  busy,
}: {
  audit: AuditRun;
  children?: ReactNode;
  onEdit?: () => void;
  busy?: boolean;
}) {
  if (audit.config.entity_type === 'person') return null;
  const current = businessFields(audit.config);
  return (
    <section aria-label="Thông tin website" className="ui-card mb-5 p-5 sm:p-7">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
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
      <dl className="grid gap-x-8 gap-y-5 sm:grid-cols-2 lg:grid-cols-12">
        {inputs.map(([key, label, , required]) => {
          const span = required
            ? 'lg:col-span-3'
            : key === 'services' || key === 'audience'
              ? 'lg:col-span-6'
              : 'lg:col-span-4';
          return (
            <div
              key={key}
              className={`min-w-0 ${span} ${key === 'owned_products' ? 'sm:col-span-2' : ''}`}
            >
              <dt className="text-xs text-muted-ink">{label}</dt>
              <dd className="mt-1.5 whitespace-pre-line break-words text-sm font-medium leading-6">
                {current[key] || 'Chưa có thông tin'}
              </dd>
            </div>
          );
        })}
      </dl>
      {children}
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
  async function save(values: BusinessFields) {
    if (busy) return;
    setError('');
    try {
      await submit(values);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể lưu hồ sơ.');
    }
  }
  if (!editable || !editing) {
    const missing = inputs
      .filter(([key, , , required]) => required && !current[key]?.trim())
      .map(([, label]) => label);
    return (
      <BusinessSummary
        audit={audit}
        busy={busy}
        onEdit={() => {
          setFields(current);
          setError('');
          setEditing(true);
        }}
      >
        {pending && (
          <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-t border-hairline pt-5">
            <p className="text-sm text-muted-ink">
              {missing.length
                ? 'Chọn “Chỉnh sửa thông tin” để bổ sung ' + missing.join(', ') + '.'
                : 'AI chỉ tạo câu hỏi sau khi bạn xác nhận thông tin.'}
            </p>
            <button
              type="button"
              className="ui-btn-primary"
              disabled={busy || !!missing.length}
              onClick={() => void save(current)}
            >
              {busy ? 'Đang tạo câu hỏi…' : 'Xác nhận và tạo câu hỏi'}
            </button>
            {error && (
              <p role="alert" className="w-full text-sm text-red-700">
                {error}
              </p>
            )}
          </div>
        )}
      </BusinessSummary>
    );
  }
  return (
    <section aria-label="Thông tin website" className="ui-card mb-5 p-5 sm:p-7">
      <h2 className="font-semibold">Thông tin website</h2>
      <p className="mb-4 break-words text-sm text-muted-ink">{audit.config.website_url}</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save(fields);
        }}
      >
        <p className="mb-6 text-sm leading-6 text-muted-ink">
          {pending && 'AI chỉ tạo câu hỏi sau khi bạn xác nhận. '}Các mục có dấu * là bắt buộc.
        </p>
        <fieldset disabled={busy} className="grid min-w-0 gap-x-8 gap-y-6 md:grid-cols-2">
          {inputs.map(([key, label, hint, required]) => {
            const long = key === 'services' || key === 'audience';
            const rows = long ? 5 : required ? 1 : 2;
            const height = long ? 'min-h-36' : required ? 'min-h-12' : 'min-h-20';
            return (
              <label
                key={key}
                className={`flex min-w-0 flex-col gap-2.5 text-sm font-medium ${key === 'owned_products' ? 'md:col-span-2' : ''}`}
              >
                <span>
                  {label}
                  {required ? ' *' : ''}
                </span>
                <textarea
                  rows={rows}
                  name={key}
                  required={required}
                  maxLength={1500}
                  className={`ui-input h-auto min-w-0 resize-y py-3 font-normal leading-6 [field-sizing:content] ${height}`}
                  placeholder={hint}
                  value={fields[key]}
                  onChange={(e) => setFields({ ...fields, [key]: e.target.value })}
                />
              </label>
            );
          })}
        </fieldset>
        {!pending && (
          <p className="mt-6 rounded-card bg-yellow-light p-3 text-sm text-[#746019]">
            Khi lưu, bộ câu hỏi mới sẽ thay thế toàn bộ câu hỏi hiện tại, kể cả các câu đã chỉnh sửa.
          </p>
        )}
        {error && (
          <p role="alert" className="mt-3 text-sm text-red-700">
            {error}
          </p>
        )}
        <div className="mt-6 flex flex-wrap justify-end gap-3 border-t border-hairline pt-5">
          <button
            type="button"
            className="ui-btn-secondary"
            disabled={busy}
            onClick={() => {
              setError('');
              setEditing(false);
            }}
          >
            Hủy
          </button>
          <button className="ui-btn-primary" disabled={busy}>
            {busy ? 'Đang tạo câu hỏi…' : pending ? 'Xác nhận và tạo câu hỏi' : 'Lưu và tạo lại câu hỏi'}
          </button>
        </div>
      </form>
    </section>
  );
}
