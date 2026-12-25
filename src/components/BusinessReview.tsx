import { useId, useState, type ReactNode } from 'react';
import {
  ArrowUpRight,
  BadgeCheck,
  BriefcaseBusiness,
  Globe2,
  Languages,
  Users,
  Package,
  Tags,
  PencilLine,
  Sparkles,
  RotateCcw,
  X,
  Info,
  Plus,
  ArrowRight,
  Building2,
  type LucideIcon,
} from 'lucide-react';
import {
  canReviewBusiness,
  businessFields,
  profileTags,
  type BusinessFields,
} from '../lib/businessProfile';
import type { AuditRun } from '../types/audit';

const labels = {
  brand_name: 'Tên thương hiệu',
  industry: 'Ngành nghề',
  market: 'Thị trường mục tiêu',
  language: 'Ngôn ngữ câu hỏi',
  services: 'Sản phẩm, dịch vụ chính',
  audience: 'Khách hàng mục tiêu',
  competitors: 'Đối thủ cạnh tranh',
  brand_aliases: 'Tên gọi khác',
  owned_products: 'Sản phẩm riêng và thương hiệu con',
} satisfies Record<keyof BusinessFields, string>;
const basics = ['brand_name', 'industry', 'market', 'language'] as const;
const descriptions = ['services', 'audience'] as const;
const lists = ['competitors', 'brand_aliases', 'owned_products'] as const;
type ListKey = (typeof lists)[number];
const tones = {
  competitors: 'bg-amber-50 text-amber-900',
  brand_aliases: 'bg-lavender text-indigo-900',
  owned_products: 'bg-brand-soft text-brand',
};
const hints = {
  brand_name: 'Tên doanh nghiệp hoặc thương hiệu',
  industry: 'Ví dụ, đào tạo tiếp thị số',
  market: 'Chọn hoặc nhập thị trường',
  language: 'Chọn hoặc nhập ngôn ngữ',
  services: 'Mô tả các dịch vụ hoặc sản phẩm chính',
  audience: 'Mô tả nhóm khách hàng bạn muốn tiếp cận',
  competitors: 'Thêm đối thủ',
  brand_aliases: 'Thêm tên gọi khác',
  owned_products: 'Thêm tên sản phẩm hoặc thương hiệu con',
};
const suggestions = {
  market: [
    'Việt Nam',
    'Global',
    'Malaysia',
    'Singapore',
    'Indonesia',
    'Thái Lan',
    'Philippines',
    'Nhật Bản',
    'Hàn Quốc',
    'Trung Quốc',
    'Hoa Kỳ',
    'Anh',
    'Úc',
    'Canada',
    'Pháp',
    'Đức',
    'India',
    'Hong Kong',
    'Đài Loan',
  ],
  language: [
    'Tiếng Việt',
    'English',
    'Bahasa Melayu',
    'Bahasa Indonesia',
    'Thai',
    'Japanese',
    'Korean',
    'Chinese',
    'French',
    'German',
    'Spanish',
    'Portuguese',
    'Hindi',
    'Arabic',
  ],
};
const facts = [
  ['industry', BriefcaseBusiness],
  ['market', Globe2],
  ['language', Languages],
] as const;
const tagStyle =
  'inline-flex max-w-full items-center gap-1 rounded-full px-3 py-1 text-xs font-medium leading-5 [overflow-wrap:anywhere]';
