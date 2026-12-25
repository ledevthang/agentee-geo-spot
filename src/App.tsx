import { BusinessReview } from './components/BusinessReview';
import { canReviewBusiness, type BusinessFields } from './lib/businessProfile';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, FileText, Loader2, LogOut, Menu, Plus, Settings, Shield, Wallet } from 'lucide-react';
import {PersonReview} from './components/PersonReview';
import {usesPersonalReport,type ProfileFields} from './lib/person';
import { ActionPlanTab } from './components/ActionPlanTab';
import { AdminModal } from './components/AdminModal';
import { CostsPage } from './components/CostsPage';
import { OrgCostOverview } from './components/OrgCostOverview';
import { BrandMark } from './components/BrandMark';
import { EvidenceQATab } from './components/EvidenceQATab';
import { NewAuditModal } from './components/NewAuditModal';
import type { SavedProfile } from './lib/savedProfiles';
import { savedProfiles } from './lib/savedProfiles';
import { OverviewTab } from './components/OverviewTab';
import { PipelineBanner } from './components/PipelineBanner';
import { ProgressTab } from './components/ProgressTab';
import { QuestionsTab } from './components/QuestionsTab';
import { ReportPdfTab } from './components/ReportPdfTab';
import { Sidebar } from './components/Sidebar';
import { TechnicalTab } from './components/TechnicalTab';
import { useToast } from './components/Toast';
import { AUDIT_LEVELS } from './lib/auditLevels';
import { friendlyCopy, marketLabel } from './lib/copy';
import { apiUrl, getAuditIdFromPath, getBrandKeyFromPath, setAuditPath, setBrandPath } from './lib/api';
import { groupAuditsByBrand, momentumForAudit, type AuditListItem, type BrandGroup } from './lib/brands';
import type {
  AuditQuestion,
  AuditRun,
  HumanReviewLabel,
  NewAuditInput,
  ServerCapabilities,
} from './types/audit';
import type { MeResponse } from './types/auth';

type WorkspaceTab =
  | 'progress'
  | 'overview'
  | 'technical'
  | 'questions'
  | 'evidence'
  | 'action-plan'
  | 'report';

const ALL_TABS: Array<{ id: WorkspaceTab; label: string }> = [
  { id: 'progress', label: 'Tiến trình' },
  { id: 'overview', label: 'Tổng quan' },
  { id: 'technical', label: 'Kỹ thuật' },
  { id: 'questions', label: 'Câu hỏi' },
  { id: 'evidence', label: 'Bằng chứng' },
  { id: 'action-plan', label: 'Kế hoạch' },
];

const AUDIT_CACHE_TTL_MS = 5 * 60 * 1000;

async function parseApiJson<T>(res: Response): Promise<T> {
  const text = await res.text();
  const trimmed = text.trimStart();
  if (!trimmed || trimmed.startsWith('<')) {
    throw new Error(
      `Máy chủ trả về phản hồi không phải JSON (HTTP ${res.status}). Có thể hệ thống vừa khởi động lại hoặc mất kết nối — hãy tải lại trang rồi thử lại.`
    );
  }
  try {
    return JSON.parse(trimmed) as T;
  } catch {
    throw new Error(`Phản hồi từ máy chủ không đúng định dạng JSON (HTTP ${res.status}).`);
  }
}

