import { useEffect, useRef, useState } from 'react';
import { businessFields, type BusinessFields } from '../lib/businessProfile';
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

export function BusinessReview({
  audit,
  close,
  submit,
}: {
  audit: AuditRun;
  close: () => void;
  submit: (fields: BusinessFields) => Promise<void>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [fields, setFields] = useState(() => businessFields(audit.config));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const editing = audit.questions.length > 0;
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      aria-labelledby="business-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
      className="m-auto w-[min(44rem,94vw)] max-h-[90dvh] rounded-feature bg-surface text-ink shadow-2xl backdrop:bg-black/40"
    >
      <form
        className="p-5 sm:p-7"
        onSubmit={async (e) => {
          e.preventDefault();
          if (
            busy ||
            (editing &&
              !window.confirm(
                'Bộ câu hỏi mới sẽ thay thế toàn bộ câu hỏi hiện tại, kể cả các chỉnh sửa. Tiếp tục?',
              ))
          )
            return;
          setBusy(true);
          setError('');
          try {
            await submit(fields);
          } catch (err) {
            setError(err instanceof Error ? err.message : 'Không thể lưu hồ sơ.');
            setBusy(false);
          }
        }}
      >
        <h2 id="business-title" className="text-xl font-semibold">
          {editing ? 'Chỉnh sửa' : 'Xác nhận'} hồ sơ doanh nghiệp
        </h2>
        <p className="mt-2 text-sm text-muted-ink break-words">{audit.config.website_url}</p>
        <p className="mt-2 text-sm">
          Kiểm tra thông tin nhận diện từ website. AI sẽ dùng hồ sơ này để tạo câu hỏi. Các mục có dấu *
          là bắt buộc.
        </p>
        <fieldset disabled={busy} className="my-5 grid gap-4 sm:grid-cols-2">
          {inputs.map(([key, label, hint, required]) => (
            <label
              key={key}
              className={'text-sm font-medium ' + (key === 'owned_products' ? 'sm:col-span-2' : '')}
            >
              {label}
              {required ? ' *' : ''}
              <textarea
                rows={['services', 'audience', 'industry'].includes(key) ? 2 : 1}
                name={key}
                required={required}
                maxLength={1500}
                className="ui-input mt-1 h-auto min-h-11 w-full py-2 font-normal"
                placeholder={hint}
                value={fields[key]}
                onChange={(e) => setFields({ ...fields, [key]: e.target.value })}
              />
            </label>
          ))}
        </fieldset>
        {error && (
          <p role="alert" className="mb-3 text-sm text-red-700">
            {error}
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className="ui-btn-secondary" onClick={close} disabled={busy}>
            {editing ? 'Hủy' : 'Để sau'}
          </button>
          <button className="ui-btn-primary" disabled={busy}>
            {busy
              ? 'Đang chuẩn bị câu hỏi…'
              : editing
                ? 'Lưu và tạo lại câu hỏi'
                : 'Xác nhận và tạo câu hỏi'}
          </button>
        </div>
      </form>
    </dialog>
  );
}