function Website({ url }: { url: string }) {
  return /^https?:\/\//i.test(url) ? (
    <a
      className="mt-1 inline-flex max-w-full items-center gap-1 text-sm text-muted-ink hover:text-brand hover:underline"
      href={url}
      target="_blank"
      rel="noopener noreferrer"
    >
      <span className="[overflow-wrap:anywhere]">{url}</span>
      <ArrowUpRight size={15} className="shrink-0" />
    </a>
  ) : (
    <p className="text-sm text-muted-ink">{url}</p>
  );
}
function Status({ audit }: { audit: AuditRun }) {
  const pending = audit.status === 'awaiting_profile';
  if (!pending && !audit.detected_business) return null;
  const Icon = pending ? Sparkles : BadgeCheck;
  return (
    <span
      className={
        'ui-pill gap-1.5 ' +
        (pending ? 'bg-lavender text-indigo-800' : 'bg-brand-soft text-success-strong')
      }
    >
      <Icon size={14} />
      {pending ? 'Tự động nhận diện' : 'Đã xác nhận'}
    </span>
  );
}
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
  const empty = <span className="font-normal text-muted-ink">Chưa cập nhật</span>;
  return (
    <section aria-label="Thông tin website" className="ui-card mb-5 border-hairline p-5 sm:p-7">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-hairline-soft pb-5">
        <div className="flex min-w-0 items-center gap-4">
          <span
            aria-hidden="true"
            className="grid size-14 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-[#258473] to-brand-dark text-2xl font-semibold text-white shadow-sm"
          >
            {Array.from(current.brand_name.trim())[0]?.toUpperCase() || <Building2 />}
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="text-xl font-semibold text-ink-deep [overflow-wrap:anywhere] sm:text-2xl">
                {current.brand_name || 'Thông tin website'}
              </h2>
              <Status audit={audit} />
            </div>
            <Website url={audit.config.website_url} />
          </div>
        </div>
        {onEdit && canReviewBusiness(audit) && (
          <button type="button" disabled={busy} className="ui-btn-secondary text-brand" onClick={onEdit}>
            <PencilLine size={16} />
            Chỉnh sửa thông tin
          </button>
        )}
      </div>
      <dl className="grid grid-cols-2 gap-5 py-6 md:grid-cols-4">
        {facts.map(([key, Icon]) => (
          <div key={key} className={'min-w-0 ' + (key === 'industry' ? 'col-span-2' : '')}>
            <dt className="flex items-center gap-2 text-xs font-medium text-muted-ink">
              <Icon size={16} className="shrink-0 text-brand-blue" />
              {labels[key]}
            </dt>
            <dd className="mt-2 text-sm font-semibold leading-6 [overflow-wrap:anywhere]">
              {current[key] || empty}
            </dd>
          </div>
        ))}
      </dl>
      <dl className="grid gap-4 md:grid-cols-2">
        {descriptions.map((key) => {
          const Icon = key === 'services' ? Package : Users;
          return (
            <div key={key} className="min-w-0 rounded-2xl bg-[#f1f8f5] p-5">
              <dt className="flex items-center gap-2.5 text-sm font-semibold text-brand-dark">
                <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-white text-brand ring-1 ring-brand/5">
                  <Icon size={17} />
                </span>
                {labels[key]}
              </dt>
              <dd className="mt-3 whitespace-pre-line text-sm leading-6 text-charcoal [overflow-wrap:anywhere]">
                {current[key] || empty}
              </dd>
            </div>
          );
        })}
      </dl>
      <dl className="mt-6 grid gap-4">
        {lists.map((key) => (
          <div key={key} className="grid min-w-0 items-baseline gap-2 sm:grid-cols-[15rem_1fr]">
            <dt className="text-sm font-medium text-slate-ink">{labels[key]}</dt>
            <dd className="flex min-w-0 flex-wrap gap-2 text-sm">
              {audit.config[key]?.length
                ? audit.config[key].map((tag, i) => (
                    <span key={i} className={tagStyle + ' ' + tones[key]}>
                      {tag}
                    </span>
                  ))
                : empty}
            </dd>
          </div>
        ))}
      </dl>
      {children}
    </section>
  );
}