export default function App() {
  const { showToast } = useToast();
  const [audits, setAudits] = useState<AuditListItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [activeAudit, setActiveAudit] = useState<AuditRun | null>(null);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>(() => (getAuditIdFromPath() ? 'overview' : 'progress'));
  const [reviewId, setReviewId] = useState<string | null>(null);
  const openQuestions = () => {
    setActiveTab('questions');
    if (activeAudit?.status === 'awaiting_profile' && canReviewBusiness(activeAudit)) setReviewId(activeAudit.id);
  };
  const person = usesPersonalReport(activeAudit?.config);
  const profileFlow=!!activeAudit?.config.person_version;
  const v2=activeAudit?.config.person_version===2;
  const TAB_ITEMS = useMemo(()=>ALL_TABS.filter(t=>(!person || t.id!=='technical')&&(!v2||t.id!=='action-plan')),[person,v2]);
  useEffect(()=>{if(v2&&activeTab==='action-plan')setActiveTab('overview')},[v2,activeTab]);
  useEffect(()=>{if(person && activeTab==='technical') setActiveTab('overview');},[person,activeTab]);
  const activeTabInList = TAB_ITEMS.some((tab) => tab.id === activeTab);
  const [capabilities, setCapabilities] = useState<ServerCapabilities>({
    gemini: false,
    chatgpt: false,
    claude: false,
    deepseek: false,
    google_ai_mode: false,
  });
  const [loadingList, setLoadingList] = useState(true);
  const [newModalOpen, setNewModalOpen] = useState(false);
  const [newPerson,setNewPerson]=useState(false);
  const [initialProfile, setInitialProfile] = useState<SavedProfile>();
  const profiles = useMemo(() => savedProfiles(audits), [audits]);
  const [newAuditPrefillUrl, setNewAuditPrefillUrl] = useState('');
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [me, setMe] = useState<MeResponse | null>(null);
  const [adminOpen, setAdminOpen] = useState(false);
  const [costsOpen, setCostsOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);

  const brands = useMemo(() => groupAuditsByBrand(audits), [audits]);
  const activeBrand = useMemo(
    () => brands.find((brand) => brand.audits.some((audit) => audit.id === selectedId)) ?? null,
    [brands, selectedId]
  );
  const headerBrandName = activeBrand?.name ?? activeAudit?.config.brand_name ?? 'GEOSpot';
  const headerWebsite = activeBrand?.websiteUrl ?? activeAudit?.config.website_url ?? '';
  const auditMomentum =
    activeBrand && activeAudit ? momentumForAudit(activeBrand, activeAudit.id) : null;
  const auditBrandMetric = auditMomentum !== null ? { delta: auditMomentum } : undefined;
  const providerReady =
    capabilities.gemini || capabilities.chatgpt || capabilities.claude || capabilities.deepseek || capabilities.google_ai_mode;
  const userInitials = (me?.user.name || me?.user.email || '?')
    .trim()
    .split(/\s+/)
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
  const canManageOrg = Boolean(me && (me.user.is_super_admin || me.user.org_role === 'org_admin'));

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch(apiUrl('/api/me'));
        if (!res.ok) return;
        const data = (await res.json()) as MeResponse;
        if (!cancelled) setMe(data);
      } catch {
        // The global 401 handler or the page auth middleware handles expiry.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const auditCacheRef = useRef<Map<string, { audit: AuditRun; at: number }>>(new Map());

  const applyAudit = useCallback((audit: AuditRun) => {
    auditCacheRef.current.set(audit.id, { audit, at: Date.now() });
    setActiveAudit(audit);
  }, []);

  const prefetchAudit = useCallback(async (id: string) => {
    const cached = auditCacheRef.current.get(id);
    if (cached && Date.now() - cached.at < AUDIT_CACHE_TTL_MS) return;
    try {
      const res = await fetch(apiUrl(`/api/audits/${id}`));
      if (res.ok) {
        const data = await parseApiJson<{ audit: AuditRun }>(res);
        auditCacheRef.current.set(id, { audit: data.audit, at: Date.now() });
      }
    } catch {
      // best-effort prefetch
    }
  }, []);

  const fetchListAndHealth = useCallback(async () => {
    try {
      const [listRes, healthRes] = await Promise.all([
        fetch(apiUrl('/api/audits')),
        fetch(apiUrl('/api/health')),
      ]);
      if (healthRes.ok) {
        const hData = await parseApiJson<{ capabilities: ServerCapabilities }>(healthRes);
        setCapabilities(hData.capabilities);
      }
      if (listRes.ok) {
        const data = await parseApiJson<{ audits: AuditListItem[] }>(listRes);
        setAudits(data.audits);
        const requestedAuditId = getAuditIdFromPath();
        const requestedBrandKey = getBrandKeyFromPath();
        const requestedBrandAuditId = requestedBrandKey
          ? groupAuditsByBrand(data.audits).find((brand) => brand.key === requestedBrandKey)?.latest.id
          : null;
        setSelectedId(
          (prev) =>
            prev ??
            (requestedAuditId && data.audits.some((audit) => audit.id === requestedAuditId)
              ? requestedAuditId
              : requestedBrandAuditId ?? data.audits[0]?.id ?? null)
        );
      }
    } catch {
      setBannerError('Không thể kết nối tới máy chủ GEOSpot.');
    } finally {
      setLoadingList(false);
    }
  }, []);

  const fetchActiveAudit = useCallback(
    async (id: string, options: { force?: boolean } = {}) => {
      const cached = auditCacheRef.current.get(id);
      if (!options.force && cached && Date.now() - cached.at < AUDIT_CACHE_TTL_MS) {
        setActiveAudit(cached.audit);
        return;
      }
      try {
        const res = await fetch(apiUrl(`/api/audits/${id}`));
        if (res.ok) {
          const data = await parseApiJson<{ audit: AuditRun }>(res);
          auditCacheRef.current.set(id, { audit: data.audit, at: Date.now() });
          applyAudit(data.audit);
        }
      } catch {
        // ignore transient poll error
      }
    },
    []
  );

  useEffect(() => {
    void fetchListAndHealth();
  }, [fetchListAndHealth]);

  useEffect(() => {
    if (selectedId) {
      void fetchActiveAudit(selectedId);
    } else {
      setActiveAudit(null);
    }
  }, [selectedId, fetchActiveAudit]);

  useEffect(() => {
    if (loadingList) return;
    if (activeTab === 'progress' && activeBrand) {
      setBrandPath(activeBrand.key);
    } else {
      setAuditPath(selectedId);
    }
  }, [activeTab, selectedId, activeBrand?.key, loadingList]);

  useLayoutEffect(() => {
    // Tab panels have very different heights. Reset before paint, otherwise
    // the new content can flash at the old scroll position and look jerky.
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [activeTab, selectedId]);

  const handleTabKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();

      const tabs = Array.from(
        event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]') ?? []
      );
      if (tabs.length === 0) return;

      let nextIndex = index;
      if (event.key === 'ArrowLeft') nextIndex = (index - 1 + tabs.length) % tabs.length;
      if (event.key === 'ArrowRight') nextIndex = (index + 1) % tabs.length;
      if (event.key === 'Home') nextIndex = 0;
      if (event.key === 'End') nextIndex = tabs.length - 1;

      tabs[nextIndex]?.focus();
      const nextTab = TAB_ITEMS[nextIndex];
      if (nextTab) setActiveTab(nextTab.id);
    },
    [TAB_ITEMS]
  );

  // Poll while an audit is actively executing
  useEffect(() => {
    if (!activeAudit) return;
    const isRunning = [
      'crawling',
      'questions_ready',
      'collecting',
      'analyzing',
      'scoring',
      'reporting',
    ].includes(activeAudit.status);

    if (!isRunning) return;

    const timer = setInterval(() => {
      // Active audits must bypass the 5-minute audit cache, otherwise the
      // banner keeps showing the creation-time "crawling" snapshot.
      void fetchActiveAudit(activeAudit.id, { force: true });
      void fetchListAndHealth();
    }, 1800);

    return () => clearInterval(timer);
  }, [activeAudit, fetchActiveAudit, fetchListAndHealth]);

  const lastAuditStatusRef = useRef<{ id: string; status: AuditRun['status'] } | null>(null);
  useEffect(() => {
    if (!activeAudit) {
      lastAuditStatusRef.current = null;
      return;
    }
    const previous = lastAuditStatusRef.current;
    if (activeAudit.status === 'awaiting_profile' && canReviewBusiness(activeAudit) &&
        (previous?.id !== activeAudit.id || previous.status !== activeAudit.status)) {
      setReviewId(activeAudit.id);
    }
    if (
      previous &&
      previous.id === activeAudit.id &&
      previous.status !== activeAudit.status &&
      activeAudit.status === 'awaiting_approval'
    ) {
      showToast('Câu hỏi đã sẵn sàng. Mở tab Câu hỏi để duyệt và chạy thu thập AI.');
    }
    lastAuditStatusRef.current = { id: activeAudit.id, status: activeAudit.status };
  }, [activeAudit, showToast]);

  const handleCreateAudit = async (input: NewAuditInput) => {
    setBannerError(null);
    const res = await fetch(apiUrl('/api/audits'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    const data = await parseApiJson<{ audit?: AuditRun; error?: string }>(res);
    if (!res.ok || !data.audit) {
      throw new Error(data.error || 'Không thể khởi tạo phiên đánh giá.');
    }
    await fetchListAndHealth();
    setSelectedId(data.audit.id);
    applyAudit(data.audit);
    setNewAuditPrefillUrl('');
    setActiveTab(input.entity_type==='person'?'questions':'progress');
    showToast(input.entity_type==='person'?'Đã tạo phiên đánh giá nhân hiệu.':'Đã tạo phiên đánh giá. Đang đọc dữ liệu website...');
  };

  const personUpdate = async (id:string, action:string,body={})=>{
    setBusyAction(action);
    setBannerError(null);
    try {
      const res=await fetch(apiUrl('/api/audits/'+id+'/'+action),{method:action==='questions'?'PUT':'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
      const data=await parseApiJson<{audit:AuditRun;error?:string}>(res);
      if(!res.ok) throw new Error(data.error);
      if(action.startsWith('person-profile/'))await fetchListAndHealth();
      if(action==='person-repeat'){
        await fetchListAndHealth();
        setSelectedId(data.audit.id);
        setActiveTab('questions');
      }
      applyAudit(data.audit);
    } catch(err){setBannerError(err instanceof Error?err.message:'Không cập nhật được phiên đánh giá.');}
    finally {setBusyAction(null);}
  };

  const handleDeleteAudit = async (id: string) => {
    setBannerError(null);
    const res = await fetch(apiUrl(`/api/audits/${id}`), { method: 'DELETE' });
    if (res.ok) {
      const remaining = audits.filter((a) => a.id !== id);
      setAudits(remaining);
      if (selectedId === id) {
        setSelectedId(remaining[0]?.id ?? null);
        setActiveTab('progress');
      }
      showToast('Đã xoá audit.');
    } else {
      showToast('Không thể xoá audit.', 'error');
    }
  };

  const openNewAudit = (websiteUrl = '',isPerson=false, profile?: SavedProfile) => {
    setInitialProfile(profile);
    setNewPerson(isPerson);
    setNewAuditPrefillUrl(websiteUrl);
    setNewModalOpen(true);
  };

  const handleSelectBrand = (brand: BrandGroup) => {
    setSelectedId(brand.latest.id);
    setActiveTab('progress');
  };

  const handleSelectAudit = (id: string) => {
    setSelectedId(id);
    setActiveTab('overview');
  };

  const handleRecrawl = async () => {
    if (!activeAudit) return;
    setBusyAction('crawl');
    setBannerError(null);
    try {
      const res = await fetch(apiUrl(`/api/audits/${activeAudit.id}/technical/recrawl`), {
        method: 'POST',
      });
      const data = await parseApiJson<{ audit?: AuditRun; error?: string }>(res);
      if (!res.ok) throw new Error(data.error || 'Lỗi crawl.');
      if (data.audit) applyAudit(data.audit);
      showToast('Đã cập nhật kỹ thuật và tổng hợp lại báo cáo.');
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Lỗi crawl.');
      showToast(err instanceof Error ? err.message : 'Lỗi crawl.', 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveQuestions = async (questions: AuditQuestion[]) => {
    if (!activeAudit) return false;
    setBusyAction('save-questions');
    setBannerError(null);
    try {
      const res = await fetch(apiUrl(`/api/audits/${activeAudit.id}/questions`), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ questions }),
      });
      const data = await parseApiJson<{ audit?: AuditRun; error?: string }>(res);
      if (!res.ok) throw new Error(data.error || 'Không lưu được câu hỏi.');
      if (data.audit) applyAudit(data.audit);
      showToast('Đã lưu bộ câu hỏi.');
      return true;
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Lỗi lưu câu hỏi.');
      return false;
    } finally {
      setBusyAction(null);
    }
  };

  const handleRegenerateQuestions = async (fields?:ProfileFields) => {
    if (!activeAudit) return;
    setBusyAction('regen-questions');
    setBannerError(null);
    try {
      const res = await fetch(apiUrl(`/api/audits/${activeAudit.id}/questions/generate`), {
        method: 'POST', headers:{'Content-Type':'application/json'},body:JSON.stringify({person_fields:fields}),
      });
      const data = await parseApiJson<{ audit?: AuditRun; error?: string }>(res);
      if (!res.ok) throw new Error(data.error || 'Không sinh lại được câu hỏi.');
      if (data.audit) applyAudit(data.audit);
      if(fields) await fetchListAndHealth();
      showToast(data.audit?.status==='crawling'?'Đang quét website và tạo lại bộ câu hỏi.':'Đã sinh lại bộ câu hỏi.');
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Lỗi sinh câu hỏi.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleTranslateQuestions = async () => {
    if (!activeAudit) return;
    setBusyAction('translate-questions');
    setBannerError(null);
    try {
      const res = await fetch(apiUrl(`/api/audits/${activeAudit.id}/questions/translate`), {
        method: 'POST',
      });
      const data = await parseApiJson<{ audit?: AuditRun; error?: string }>(res);
      if (!res.ok) throw new Error(data.error || 'Không dịch được câu hỏi.');
      if (data.audit) applyAudit(data.audit);
      showToast('Đã thêm bản dịch tiếng Việt cho câu hỏi.');
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Lỗi dịch câu hỏi.');
      showToast(err instanceof Error ? err.message : 'Lỗi dịch câu hỏi.', 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const handleRunCollection = async (fresh: boolean = false) => {
    if (!activeAudit) return;
    // Guard against a React click event being passed as `fresh`; JSON.stringify
    // cannot serialize SyntheticEvent/DOM nodes.
    const shouldBypassCache = fresh === true;
    setBusyAction('run');
    setBannerError(null);
    try {
      const res = await fetch(apiUrl(`/api/audits/${activeAudit.id}/run`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fresh: shouldBypassCache }),
      });
      const data = await parseApiJson<{ audit?: AuditRun; error?: string }>(res);
      if (!res.ok) throw new Error(data.error || 'Không chạy được thu thập AI.');
      if (data.audit) applyAudit(data.audit);
      setActiveTab('progress');
      showToast(
        shouldBypassCache ? 'Đang đo lại AI...' : 'Đang chạy đo AI...'
      );
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Lỗi chạy thu thập AI.');
      showToast(err instanceof Error ? err.message : 'Lỗi chạy thu thập AI.', 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const questionProps = {
    onSaveQuestions: handleSaveQuestions,
    onRegenerate: handleRegenerateQuestions,
    onTranslateQuestions: handleTranslateQuestions,
    onRunCollection: handleRunCollection,
    busyAction,
  };

  const handleResumeCollection = async () => {
    if (!activeAudit) return;
    setBusyAction('run');
    setBannerError(null);
    try {
      const res = await fetch(apiUrl(`/api/audits/${activeAudit.id}/run`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ resume: true }),
      });
      const data = await parseApiJson<{ audit?: AuditRun; error?: string }>(res);
      if (!res.ok) throw new Error(data.error || 'Không chạy tiếp được thu thập AI.');
      if (data.audit) applyAudit(data.audit);
      setActiveTab('progress');
      showToast('Đang chạy tiếp các câu trả lời còn thiếu...');
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Lỗi chạy tiếp thu thập AI.');
      showToast(err instanceof Error ? err.message : 'Lỗi chạy tiếp thu thập AI.', 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveQA = async (
    responseId: string,
    label: Omit<HumanReviewLabel, 'reviewed_at'>
  ) => {
    if (!activeAudit) return;
    setBusyAction('qa');
    setBannerError(null);
    try {
      const res = await fetch(apiUrl(`/api/audits/${activeAudit.id}/qa`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ responseId, ...label }),
      });
      const data = await parseApiJson<{ audit?: AuditRun; error?: string }>(res);
      if (!res.ok) throw new Error(data.error || 'Không lưu được QA.');
      if (data.audit) applyAudit(data.audit);
      void fetchListAndHealth();
      showToast('Đã lưu kiểm chứng QA.');
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Lỗi lưu QA.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleReanalyze = async () => {
    if (!activeAudit) return;
    setBusyAction('reanalyze');
    setBannerError(null);
    try {
      const res = await fetch(apiUrl(`/api/audits/${activeAudit.id}/reanalyze`), { method: 'POST' });
      const data = await parseApiJson<{ audit?: AuditRun; error?: string }>(res);
      if (!res.ok) throw new Error(data.error || 'Lỗi phân tích lại.');
      if (data.audit) applyAudit(data.audit);
      showToast('Đã phân loại lại dữ liệu và tính điểm.');
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Lỗi phân tích lại.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleResynthesize = async () => {
    if (!activeAudit) return;
    setBusyAction('synthesize');
    setBannerError(null);
    try {
      const res = await fetch(apiUrl(`/api/audits/${activeAudit.id}/synthesize`), { method: 'POST' });
      const data = await parseApiJson<{ audit?: AuditRun; error?: string }>(res);
      if (!res.ok) throw new Error(data.error || 'Lỗi tổng hợp kế hoạch hành động.');
      if (data.audit) applyAudit(data.audit);
      showToast('Đã cập nhật kế hoạch hành động.');
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Lỗi tổng hợp kế hoạch hành động.');
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div className="flex min-h-screen bg-surface text-ink">
      <Sidebar
        brands={brands}
        selectedId={selectedId}
        providerReady={providerReady}
        onSelectBrand={handleSelectBrand}
        onSelectAudit={handleSelectAudit}
        onPrefetchAudit={(id) => void prefetchAudit(id)}
        onOpenNewModal={() => openNewAudit()}
        onDelete={handleDeleteAudit}
        mobileOpen={mobileSidebarOpen}
        onCloseMobile={() => setMobileSidebarOpen(false)}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print sticky top-0 z-20 border-b border-hairline bg-canvas/95 backdrop-blur">
          <div className="mx-auto flex w-full max-w-[1280px] items-center justify-between gap-4 px-4 py-3 sm:px-6 lg:px-8">
            <div className="flex min-w-0 items-center gap-3">
              <button
                type="button"
                onClick={() => setMobileSidebarOpen(true)}
                className="ui-icon-btn lg:hidden"
                aria-label="Mở danh sách phiên đánh giá"
              >
                <Menu className="h-5 w-5" />
              </button>
              <div className="min-w-0">
                <div className="truncate font-display text-[15px] font-bold tracking-tight text-ink">
                  {headerBrandName}
                </div>
                <div className="hidden truncate text-[11px] text-muted-ink sm:block">
                  {headerWebsite
                    ? headerWebsite.replace(/^https?:\/\//, '')
                    : 'Không gian đánh giá GEO'}
                </div>
              </div>
            </div>

            <nav
              className="hidden items-center gap-1 rounded-pill border border-hairline bg-canvas p-1 md:flex"
              aria-label="Khu vực đánh giá GEO"
              role="tablist"
            >
              {TAB_ITEMS.map((tab, index) => {
                const isActive = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    aria-controls="workspace-panel"
                    tabIndex={isActive || (!activeTabInList && index === 0) ? 0 : -1}
                    onKeyDown={(event) => handleTabKeyDown(event, index)}
                    onClick={() => setActiveTab(tab.id)}
                    className={`ui-tab ${isActive ? 'ui-tab-active' : ''}`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </nav>

            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={() => openNewAudit()}
                className="ui-btn-primary px-3 py-2 md:hidden"
                aria-label="Tạo phiên đánh giá"
              >
                <Plus className="h-4 w-4" />
              </button>
              {me && (
                <div className="relative">
                  {userMenuOpen && (
                    <div
                      className="fixed inset-0 z-10"
                      aria-hidden="true"
                      onClick={() => setUserMenuOpen(false)}
                    />
                  )}
                  <button
                    type="button"
                    onClick={() => setUserMenuOpen((current) => !current)}
                    className="relative z-20 flex items-center gap-2 rounded-pill border border-hairline bg-canvas px-2 py-1.5 text-left hover:bg-surface"
                    aria-label="Tài khoản và tổ chức"
                    aria-expanded={userMenuOpen}
                  >
                    <span className="flex h-7 w-7 items-center justify-center rounded-full bg-brand text-[10px] font-bold text-white">
                      {userInitials}
                    </span>
                    <span className="hidden min-w-0 lg:block">
                      <span className="block max-w-[150px] truncate text-[11px] font-semibold text-ink">
                        {me.organization?.name ?? me.user.org_id}
                      </span>
                      <span className="block max-w-[150px] truncate text-[9px] text-muted-ink">
                        {me.user.email}
                      </span>
                    </span>
                    <ChevronDown className="h-3.5 w-3.5 text-muted-ink" />
                  </button>

                  {userMenuOpen && (
                    <div className="absolute right-0 top-full z-20 mt-2 w-72 overflow-hidden rounded-card border border-hairline bg-canvas shadow-modal">
                      <div className="border-b border-hairline px-4 py-3">
                        <div className="flex items-center gap-2">
                          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-brand text-xs font-bold text-white">
                            {userInitials}
                          </span>
                          <div className="min-w-0">
                            <div className="truncate text-[12px] font-semibold text-ink">
                              {me.user.name || me.user.email}
                            </div>
                            <div className="truncate text-[10px] text-muted-ink">{me.user.email}</div>
                          </div>
                        </div>
                        <div className="mt-2 flex items-center gap-1.5 text-[10px] text-slate-ink">
                          <Shield className="h-3 w-3 text-brand" />
                          {me.user.is_super_admin
                            ? 'Super admin'
                            : me.user.org_role === 'org_admin'
                            ? 'Quản trị tổ chức'
                            : 'Thành viên'}
                          <span className="text-muted-ink">·</span>
                          {me.organization?.name ?? me.user.org_id}
                        </div>
                      </div>
                      {canManageOrg && (
                        <button
                          type="button"
                          onClick={() => {
                            setUserMenuOpen(false);
                            setAdminOpen(true);
                          }}
                          className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-[12px] font-semibold text-ink hover:bg-surface"
                        >
                          <Settings className="h-4 w-4 text-brand" />
                          Quản trị tổ chức
                        </button>
                      )}
                      {canManageOrg && (
                        <button
                          type="button"
                          onClick={() => {
                            setUserMenuOpen(false);
                            setCostsOpen(true);
                          }}
                          className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-[12px] font-semibold text-ink hover:bg-surface"
                        >
                          <Wallet className="h-4 w-4 text-brand" />
                          {me.user.is_super_admin ? 'Chi phí AI' : 'Chi phí & đối soát'}
                        </button>
                      )}
                      <a
                        href="/auth/logout"
                        className="flex w-full items-center gap-2 border-t border-hairline px-4 py-2.5 text-left text-[12px] font-semibold text-[#8a1c1c] hover:bg-coral-light/30"
                      >
                        <LogOut className="h-4 w-4" />
                        Đăng xuất
                      </a>
                    </div>
                  )}
                </div>
              )}
              <button
                type="button"
                onClick={() => setActiveTab('report')}
                disabled={!activeAudit || activeAudit.id !== selectedId}
                aria-controls="workspace-panel"
                aria-pressed={activeTab === 'report'}
                className={`ui-btn-primary px-3.5 py-2 ${
                  activeTab === 'report' ? 'bg-charcoal' : ''
                }`}
              >
                <FileText className="h-4 w-4" />
                <span className="hidden sm:inline">Báo cáo</span>
              </button>
            </div>
          </div>
        </header>

        <div className="no-print relative border-b border-hairline bg-canvas md:hidden">
          <div
            className="mx-auto flex w-full max-w-[1280px] gap-1.5 overflow-x-auto px-4 py-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            role="tablist"
            aria-label="Khu vực đánh giá GEO trên mobile"
          >
            {TAB_ITEMS.map((tab, index) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.id}
                aria-controls="workspace-panel"
                tabIndex={activeTab === tab.id || (!activeTabInList && index === 0) ? 0 : -1}
                onKeyDown={(event) => handleTabKeyDown(event, index)}
                onClick={() => setActiveTab(tab.id)}
                className={`ui-tab shrink-0 ${activeTab === tab.id ? 'ui-tab-active' : ''}`}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <div className="pointer-events-none absolute inset-y-0 right-0 w-10 bg-gradient-to-l from-canvas to-transparent" />
        </div>

        <main className="mx-auto w-full max-w-[1280px] flex-1 px-4 py-6 sm:px-6 lg:px-8">
          {bannerError && (
            <div
              role="alert"
              className="no-print mb-6 flex flex-wrap items-center justify-between gap-3 rounded-card border border-coral-light bg-coral-light/40 px-4 py-3 text-sm text-[#600000]"
            >
              <span>
                {bannerError.includes('Converting circular structure')
                  ? 'Trang đang dùng bản JS cũ sau khi deploy. Bấm “Tải lại trang” rồi thử lại.'
                  : bannerError}
              </span>
              <div className="flex items-center gap-2">
                {bannerError.includes('Không thể kết nối') && (
                  <button
                    type="button"
                    onClick={() => {
                      setBannerError(null);
                      void fetchListAndHealth();
                    }}
                    className="rounded-pill bg-canvas px-3 py-1.5 text-xs font-semibold text-[#600000] hover:bg-white"
                  >
                    Thử lại
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => window.location.reload()}
                  className="rounded-pill bg-canvas px-3 py-1.5 text-xs font-semibold text-[#600000] hover:bg-white"
                >
                  Tải lại trang
                </button>
              </div>
            </div>
          )}

          {loadingList ? (
            <div className="space-y-4">
              <div className="h-20 animate-pulse rounded-feature bg-hairline-soft" />
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
                {[0, 1, 2, 3].map((item) => (
                  <div key={item} className="h-28 animate-pulse rounded-card bg-hairline-soft" />
                ))}
              </div>
            </div>
          ) : activeTab === 'progress' && activeBrand ? (
            <div className="space-y-5">
              {activeAudit?.id === selectedId && (
                <PipelineBanner
                  audit={activeAudit}
                  onGoToQuestions={openQuestions}
                  onRunCollection={handleRunCollection}
                  onResumeCollection={handleResumeCollection}
                  onRetryCrawl={!activeAudit.responses.length && (activeAudit.config.person_version === 3 || (!person && !activeAudit.questions.length)) ? () => personUpdate(activeAudit.id, 'crawl') : handleRecrawl}
                  busyAction={busyAction}
                />
              )}
              <ProgressTab busy={!!busyAction} repeat={id=>personUpdate(id,'person-repeat')}
                brand={activeBrand}
                selectedId={selectedId}
                onSelectAudit={handleSelectAudit}
                onCreateAudit={url=>{
                  const selected = activeBrand.audits.find(a => a.id === selectedId) ?? activeBrand.latest;
                  const [profile] = savedProfiles([selected]);
                  openNewAudit(profile?.url ?? url, selected.config.entity_type === 'person', profile);
                }}
              />
            </div>
          ) : !activeBrand && !activeAudit ? (
            <div className="ui-feature-card py-14 text-center">
              <div className="mx-auto w-fit">
                <BrandMark size={52} />
              </div>
              <h1 className="mt-4 font-display text-xl font-semibold text-ink">
                Chưa có phiên đánh giá nào
              </h1>
              <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-slate-ink">
                Bắt đầu bằng website doanh nghiệp hoặc hồ sơ cá nhân. Hệ thống sẽ chạy đánh giá GEO và trả về điểm số,
                bằng chứng cùng kế hoạch hành động cải thiện.
              </p>
              <button
                type="button"
                onClick={() => openNewAudit()}
                className="ui-btn-primary mt-5"
              >
                <Plus className="h-4 w-4" />
                Tạo phiên đánh giá
              </button>
            </div>
          ) : !activeAudit || activeAudit.id !== selectedId ? (
            <div className="space-y-4" aria-busy="true" role="status" aria-label="Đang tải dữ liệu đánh giá">
              <div className="flex items-center gap-2 text-sm text-muted-ink">
                <Loader2 className="h-4 w-4 animate-spin text-brand" />
                Đang tải dữ liệu đánh giá...
              </div>
              <div className="h-16 animate-pulse rounded-card bg-hairline-soft" />
              <div className="h-64 animate-pulse rounded-feature bg-hairline-soft" />
            </div>
          ) : (
            <>
              <div className="no-print mb-4 flex flex-wrap items-center gap-2">
                <span className="ui-pill border border-hairline bg-canvas text-slate-ink">
                  {person ? 'Nhân hiệu · '+(activeAudit.config.website_url || activeAudit.config.brand_name) : activeAudit.config.website_url.replace(/^https?:\/\//, '')}
                </span>
                <span className="ui-pill border border-hairline bg-canvas text-slate-ink">
                  {marketLabel(activeAudit.config.market)}
                </span>
                {(activeAudit.config.industry_vi || activeAudit.config.industry) && (
                  <span className="max-w-[420px] truncate rounded-pill border border-hairline bg-canvas px-2.5 py-1 text-[11px] font-semibold text-slate-ink">
                    {friendlyCopy(activeAudit.config.industry_vi || activeAudit.config.industry || '')}
                  </span>
                )}
                {activeAudit.config.audit_level && (
                  <span className="ui-pill bg-yellow-light text-[#746019]">
                    {AUDIT_LEVELS[activeAudit.config.audit_level].label}
                  </span>
                )}
                {canReviewBusiness(activeAudit) && (
                  <button type="button" className="ui-btn-secondary text-xs" disabled={!!busyAction}
                    onClick={() => setReviewId(activeAudit.id)}>
                    {activeAudit.status === 'awaiting_profile' ? 'Xác nhận thông tin' : 'Chỉnh sửa thông tin'}
                  </button>
                )}
                {activeAudit.is_sample && (
                  <span className="ui-pill bg-teal-light text-brand-dark">Dữ liệu mẫu</span>
                )}
              </div>

              <PipelineBanner
                audit={activeAudit}
                onGoToQuestions={openQuestions}
                onRunCollection={handleRunCollection}
                onResumeCollection={handleResumeCollection}
                onRetryCrawl={!activeAudit.responses.length && (activeAudit.config.person_version === 3 || (!person && !activeAudit.questions.length)) ? () => personUpdate(activeAudit.id, 'crawl') : handleRecrawl}
                busyAction={busyAction}
              />

              <div id="workspace-panel" role="tabpanel" aria-label="Nội dung tab đang chọn">
              {activeTab === 'overview' && (
                <OverviewTab
                  audit={activeAudit}
                  brand={auditBrandMetric}
                  onNavigateTab={(tab) => tab === 'questions' ? openQuestions() : setActiveTab(tab)}
                  onRefreshData={() => void handleRunCollection(true)}
                  busyAction={busyAction}
                />
              )}

              {!person && activeTab === 'technical' && (
                <TechnicalTab
                  audit={activeAudit}
                  onRecrawl={handleRecrawl}
                  busyAction={busyAction}
                />
              )}

              {activeTab === 'questions' && (activeAudit.config.entity_type !== 'person' && !activeAudit.questions.length ? (
                <div className="ui-card p-5 text-sm">Bộ câu hỏi sẽ xuất hiện tại đây sau khi bạn xác nhận hồ sơ doanh nghiệp.</div>
              ) : profileFlow ? (
                <PersonReview key={activeAudit.id+activeAudit.updated_at} audit={activeAudit}
                  busy={!!busyAction}
                  submit={(path,body)=>personUpdate(activeAudit.id,path,body)}
                  run={()=>void handleRunCollection()}
                  renderQuestions={onEditProfile=><QuestionsTab {...questionProps}
                    audit={activeAudit} onEditProfile={onEditProfile}
                    onRegenerateOne={id=>personUpdate(activeAudit.id,'questions/'+id+'/regenerate')} />}
                />
              ) : (
                <QuestionsTab key={activeAudit.id} audit={activeAudit} {...questionProps} />
              ))}

              {activeTab === 'evidence' && (
                <EvidenceQATab
                  audit={activeAudit}
                  onSaveQA={handleSaveQA}
                  onReanalyze={handleReanalyze}
                  busyAction={busyAction}
                />
              )}

              {activeTab === 'action-plan' && !v2 && (
                <ActionPlanTab toggle={person?(code,completed)=>personUpdate(activeAudit.id,'person-actions',{code,completed}):undefined}
                  audit={activeAudit}
                  onResynthesize={handleResynthesize}
                  busyAction={busyAction}
                />
              )}

              {activeTab === 'report' && <ReportPdfTab key={activeAudit.id} audit={activeAudit} brand={auditBrandMetric} />}
              </div>
            </>
          )}
        </main>
      </div>

      {activeAudit && reviewId === activeAudit.id && canReviewBusiness(activeAudit) && (
        <BusinessReview key={activeAudit.id} audit={activeAudit} close={() => setReviewId(null)}
          submit={async (fields: BusinessFields) => {
            const res = await fetch(apiUrl(`/api/audits/${activeAudit.id}/questions/generate`), {
              method: 'POST', headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({business_fields: fields, revision: activeAudit.updated_at}),
            });
            const data = await parseApiJson<{audit?: AuditRun; error?: string}>(res);
            if (!res.ok || !data.audit) throw new Error(data.error || 'Không thể tạo câu hỏi.');
            applyAudit(data.audit);
            setReviewId(null);
            setActiveTab('questions');
            void fetchListAndHealth();
          }} />
      )}
      <NewAuditModal
        open={newModalOpen}
        capabilities={capabilities}
        defaultWebsiteUrl={newAuditPrefillUrl} defaultPerson={newPerson}
        profiles={profiles} initialProfile={initialProfile}
        onClose={() => setNewModalOpen(false)}
        onSubmit={handleCreateAudit}
      />

      {me && canManageOrg && (
        <AdminModal open={adminOpen} me={me} onClose={() => setAdminOpen(false)} />
      )}
      {me?.user.is_super_admin && (
        <CostsPage open={costsOpen} onClose={() => setCostsOpen(false)} />
      )}
      {me && !me.user.is_super_admin && me.user.org_role === 'org_admin' && (
        <OrgCostOverview open={costsOpen} onClose={() => setCostsOpen(false)} />
      )}
    </div>
  );
}
