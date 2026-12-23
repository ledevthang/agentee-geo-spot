import { reviewIssue,reviewSet } from '../lib/personV2';
import {ProfileInputs} from './ProfileFields';
import {profileLabels,profileFields,type ProfileFields} from '../lib/person';
import { categoryFor, groupFor, groupLabels, personScope } from '../lib/person';
import { useEffect, useState } from 'react';
import { Languages, Play, Plus, RefreshCw, Save, Trash2 } from 'lucide-react';
import { CATEGORY_LABELS, VISIBILITY_LEVEL_LABELS } from '../lib/scoring';
import { validateQuestionBrandScope } from '../lib/brandLeak';
import { getAuditLevelConfig, inferAuditLevel } from '../lib/auditLevels';
import type {
  AuditQuestion,
  AuditRun,
  QuestionCategory,
  VisibilityLevel,
} from '../types/audit';

interface QuestionsTabProps {
  audit: AuditRun;
  onSaveQuestions: (questions: AuditQuestion[]) => Promise<boolean>;
  onEditProfile?:()=>void;
  onRegenerateOne?:(id:string)=>void;
  onRegenerate: (fields?:ProfileFields) => Promise<void>;
  onTranslateQuestions: () => Promise<void>;
  onRunCollection: () => Promise<void>;
  busyAction: string | null;
}

const CATEGORIES: QuestionCategory[] = [
  'brand',
  'comparison',
  'category',
  'buying_advice',
  'problem_solving',
];

