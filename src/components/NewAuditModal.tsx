import {ProfileInputs} from './ProfileFields';
import { profileUrlKey, type SavedProfile } from '../lib/savedProfiles';
import type { ProfileFields } from '../lib/person';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  ArrowRight,
  Bot,
  Check,
  FileText,
  Globe2,
  ShieldCheck,
  Sparkles,
  Timer,
  X,
} from 'lucide-react';
import { BrandMark } from './BrandMark';
import {
  AUDIT_LEVELS,
  AUDIT_LEVEL_ORDER,
  AUDIT_LEVEL_TIME,
  AUDIT_PLATFORMS,
  DEFAULT_AUDIT_LEVEL,
  estimateResponseCount,
  preferredPlatformsForLevel,
  toggleAuditPlatform,
} from '../lib/auditLevels';
import type {
  AIPlatform,
  AuditLevel,
  NewAuditInput,
  ServerCapabilities,
} from '../types/audit';

interface NewAuditModalProps {
  open: boolean;
  capabilities: ServerCapabilities;
  defaultPerson?: boolean;
  profiles?: SavedProfile[];
  initialProfile?: SavedProfile;
  defaultWebsiteUrl?: string;
  onClose: () => void;
  onSubmit: (input: NewAuditInput) => Promise<void>;
}