function Group({
  number,
  title,
  icon: Icon,
  children,
}: {
  number: string;
  title: string;
  icon: LucideIcon;
  children: ReactNode;
}) {
  return (
    <section className="mt-8">
      <h3 className="mb-5 flex items-center gap-3 font-semibold text-brand-dark">
        <span className="grid size-8 place-items-center rounded-xl bg-brand-soft text-xs font-bold text-brand">
          {number}
        </span>
        {title}
        <span className="h-px flex-1 bg-hairline-soft" />
        <Icon size={18} className="text-brand-blue" />
      </h3>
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
  const uid = useId();
  const [fields, setFields] = useState(() => businessFields(audit.config));
  const [drafts, setDrafts] = useState<Partial<Record<ListKey, string>>>({});
  const [error, setError] = useState('');
  const current = businessFields(audit.config);
  const editable = canReviewBusiness(audit);
  const pending = editable && audit.status === 'awaiting_profile';
  const original = audit.detected_business ?? current;
  const hasOriginal = pending || !!audit.detected_business;
  function reset(next: BusinessFields) {
    setFields(next);
    setDrafts({});
    setError('');
  }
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
    const missing = basics.filter((key) => !current[key]?.trim()).map((key) => labels[key]);
    return (
      <BusinessSummary
        audit={audit}
        busy={busy}
        onEdit={() => {
          reset(current);
          setEditing(true);
        }}
      >
        {pending && (
          <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-t border-hairline pt-5">
            <p className="flex items-start gap-2 text-sm leading-6 text-muted-ink">
              <Info size={16} className="mt-1 shrink-0" />
              {missing.length
                ? 'Chọn “Chỉnh sửa thông tin” để bổ sung ' + missing.join(', ') + '.'
                : 'AI chỉ tạo câu hỏi sau khi bạn xác nhận thông tin.'}
            </p>
            <button
              type="button"
              className="ui-btn-primary w-full sm:w-auto"
              disabled={busy || !!missing.length}
              onClick={() => void save(current)}
            >
              {busy ? 'Đang tạo câu hỏi…' : 'Xác nhận và tạo câu hỏi'}
              <ArrowRight size={16} />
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
  const values = { ...fields };
  for (const key of lists)
    if (drafts[key]?.trim()) values[key] = profileTags(fields[key] + ',' + drafts[key]).join(', ');
  const changed = (key: keyof BusinessFields) => values[key] !== original[key];
  const dirty = (Object.keys(labels) as (keyof BusinessFields)[]).some(changed);
  const mark = (key: keyof BusinessFields) =>
    changed(key) ? (
      <span className="ml-2 rounded-full bg-yellow-light px-2 py-0.5 text-xs font-medium text-[#74560e]">
        Đã sửa
      </span>
    ) : null;
  const control = 'ui-input min-w-0 rounded-xl px-4 font-normal focus:border-brand focus:ring-brand/15 ';
  function commit(key: ListKey) {
    setFields((prev) => ({ ...prev, [key]: values[key] }));
    setDrafts((prev) => ({ ...prev, [key]: '' }));
  }
  return (
    <section
      aria-label="Chỉnh sửa hồ sơ doanh nghiệp"
      className="ui-card mb-5 border-hairline px-5 pt-6 sm:px-8 sm:pt-8"
    >
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-xl font-semibold">Chỉnh sửa hồ sơ doanh nghiệp</h2>
          <Website url={audit.config.website_url} />
        </div>
        <button
          type="button"
          className="ui-btn-ghost text-brand"
          disabled={busy || !dirty}
          onClick={() => reset(original)}
        >
          <RotateCcw size={15} />
          {hasOriginal ? 'Khôi phục thông tin ban đầu' : 'Hoàn tác thay đổi'}
        </button>
      </header>
      <p className="mt-3 text-sm leading-6 text-muted-ink">
        AI dùng hồ sơ này để tạo câu hỏi đánh giá. Các mục có dấu * là bắt buộc.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save(values);
        }}
      >
        <fieldset disabled={busy} className="min-w-0">
          <Group number="01" title="Thông tin cơ bản" icon={Building2}>
            <div className="grid gap-x-8 gap-y-6 md:grid-cols-2">
              {basics.map((key) => (
                <div key={key} className="min-w-0">
                  <label htmlFor={uid + key} className="mb-2.5 block text-sm font-medium">
                    {labels[key]} *{mark(key)}
                  </label>
                  <input
                    id={uid + key}
                    name={key}
                    required
                    maxLength={1500}
                    className={control + 'h-12'}
                    placeholder={hints[key]}
                    value={fields[key]}
                    list={key in suggestions ? uid + key + '-list' : undefined}
                    onChange={(e) => setFields({ ...fields, [key]: e.target.value })}
                  />
                  {(key === 'language' || key === 'market') && (
                    <datalist id={uid + key + '-list'}>
                      {suggestions[key].map((value) => (
                        <option key={value} value={value} />
                      ))}
                    </datalist>
                  )}
                </div>
              ))}
            </div>
          </Group>
          <Group number="02" title="Sản phẩm và khách hàng" icon={Users}>
            <div className="grid gap-x-8 gap-y-6 md:grid-cols-2">
              {descriptions.map((key) => (
                <label key={key} className="flex min-w-0 flex-col gap-2.5 text-sm font-medium">
                  <span>
                    {labels[key]}
                    {mark(key)}
                  </span>
                  <textarea
                    rows={5}
                    name={key}
                    maxLength={1500}
                    className={
                      control + 'h-auto min-h-36 resize-y py-3 leading-6 [field-sizing:content]'
                    }
                    placeholder={hints[key]}
                    value={fields[key]}
                    onChange={(e) => setFields({ ...fields, [key]: e.target.value })}
                  />
                </label>
              ))}
            </div>
          </Group>
          <Group number="03" title="Nhận diện thương hiệu" icon={Tags}>
            <p className="-mt-2 mb-5 text-sm text-muted-ink">
              Nhấn Enter để thêm từng tên hoặc dán danh sách cách nhau bằng dấu phẩy.
            </p>
            <div className="grid gap-6">
              {lists.map((key) => {
                const tags = profileTags(fields[key]);
                return (
                  <div key={key} className="min-w-0">
                    <label htmlFor={uid + key} className="mb-2.5 block text-sm font-medium">
                      {labels[key]}
                      {mark(key)}
                    </label>
                    <div className="flex min-h-12 flex-wrap items-center gap-2 rounded-xl border border-hairline bg-white px-3 py-2 focus-within:border-brand focus-within:ring-2 focus-within:ring-brand/15">
                      {tags.map((tag) => (
                        <span key={tag} className={tagStyle + ' ' + tones[key]}>
                          {tag}
                          <button
                            type="button"
                            aria-label={'Xóa ' + tag}
                            className="shrink-0 rounded-full p-1 hover:bg-black/10"
                            onClick={() =>
                              setFields({ ...fields, [key]: tags.filter((v) => v !== tag).join(', ') })
                            }
                          >
                            <X size={13} />
                          </button>
                        </span>
                      ))}
                      <div className="flex min-w-0 basis-44 items-center gap-2 px-1 text-muted-ink grow">
                        <Plus size={15} className="shrink-0" />
                        <input
                          id={uid + key}
                          name={key}
                          className="min-w-0 flex-1 py-1 text-sm text-ink outline-none"
                          placeholder={hints[key]}
                          value={drafts[key] ?? ''}
                          onChange={(e) => setDrafts({ ...drafts, [key]: e.target.value })}
                          onBlur={() => commit(key)}
                          onKeyDown={(e) => {
                            if (!e.nativeEvent.isComposing && ['Enter', ',', ';'].includes(e.key)) {
                              e.preventDefault();
                              commit(key);
                            }
                          }}
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </Group>
        </fieldset>
        <footer className="sticky bottom-0 z-10 mt-8 flex flex-wrap items-center justify-end gap-3 border-t border-hairline bg-white/95 py-4 backdrop-blur">
          {!pending && (
            <p className="mr-auto flex-1 basis-72 text-sm text-slate-ink">
              Bộ câu hỏi mới sẽ thay thế các câu hiện tại, kể cả những câu đã chỉnh sửa.
            </p>
          )}
          {error && (
            <p role="alert" className="w-full text-sm text-red-700">
              {error}
            </p>
          )}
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
          <button className="ui-btn-primary whitespace-normal" disabled={busy}>
            {busy ? 'Đang tạo câu hỏi…' : pending ? 'Xác nhận và tạo câu hỏi' : 'Lưu và tạo lại câu hỏi'}
          </button>
        </footer>
      </form>
    </section>
  );
}