export function QuestionsTab({
  audit,
  onSaveQuestions,
  onEditProfile,onRegenerateOne,
  onRegenerate,
  onTranslateQuestions,
  onRunCollection,
  busyAction,
}: QuestionsTabProps) {
  const [draft, setDraft] = useState<AuditQuestion[]>(audit.questions);
  const [dirty, setDirty] = useState(false);
  const shared=audit.config.person_questions==='brand'
  const person = audit.config.entity_type === 'person' && !shared;
  const readOnly=shared&&(audit.status!=='awaiting_approval'||audit.responses.length>0)
  const issue=shared?reviewIssue(audit.config,draft):''
  const validate=(next:AuditQuestion[])=>shared?reviewSet(audit.config,audit.questions,next):next;
  const [fields,setFields]=useState<ProfileFields|null>(null);
  const profile=audit.config.person_profile;
  const missing=profile?.missing?.map(key=>profileLabels[key as keyof ProfileFields]).filter(Boolean)??[];
  const editable=person && audit.status==='awaiting_approval'&&!audit.responses.length;
  const regenerate=(next?:ProfileFields)=>{
    if((next||dirty||person||shared) && !window.confirm('Tạo lại câu hỏi sẽ thay thế các câu đã chỉnh sửa. Tiếp tục?'))return;
    void onRegenerate(next);
  };
  const [catFilter, setCatFilter] = useState<'ALL' | QuestionCategory | keyof typeof groupLabels>('ALL');
  const [newGroup, setNewGroup] = useState<keyof typeof groupLabels>('discovery');
  const filterKey = (q: AuditQuestion) => person ? groupFor(q.category, q.person_group) : q.category;
  const labels = person ? groupLabels : CATEGORY_LABELS;
  const choices = person ? Object.keys(groupLabels) as (keyof typeof groupLabels)[] : CATEGORIES;
  const [newText, setNewText] = useState('');
  const [newCategory, setNewCategory] = useState<QuestionCategory>('category');
  const [newMaxLevel, setNewMaxLevel] = useState<VisibilityLevel>('recommended');

  useEffect(() => {
    setFields(null);
    setDraft(audit.questions);
    setDirty(false);
  }, [audit.id, audit.questions]);

  const approvedCount = draft.filter((q) => q.approved).length;
  const brandedCount = draft.filter((q) => q.has_brand_name && q.approved).length;
  const unbrandedCount = draft.filter((q) => !q.has_brand_name && q.approved).length;
  const translatedCount = draft.filter((q) => q.text_vi).length;
  const translateLabel =
    busyAction === 'translate-questions'
      ? 'Đang dịch...'
      : draft.length > 0 && translatedCount === draft.length
        ? 'Dịch lại'
        : 'Dịch sang tiếng Việt';

  const brandScopeFor = (text: string, category: QuestionCategory) =>
    audit.config.entity_type==='person' ? personScope(audit.config,text,category) : validateQuestionBrandScope({
      text,
      category,
      brandName: audit.config.brand_name,
      brandAliases: audit.config.brand_aliases,
      websiteUrl: audit.config.website_url,
      brandDomains: audit.config.brand_domains,
      ownedProducts: audit.config.owned_products,
    });

  const updateItem = (id: string, patch: Partial<AuditQuestion>) => {
    setDraft((prev) =>
      validate(prev.map((q) => {
        if (q.id !== id) return q;
        const next = { ...q, ...patch };
        if (patch.text !== undefined) {
          next.text_vi = undefined;
        }
        const scope = brandScopeFor(next.text, next.category);
        next.has_brand_name = scope.hasBrandName;
        next.validation_flags = scope.flags.length > 0 ? scope.flags : undefined;
        if (scope.flags.length > 0) {
          next.approved = false;
        } else if (patch.approved === true) {
          next.approved = true;
        }
        return next;
      }))
    );
    setDirty(true);
  };

  const deleteItem = (id: string) => {
    setDraft((prev) => validate(prev.filter((q) => q.id !== id)));
    setDirty(true);
  };

  const maxQuestions = getAuditLevelConfig(inferAuditLevel(audit.config)).question_count;
  const addCustomQuestion = () => {
    const trimmed = newText.trim();
    if (!trimmed || draft.length >= maxQuestions) return;
    const category = person ? categoryFor(newGroup) : newCategory;
    const scope = brandScopeFor(trimmed, category);
    const item: AuditQuestion = {
      id: `q-custom-${Date.now()}`,
      text: trimmed,
      category,
      person_group: person ? newGroup : undefined,
      has_brand_name: scope.hasBrandName,
      validation_flags: scope.flags.length > 0 ? scope.flags : undefined,
      max_level: newMaxLevel,
      approved: scope.flags.length === 0,
    };
    setDraft((prev) => validate([...prev, item]));
    if(shared&&catFilter!=='ALL')setCatFilter(category);
    setNewText('');
    setDirty(true);
  };

  const handleSaveAndRun = async () => {
    if (dirty) {
      if(!await onSaveQuestions(draft))return;
    }
    await onRunCollection();
  };

  const visibleQuestions = draft.filter((q) =>
    catFilter === 'ALL' ? true : filterKey(q) === catFilter
  );

  return (
    <div className="space-y-5">
      {editable&&<section className="ui-feature-card space-y-3 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-lg font-semibold">{profile?.missing?.includes('name')?'Chưa xác định được người cần đánh giá':audit.config.brand_name}</h2>
        <button type="button" className="ui-btn-secondary" disabled={!!busyAction} onClick={()=>setFields(fields?null:profileFields(audit.config))}>{fields?'Đóng':missing.length?'Bổ sung thông tin':'Xem và sửa hồ sơ'}</button></div>
        {(!!missing.length||profile?.unreadable)&&<div role="status" className="rounded-card bg-yellow-light p-3 text-sm text-[#746019]">
        {profile?.unreadable&&<strong>Không đọc được website. </strong>}
        {!!missing.length&&<p>Nên bổ sung để đánh giá sát hơn: {missing.join(', ')}.</p>}
        <p>Bạn vẫn có thể chạy AI. Chỉ số thiếu căn cứ đối chiếu sẽ hiển thị “Chưa đủ dữ liệu”.</p></div>}
        {fields&&<><ProfileInputs fields={fields} change={setFields} sources={profile?.sources}/>
          <button type="button" disabled={!!busyAction} className="ui-btn-primary" onClick={()=>regenerate(fields)}>Lưu và tạo lại câu hỏi</button></>}
      </section>}
      <div className="ui-feature-card">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <span className="ui-label">Bộ câu hỏi</span>
            <h2 className="mt-1 font-display text-xl font-semibold tracking-tight text-ink">
              Bộ câu hỏi đánh giá
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-ink">
              {person?'Rà soát câu hỏi theo hồ sơ đã nhận diện. Bạn có thể sửa hoặc thêm câu trước khi chạy AI.':'Duyệt câu hỏi trước khi gửi AI. Có thể sửa, thêm hoặc sinh lại. Bản dịch tiếng Việt chỉ để đọc.'}
            </p>
            {shared&&<p className="mt-1 text-xs text-slate-ink">{audit.config.brand_name} · {profile?.role} · Câu trực tiếp và so sánh cần thêm chức danh, nghệ danh, công ty hoặc dự án.</p>}
            {issue&&!readOnly&&<p role="status" className="mt-2 text-xs text-red-700">{issue}</p>}
            <div className="mt-3 flex flex-wrap gap-1.5">
              <span className="ui-pill bg-teal-light text-slate-ink">{approvedCount}/{draft.length} đã duyệt</span>
              <span className="ui-pill bg-rose-light text-[#600000]">{person?'Đích danh':'Đã biết thương hiệu'} {brandedCount}</span>
              <span className="ui-pill bg-coral-light text-[#600000]">{person?'Không nêu tên':'Chưa biết thương hiệu'} {unbrandedCount}</span>
              <span className="ui-pill bg-surface text-slate-ink">
                {audit.config.repeat_count}× · {audit.config.platforms.length} AI ·{' '}
                {approvedCount * audit.config.repeat_count * audit.config.platforms.length} lượt gọi
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {shared&&!readOnly&&<button type="button" disabled={!!busyAction||dirty} className="ui-btn-secondary" onClick={onEditProfile}>Sửa hồ sơ</button>}
            <button
              type="button"
              onClick={onTranslateQuestions}
              disabled={busyAction !== null || (shared&&dirty)}
              className="ui-btn-secondary"
            >
              <Languages className="h-3.5 w-3.5" />
              <span>{translateLabel}</span>
            </button>
            {!readOnly&&<><button type="button" onClick={()=>regenerate()} disabled={busyAction !== null} className="ui-btn-secondary">
              <RefreshCw className="h-3.5 w-3.5" />
              <span>{person?'Tạo lại câu hỏi':'Sinh lại bằng AI'}</span>
            </button>
            {dirty && (
              <button type="button" onClick={() => onSaveQuestions(draft)} disabled={busyAction !== null} className="ui-btn-secondary">
                <Save className="h-3.5 w-3.5" />
                <span>Lưu chỉnh sửa</span>
              </button>
            )}
            <button type="button" onClick={handleSaveAndRun} disabled={busyAction !== null || approvedCount === 0 || !!issue} className="ui-btn-primary">
              <Play className="h-3.5 w-3.5" />
              <span>Duyệt & chạy thu thập AI</span>
            </button></>}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1 rounded-pill border border-hairline bg-canvas p-1 w-fit">
        <button type="button" aria-pressed={catFilter === 'ALL'} onClick={() => setCatFilter('ALL')} className={`ui-tab ${catFilter === 'ALL' ? 'ui-tab-active' : ''}`}>
          Tất cả ({draft.length})
        </button>
        {choices.map((category) => {
          const count = draft.filter((question) => filterKey(question) === category).length;
          return (
            <button key={category} type="button" aria-pressed={catFilter === category} onClick={() => setCatFilter(category)} className={`ui-tab ${catFilter === category ? 'ui-tab-active' : ''}`}>
              {(labels as Record<string,string>)[category]} ({count})
            </button>
          );
        })}
      </div>

      {!readOnly&&<div className="ui-card p-4">
        <div className="flex items-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-full bg-yellow-light text-ink">
            <Plus className="h-3.5 w-3.5" />
          </span>
          <div>
            <div className="text-[13px] font-semibold text-ink">Thêm câu hỏi</div>
            <div className="text-[11px] text-muted-ink">Mô phỏng cách khách hàng hỏi AI · tối đa {maxQuestions} câu theo mode.</div>
          </div>
        </div>
        <div className="mt-3 grid gap-2 lg:grid-cols-[1fr_150px_190px_auto]">
          <input
            type="text"
            value={newText}
            onChange={(event) => setNewText(event.target.value)}
            placeholder="Nhập câu hỏi..."
            aria-label="Nội dung câu hỏi mới"
            className="ui-input"
          />
          <select
            value={person ? newGroup : newCategory}
            onChange={(event) => person ? setNewGroup(event.target.value as keyof typeof groupLabels) : setNewCategory(event.target.value as QuestionCategory)}
            aria-label="Nhóm câu hỏi mới"
            className="ui-input"
          >
            {choices.map((category) => (
              <option key={category} value={category}>{(labels as Record<string,string>)[category]}</option>
            ))}
          </select>
          <select
            value={newMaxLevel}
            onChange={(event) => setNewMaxLevel(event.target.value as VisibilityLevel)}
            aria-label="Mức điểm tối đa câu hỏi mới"
            className="ui-input"
          >
            <option value="recommended">Tối đa: {VISIBILITY_LEVEL_LABELS.recommended}</option>
            <option value="evaluated">Tối đa: {VISIBILITY_LEVEL_LABELS.evaluated}</option>
            <option value="positioned">Tối đa: {VISIBILITY_LEVEL_LABELS.positioned}</option>
          </select>
          <button
            type="button"
            onClick={addCustomQuestion}
            disabled={draft.length >= maxQuestions}
            className="ui-btn-primary disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Thêm câu</span>
          </button>
        </div>
      </div>}

      <fieldset disabled={readOnly||(shared&&!!busyAction)} className="min-w-0 space-y-2">
        {visibleQuestions.length === 0 ? (
          <div className="ui-card px-5 py-10 text-center text-sm text-muted-ink">
            Chưa có câu hỏi nào trong nhóm này.
          </div>
        ) : (
          visibleQuestions.map((question) => (
            <div key={question.id} className={`ui-card p-4 ${question.approved ? '' : 'opacity-60'}`}>
              <div className="flex items-start gap-3">
                <label className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-surface">
                  <input
                    type="checkbox"
                    checked={question.approved}
                    onChange={(event) => updateItem(question.id, { approved: event.target.checked })}
                    aria-label={`Duyệt câu hỏi: ${question.text}`}
                    className="h-4 w-4 accent-[#1c1c1e]"
                  />
                </label>
                <div className="min-w-0 flex-1">
                  {question.text_vi && question.text_vi !== question.text ? (
                    <>
                      <div className="px-1 text-[9px] font-semibold uppercase tracking-[0.08em] text-muted-ink">
                        Bản dịch tiếng Việt
                      </div>
                      <div className="px-1 text-[13px] font-medium leading-relaxed text-ink">
                        {question.text_vi}
                      </div>
                      <label
                        htmlFor={`question-original-${question.id}`}
                        className="mt-2 block px-1 text-[9px] font-semibold uppercase tracking-[0.08em] text-muted-ink"
                      >
                        Câu hỏi gốc (ngôn ngữ thị trường)
                      </label>
                      <input
                        id={`question-original-${question.id}`}
                        type="text"
                        value={question.text}
                        onChange={(event) => updateItem(question.id, { text: event.target.value })}
                        aria-label={`Chỉnh sửa câu hỏi gốc ${question.id}`}
                        className="w-full rounded-md border border-transparent bg-transparent px-1 py-1 text-[11px] text-slate-ink hover:border-hairline focus:border-brand-blue focus:bg-canvas focus:outline-none"
                      />
                    </>
                  ) : (
                    <input
                      type="text"
                      value={question.text}
                      onChange={(event) => updateItem(question.id, { text: event.target.value })}
                      aria-label={`Chỉnh sửa câu hỏi ${question.id}`}
                      className="w-full rounded-md border border-transparent bg-transparent px-1 py-1 text-[13px] font-medium text-ink hover:border-hairline focus:border-brand-blue focus:bg-canvas focus:outline-none"
                    />
                  )}
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    {person ? <select aria-label="Nhóm câu hỏi nhân hiệu" className="rounded-pill border border-hairline bg-canvas px-2 py-1 text-xs"
                      value={groupFor(question.category,question.person_group)} onChange={e=>{
                        const group=e.target.value as keyof typeof groupLabels;
                        updateItem(question.id,{person_group:group,category:categoryFor(group)});
                      }}>{Object.entries(groupLabels).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select> : <select
                      value={question.category}
                      onChange={(event) => updateItem(question.id, { category: event.target.value as QuestionCategory })}
                      aria-label={`Nhóm cho ${question.id}`}
                      className="rounded-pill border border-hairline bg-canvas px-2.5 py-1 text-[10px] font-semibold text-slate-ink"
                    >
                      {CATEGORIES.map((category) => (
                        <option key={category} value={category}>{CATEGORY_LABELS[category]}</option>
                      ))}
                    </select>}
                    <span className={`ui-pill ${question.has_brand_name ? 'bg-rose-light text-[#600000]' : 'bg-teal-light text-slate-ink'}`}>
                      {person ? (question.has_brand_name?'Đích danh':'Không nêu tên') : question.has_brand_name ? 'Người dùng đã biết đến thương hiệu' : 'Người dùng chưa biết đến thương hiệu'}
                    </span>
                    <select
                      value={question.max_level}
                      onChange={(event) => updateItem(question.id, { max_level: event.target.value as VisibilityLevel })}
                      aria-label={`Mức tối đa cho ${question.id}`}
                      className="rounded-pill border border-hairline bg-canvas px-2.5 py-1 text-[10px] font-semibold text-slate-ink"
                    >
                      <option value="recommended">Tối đa: {VISIBILITY_LEVEL_LABELS.recommended}</option>
                      <option value="evaluated">Tối đa: {VISIBILITY_LEVEL_LABELS.evaluated}</option>
                      <option value="positioned">Tối đa: {VISIBILITY_LEVEL_LABELS.positioned}</option>
                    </select>
                  </div>
                  {shared&&!!question.validation_flags?.length&&<p className="mt-2 rounded-md bg-rose-light px-2 py-1 text-xs text-red-800">{question.validation_flags.join(' · ')}</p>}
                  {shared&&<details className="mt-2 text-xs text-slate-ink"><summary className="cursor-pointer">Tại sao câu hỏi này được chọn?</summary>
                    <p>{question.purpose} · Dữ kiện đã cung cấp · {question.supplied_facts?.join(', ')||'—'}</p></details>}
                  {question.validation_flags?.includes('brand_leak') && (
                    <div className="mt-2 rounded-md bg-rose-light px-2 py-1 text-[10px] font-semibold text-[#600000]">
                      {person ? 'Câu hỏi có dấu hiệu tiết lộ tên, tổ chức hoặc hồ sơ cá nhân. Hãy sửa trước khi chạy.' : 'Câu chưa biết thương hiệu đang chứa tên/website/sản phẩm của thương hiệu. Sửa câu hỏi hoặc đổi nhóm trước khi chạy.'}
                    </div>
                  )}
                  {question.validation_flags?.includes('missing_brand') && (
                    <div className="mt-2 rounded-md bg-yellow-light px-2 py-1 text-[10px] font-semibold text-[#6b4e00]">
                      {person ? 'Câu hỏi đích danh cần họ tên, tên gọi khác hoặc website khi chưa xác định được người.' : 'Câu đã biết thương hiệu nhưng chưa nêu tên thương hiệu. Kiểm tra lại nội dung.'}
                    </div>
                  )}
                </div>
                {shared&&!readOnly&&<button type="button" title={dirty?'Lưu chỉnh sửa trước khi sinh lại':'Sinh lại câu này'} aria-label={'Sinh lại câu '+question.id} disabled={dirty} className="shrink-0 rounded-pill p-2 text-muted-ink hover:bg-surface disabled:opacity-40" onClick={()=>onRegenerateOne?.(question.id)}><RefreshCw className="h-4 w-4"/></button>}
                {!readOnly&&<button
                  type="button"
                  onClick={() => deleteItem(question.id)}
                  className="shrink-0 rounded-pill p-2 text-muted-ink transition-colors hover:bg-coral-light hover:text-[#600000]"
                  aria-label={`Xóa câu hỏi: ${question.text}`}
                >
                  <Trash2 className="h-4 w-4" />
                </button>}
              </div>
            </div>
          ))
        )}
      </fieldset>
    </div>
  );
}