export function NewAuditModal({
  open,
  capabilities,
  defaultWebsiteUrl = '', defaultPerson=false,
  profiles = [], initialProfile,
  onClose,
  onSubmit,
}: NewAuditModalProps) {
  const [person,setPerson] = useState(false);
  const [fields,setFields] = useState<ProfileFields>({});
  const [source, setSource] = useState<SavedProfile>();
  const [edited, setEdited] = useState(false);
  const [websiteUrl, setWebsiteUrl] = useState('');
  const [brandAliases, setBrandAliases] = useState('');
  const [brandDomains, setBrandDomains] = useState('');
  const [ownedProducts, setOwnedProducts] = useState('');
  const [auditLevel, setAuditLevel] = useState<AuditLevel>(DEFAULT_AUDIT_LEVEL);
  const [platforms, setPlatforms] = useState<AIPlatform[]>(['claude']);
  const [pending, setPending] = useState<AIPlatform | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const formBodyRef = useRef<HTMLDivElement>(null);
  const capabilitySignature = [
    capabilities.gemini,
    capabilities.chatgpt,
    capabilities.claude,
    capabilities.deepseek,
    capabilities.google_ai_mode,
    capabilities.preferred ?? '',
  ].join('|');

  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [open]);

  useEffect(() => {
    if (!error) return;
    formBodyRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  }, [error]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    setPerson(defaultPerson);
    setFields(initialProfile?.fields ?? {});
    setSource(initialProfile);
    setEdited(false);
    setWebsiteUrl(defaultWebsiteUrl);
    setBrandAliases('');
    setBrandDomains('');
    setOwnedProducts('');
    setError(null);
  }, [open, defaultWebsiteUrl, defaultPerson, initialProfile]);

  useEffect(() => {
    if (!open) return;
    setPending(null);
    setPlatforms(preferredPlatformsForLevel(auditLevel, capabilities));
  }, [open, auditLevel, capabilitySignature]);

  if (!open) return null;

  const urlKey = profileUrlKey(websiteUrl);
  const differentUrl = !!source?.key && source.key !== urlKey;
  const choices = profiles.filter(item => !urlKey || item.key === urlKey || !item.key);
  if (source && !choices.some(item => item.id === source.id)) choices.unshift(source);
  const selectProfile = (id: string) => {
    if (edited && !window.confirm('Thay thế thông tin bổ sung bạn vừa sửa?')) return;
    const next = choices.find(item => item.id === id);
    setSource(next);
    setFields(next?.fields ?? {});
    if (next?.url) setWebsiteUrl(next.url);
    setEdited(false);
    setError(null);
  };

  const selectedLevel = AUDIT_LEVELS[auditLevel];
  const availablePlatforms = AUDIT_PLATFORMS.filter((platform) => capabilities[platform.id]);
  const maxPlatforms = Math.min(selectedLevel.max_platforms, availablePlatforms.length);
  const allPlatformsSelected =
    maxPlatforms > 0 && platforms.length >= maxPlatforms;

  const togglePlatform = (platform: AIPlatform) => {
    const next = toggleAuditPlatform(platforms, platform, maxPlatforms, pending);
    setPlatforms(next.platforms);
    setPending(next.pending);
  };

  const splitList = (value: string) =>
    Array.from(
      new Set(
        value
          .split(/[,;\n]+/)
          .map((item) => item.trim())
          .filter(Boolean)
      )
    );

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (pending) return;
    setError(null);

    const trimmedUrl = websiteUrl.trim();
    if (!trimmedUrl) {
      setError('Vui lòng nhập URL website cần đánh giá.');
      return;
    }

    const candidate = /^https?:\/\//i.test(trimmedUrl) ? trimmedUrl : `https://${trimmedUrl}`;
    if (trimmedUrl) try {
      const parsed = new URL(candidate);
      if (!parsed.hostname.includes('.')) {
        setError('URL cần chứa tên miền hợp lệ (ví dụ: https://company.com).');
        return;
      }
    } catch {
      setError('Định dạng URL không hợp lệ.');
      return;
    }

    if (platforms.length === 0) {
      setError('Chưa có nền tảng AI khả dụng. Cần nạp credit hoặc bật Gemini Google Search trước khi tạo audit.');
      return;
    }

    if (person && differentUrl && !window.confirm('Website đã thay đổi. Dùng hồ sơ đã chọn cho website mới?')) return;
    setSubmitting(true);
    try {
      await onSubmit({
        website_url: trimmedUrl ? candidate : '',
        entity_type:person?'person':'business',
        ...(person && {brand_name:fields.name,market:fields.market,industry:fields.industry,
          competitors:splitList(fields.peers || ''),
          person_profile:{role:fields.role ?? '',organization:fields.organization,audience:fields.audience,
            positioning:fields.positioning,profiles:splitList(fields.profiles || '')}}),
        audit_level: auditLevel,
        platforms,
        brand_aliases: splitList(person ? fields.aliases || '' : brandAliases),
        brand_domains: person ? [] : splitList(brandDomains),
        owned_products: person ? [] : splitList(ownedProducts),
      });
      setWebsiteUrl('');
      setBrandAliases('');
      setBrandDomains('');
      setOwnedProducts('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể khởi tạo phiên đánh giá.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-stretch justify-center bg-ink/45 p-0 backdrop-blur-[3px] sm:items-center sm:p-5 no-print"
      role="dialog"
      aria-modal="true"
      aria-labelledby="new-audit-title"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[100dvh] w-full max-w-5xl flex-col overflow-hidden bg-canvas shadow-modal sm:max-h-[92vh] sm:rounded-feature lg:grid lg:grid-cols-[0.82fr_1.18fr] lg:grid-rows-[minmax(0,1fr)]">
        {/* Brand / context panel */}
        <aside className="relative hidden flex-col justify-between overflow-hidden bg-brand p-8 text-white lg:flex">
          <div className="pointer-events-none absolute -right-20 -top-24 h-64 w-64 rounded-full bg-brand-yellow/20 blur-3xl" />
          <div className="pointer-events-none absolute -bottom-24 -left-16 h-64 w-64 rounded-full bg-brand-blue/25 blur-3xl" />

          <div className="relative">
            <div className="flex items-center gap-3">
              <BrandMark size={44} />
              <div>
                <div className="font-display text-[16px] font-bold">GEOSpot</div>
                <div className="text-[9px] font-semibold uppercase tracking-[0.16em] text-white/55">
                  by Agentee
                </div>
              </div>
            </div>

            <span className="mt-10 inline-flex items-center gap-1.5 rounded-pill border border-white/20 bg-white/10 px-3 py-1 text-[11px] font-semibold text-white/85">
              <Bot className="h-3.5 w-3.5" />
              Đánh giá GEO
            </span>
            <h2 className="mt-4 font-display text-[32px] font-semibold leading-[1.12] tracking-[-0.03em]">
              Đo mức độ hiện diện của bạn trên AI Search.
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-white/65">
              {person ? 'Đo khả năng AI nhận diện và giới thiệu bạn trong lĩnh vực chuyên môn.' : 'Chỉ cần một URL. GEOSpot tự nhận diện thương hiệu, thị trường và đối thủ, rồi trả về báo cáo GEO đầy đủ.'}
            </p>

            <div className="mt-8 space-y-3">
              {[
                { icon: ShieldCheck, text: person ? 'Đối chiếu danh tính và chuyên môn' : 'Đọc website & chấm điểm kỹ thuật D1–D6' },
                { icon: Bot, text: 'Đo câu trả lời thật trên Claude / Gemini / ChatGPT' },
                { icon: FileText, text: 'Kế hoạch hành động ưu tiên + báo cáo PDF' },
              ].map((item) => (
                <div key={item.text} className="flex items-start gap-3 text-sm text-white/80">
                  <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white/10">
                    <item.icon className="h-3.5 w-3.5 text-brand-yellow" />
                  </div>
                  <span className="leading-relaxed">{item.text}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="relative mt-10 flex items-center gap-2 border-t border-white/10 pt-5 text-[11px] text-white/50">
            <Timer className="h-3.5 w-3.5" />
            Lần đánh giá đầu thường hoàn tất trong 2–30 phút tùy mức độ.
          </div>
        </aside>

        {/* Form panel */}
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex items-start justify-between border-b border-hairline px-5 py-4 sm:px-7 sm:py-5">
            <div>
              <div className="flex items-center gap-2 lg:hidden">
                <BrandMark size={32} />
                <span className="font-display text-sm font-bold text-ink">GEOSpot</span>
              </div>
              <h1 id="new-audit-title" className="mt-2 font-display text-xl font-semibold tracking-tight text-ink lg:mt-0">
                Khởi tạo phiên đánh giá GEO
              </h1>
              <p className="mt-1 text-xs leading-relaxed text-slate-ink">
                {person ? 'Chỉ cần URL website cá nhân. Bạn có thể bổ sung hồ sơ để kết quả sát hơn.' : 'Nhập website để nhận diện thương hiệu, thị trường và đối thủ.'}
              </p>
            </div>
            <button type="button" onClick={onClose} className="ui-icon-btn" aria-label="Đóng hộp thoại">
              <X className="h-4 w-4" />
            </button>
          </div>

          <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
            <div
              ref={formBodyRef}
              className="min-h-0 flex-1 space-y-6 overflow-y-auto px-5 py-5 sm:px-7"
            >
              {error && (
                <div role="alert" className="rounded-card border border-coral-light bg-coral-light/35 px-4 py-3 text-sm text-[#600000]">
                  {error}
                </div>
              )}

              <div className="flex items-center gap-3 text-sm font-semibold">
                <span className={person?'text-muted-ink':'text-brand'}>Thương hiệu</span>
                <button type="button" role="switch" aria-label="Đánh giá nhân hiệu" aria-checked={person}
                  className="flex h-7 w-12 items-center rounded-full bg-brand p-1 focus-visible:ring-2"
                  onClick={()=>{setError(null);setPerson(!person)}}>
                  <span className={'h-5 w-5 rounded-full bg-white transition-transform '+(person?'translate-x-5':'')}/>
                </button>
                <span className={person?'text-brand':'text-muted-ink'}>Nhân hiệu</span>
              </div>
              <div>
                <label htmlFor="audit-url"  className="mb-2 flex items-center gap-1 text-sm font-semibold text-ink">
                  {person ? 'Website cá nhân *' : 'Website URL *'}
                </label>
                <div className="relative">
                  <Globe2 className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-ink" />
                  <input
                    id="audit-url" required
                    type="text"
                    value={websiteUrl}
                    onChange={(event) => setWebsiteUrl(event.target.value)}
                    placeholder={person?'https://example.com':'https://company.com'}
                    autoFocus
                    className="ui-input h-12 pl-10 text-[15px]"
                  />
                </div>
                <p className="mt-1.5 text-[11px] text-muted-ink">
                  {person ? 'GEOSpot sẽ đọc website để nhận diện bạn và chuẩn bị câu hỏi.' : 'Ví dụ: https://twendeesoft.com — không cần nhập tên thương hiệu.'}
                </p>
              </div>

              {person && choices.length > 0 && (
                <div className="min-w-0 space-y-1.5">
                  <label htmlFor="saved-person" className="block text-sm font-semibold text-ink">
                    Dùng lại hồ sơ từ phiên trước <span className="font-normal text-muted-ink">(tùy chọn)</span>
                  </label>
                  <select id="saved-person" value={source?.id ?? ''} disabled={submitting}
                    onChange={event => selectProfile(event.target.value)}
                    className="ui-input h-10 w-full min-w-0 max-w-full truncate text-sm">
                    <option value="">Không dùng hồ sơ cũ</option>
                    {choices.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
                  </select>
                  {source && <p role="status" className="text-xs text-slate-ink">
                    {differentUrl ? 'Website khác với hồ sơ đã chọn. Hãy kiểm tra lại thông tin.' :
                      'Đã điền hồ sơ. Các giá trị giữ lại sẽ được dùng như thông tin bạn cung cấp cho phiên mới.'}
                  </p>}
                </div>
              )}
              {person && <details className="rounded-card border border-hairline-soft bg-surface px-4 py-3">
                <summary className="cursor-pointer text-sm font-semibold text-ink">Bổ sung thông tin để đánh giá chính xác hơn <span className="font-normal text-muted-ink">(tùy chọn)</span></summary>
                <ProfileInputs fields={fields} change={next=>{setFields(next);setEdited(true);}}/>
              </details>}
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-sm font-semibold text-ink">Mức độ đánh giá</span>
                  <span className="text-[11px] text-muted-ink">Có thể chạy lại sau</span>
                </div>
                <div className="grid gap-2 sm:grid-cols-3">
                  {AUDIT_LEVEL_ORDER.map((level) => {
                    const config = AUDIT_LEVELS[level];
                    const active = auditLevel === level;
                    return (
                      <button
                        key={level}
                        type="button"
                        onClick={() => setAuditLevel(level)}
                        aria-pressed={active}
                        className={`relative rounded-card border p-3.5 text-left transition-colors ${
                          active
                            ? 'border-brand bg-yellow-light/55'
                            : 'border-hairline bg-canvas hover:border-hairline-soft hover:bg-surface'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-[13px] font-bold text-ink">{config.label.split(' — ')[0]}</span>
                          {active && (
                            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-brand text-white">
                              <Check className="h-3 w-3" />
                            </span>
                          )}
                        </div>
                        <div className="mt-1 text-[11px] leading-relaxed text-slate-ink">
                          {person ? config.description.split(' · ').slice(0,-1).join(' · ') : config.description}
                        </div>
                        <div className="mt-2 text-[10px] font-semibold uppercase tracking-[0.1em] text-muted-ink">
                          {AUDIT_LEVEL_TIME[level]}
                        </div>
                      </button>
                    );
                  })}
                </div>
                <p className="mt-2 text-[11px] text-muted-ink">
                  {selectedLevel.label} · {person ? selectedLevel.description.split(' · ').slice(0,-1).join(' · ') : selectedLevel.description}
                </p>
              </div>

              <div>
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-sm font-semibold text-ink">Nền tảng AI</span>
                  {availablePlatforms.length > 1 && (
                    <button
                      type="button"
                      onClick={() => {
                        setPending(null);
                        setPlatforms(
                          allPlatformsSelected
                            ? []
                            : preferredPlatformsForLevel(auditLevel, capabilities)
                        );
                      }}
                      className="text-[11px] font-semibold text-brand hover:underline"
                    >
                      {allPlatformsSelected ? 'Bỏ chọn tất cả' : 'Chọn mặc định'}
                    </button>
                  )}
                </div>
                {pending && (
                  <div role="status" className="mb-2 flex items-center justify-between gap-2 rounded-card bg-yellow-light px-3 py-2 text-xs">
                    <span>Chọn một nền tảng đang được đánh dấu để thay bằng <strong>{availablePlatforms.find(p => p.id === pending)?.label}</strong>.</span>
                    <button type="button" className="font-semibold text-brand" onClick={() => setPending(null)}>Hủy</button>
                  </div>
                )}
                <div className="grid gap-2 sm:grid-cols-2">
                  {availablePlatforms.map((platform) => {
                    const active = platforms.includes(platform.id);
                    return (
                      <button
                        key={platform.id}
                        type="button"
                        onClick={() => togglePlatform(platform.id)}
                        aria-pressed={active}
                        className={`flex items-center justify-between rounded-card border px-3.5 py-2.5 text-left transition-colors ${
                          active
                            ? 'border-brand bg-yellow-light/45'
                            : pending === platform.id
                            ? 'border-brand bg-surface ring-1 ring-brand'
                            : 'border-hairline bg-canvas hover:border-hairline-soft hover:bg-surface'
                        }`}
                      >
                        <span className="flex items-center gap-2">
                          <span
                            className={`flex h-5 w-5 items-center justify-center rounded-full border ${
                              active
                                ? 'border-brand bg-brand text-white'
                                : 'border-hairline text-transparent'
                            }`}
                          >
                            <Check className="h-3 w-3" />
                          </span>
                          <span className="text-[12px] font-semibold text-ink">{platform.label}
                            {platform.id === 'google_ai_mode' && (
                              <span className="block text-xs font-normal">DataForSEO</span>
                            )}
                          </span>
                        </span>
                        {platform.id === capabilities.preferred && (
                          <span className="rounded-pill bg-teal-light px-2 py-0.5 text-[9px] font-bold uppercase tracking-[0.08em] text-brand-dark">
                            Ưu tiên
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
                <p className="mt-1.5 text-[11px] text-muted-ink">
                  {selectedLevel.label} gợi ý <strong>{selectedLevel.default_platforms}</strong> nền tảng,
                  tối đa <strong>{selectedLevel.max_platforms}</strong>; bạn có thể chọn 1–{selectedLevel.max_platforms} tùy nhu cầu
                  · dự kiến <strong>~{estimateResponseCount(auditLevel, platforms.length)} response</strong>.
                  {allPlatformsSelected && availablePlatforms.length > maxPlatforms
                    ? ' Chọn nền tảng khác để thay thế.'
                    : ' Chi phí tăng theo số nền tảng.'}
                </p>
              </div>

              {!person && <><details className="rounded-card border border-hairline-soft bg-surface px-4 py-3 text-[11px] leading-relaxed text-slate-ink">
                <summary className="cursor-pointer font-semibold text-ink">
                  Hồ sơ thương hiệu (tuỳ chọn, giúp tách đúng thương hiệu và sản phẩm con)
                </summary>
                <div className="mt-3 grid gap-3 sm:grid-cols-3">
                  <label className="block">
                    <span className="mb-1 block font-semibold text-ink">Tên gọi khác</span>
                    <input
                      value={brandAliases}
                      onChange={(event) => setBrandAliases(event.target.value)}
                      placeholder="Twendee, TwendeeSoft"
                      className="ui-input h-9 text-xs"
                    />
                  </label>
                  <label className="block">
                    <span className="mb-1 block font-semibold text-ink">Tên miền phụ</span>
                    <input
                      value={brandDomains}
                      onChange={(event) => setBrandDomains(event.target.value)}
                      placeholder="twendee.io"
                      className="ui-input h-9 text-xs"
                    />
                  </label>
                  <label className="block">
                    <span className="mb-1 block font-semibold text-ink">Sản phẩm con</span>
                    <input
                      value={ownedProducts}
                      onChange={(event) => setOwnedProducts(event.target.value)}
                      placeholder="Agentee"
                      className="ui-input h-9 text-xs"
                    />
                  </label>
                </div>
                <p className="mt-2 text-[10px] text-muted-ink">
                  Phân tách bằng dấu phẩy. Sản phẩm con không bị xếp là đối thủ; tên miền phụ được tính là nguồn của thương hiệu.
                </p>
              </details>

              <div className="rounded-card border border-hairline-soft bg-surface px-4 py-3 text-[11px] leading-relaxed text-slate-ink">
                <span className="font-semibold text-ink">Hệ thống tự nhận diện:</span> thương hiệu,
                tên gọi khác, thị trường/ngôn ngữ, ngành và đối thủ từ nội dung website và câu trả lời AI.
              </div>

              </>}
              {availablePlatforms.length === 0 && (
                <div role="alert" className="rounded-card border border-coral-light bg-coral-light/35 px-4 py-3 text-[11px] leading-relaxed text-[#600000]">
                  Chưa có nền tảng AI khả dụng. Cần nạp credit cho Claude/OpenAI/DeepSeek hoặc bật Gemini Google Search trước khi tạo audit.
                </div>
              )}

              <div className="rounded-card border border-hairline-soft bg-canvas px-4 py-4">
                <div className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-ink">
                  Quy trình đánh giá
                </div>
                <ol className="mt-3 grid grid-cols-1 gap-2 text-[11px] leading-relaxed text-slate-ink sm:grid-cols-2">
                  {[
                    'Nhập URL website',
                    person ? 'Duyệt bộ câu hỏi nhân hiệu' : 'Đọc website & chấm điểm kỹ thuật',
                    'Hỏi AI & thu thập câu trả lời',
                    'Chấm điểm & phân tích',
                    'Kế hoạch hành động & báo cáo',
                  ].map((step, index) => (
                    <li key={step} className="flex items-center gap-2">
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-teal-light font-mono text-[10px] font-bold text-brand-dark">
                        {index + 1}
                      </span>
                      <span>{step}</span>
                    </li>
                  ))}
                </ol>
              </div>
            </div>

            <div className="flex flex-col-reverse gap-2 border-t border-hairline bg-canvas px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-7">
              <div className="hidden items-center gap-1.5 text-[11px] text-muted-ink sm:flex">
                <Sparkles className="h-3.5 w-3.5 text-yellow-deep" />
                {person ? 'Mỗi lần đo mới sẽ hỏi lại AI. Bạn có thể duyệt và chỉnh sửa câu hỏi trước khi chạy.' : 'Báo cáo gồm điểm GEO, D1–D6, đối thủ, kế hoạch hành động. Hệ thống ưu tiên dùng lại kết quả gần đây; nút Đo lại AI sẽ đo mới.'}
              </div>
              <div className="flex items-center justify-end gap-2">
                <button type="button" onClick={onClose} className="ui-btn-secondary px-4 py-2.5">
                  Hủy
                </button>
                <button type="submit" disabled={!!pending || submitting || platforms.length === 0} className="ui-btn-primary px-5 py-2.5">
                  {submitting ? 'Đang khởi tạo...' : 'Bắt đầu đánh giá'}
                  {!submitting && <ArrowRight className="h-4 w-4" />}
                </button>
              </div>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
