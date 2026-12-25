import { useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, Plus, Trash2, X } from 'lucide-react';
import { BrandMark } from './BrandMark';
import type { AuditStatus } from '../types/audit';
import { auditLevelLabel, type AuditListItem, type BrandGroup } from '../lib/brands';

interface SidebarProps {
  brands: BrandGroup[];
  selectedId: string | null;
  providerReady: boolean;
  onSelectBrand: (brand: BrandGroup) => void;
  onSelectAudit: (id: string) => void;
  onPrefetchAudit: (id: string) => void;
  onOpenNewModal: () => void;
  onDelete: (id: string) => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const STATUS_TEXT: Record<AuditStatus, string> = {
  created: 'Khởi tạo',
  crawling: 'Đang crawl',
  questions_ready: 'Sinh câu hỏi',
  awaiting_profile: 'Chờ xác nhận hồ sơ',
  awaiting_approval: 'Chờ duyệt',
  collecting: 'Đang hỏi AI',
  analyzing: 'Đang phân tích',
  scoring: 'Đang chấm điểm',
  reporting: 'Đang tổng hợp',
  done: 'Hoàn thành',
  partial: 'Một phần',
  failed: 'Thất bại',
};

function statusTone(status: AuditStatus): string {
  if (status === 'done') return 'bg-success/10 text-success';
  if (status === 'failed') return 'bg-coral-light text-[#600000]';
  if (status === 'partial') return 'bg-yellow-light text-[#746019]';
  if (status === 'awaiting_approval') return 'bg-surface text-slate-ink';
  return 'bg-teal-light text-brand-dark';
}

function formatDate(value: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '—';
  return date.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' });
}

function formatRowDate(value: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '—';
  const dateText = date.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' });
  const timeText = date.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
  return `${dateText} · ${timeText}`;
}

function deltaTone(delta: number | null): string {
  if (delta === null) return 'bg-surface text-muted-ink';
  if (delta > 0) return 'bg-success/10 text-success';
  if (delta < 0) return 'bg-coral-light text-[#600000]';
  return 'bg-surface text-slate-ink';
}

function deltaLabel(delta: number | null): string {
  if (delta === null) return '—';
  return `${delta > 0 ? '+' : ''}${delta.toFixed(1)}`;
}

function AuditRow({
  audit,
  selected,
  onSelect,
  onDelete,
  onPrefetch,
  onCloseMobile,
}: {
  audit: AuditListItem;
  selected: boolean;
  onSelect: (id: string) => void;
  onDelete: (id: string) => void;
  onPrefetch: (id: string) => void;
  onCloseMobile: () => void;
}) {
  return (
    <li className="group relative">
      <button
        type="button"
        onMouseEnter={() => onPrefetch(audit.id)}
        onFocus={() => onPrefetch(audit.id)}
        onTouchStart={() => onPrefetch(audit.id)}
        onClick={() => {
          onSelect(audit.id);
          onCloseMobile();
        }}
        aria-current={selected ? 'page' : undefined}
        className={`w-full rounded-card border px-3 py-2.5 pr-9 text-left transition-colors ${
          selected
            ? 'border-brand bg-teal-light/45'
            : 'border-transparent hover:border-hairline-soft hover:bg-surface'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[11px] font-semibold text-ink">
              {formatRowDate(audit.last_measured_at ?? audit.created_at)} · {auditLevelLabel(audit.config)}
            </div>
            <div className="mt-0.5 flex items-center gap-1.5">
              <span className={`ui-pill ${statusTone(audit.status)}`}>
                {audit.status === 'awaiting_profile' && audit.config.entity_type !== 'person' ? 'Chờ tạo câu hỏi' : STATUS_TEXT[audit.status] ?? audit.status}
              </span>
              {audit.is_sample && <span className="ui-pill bg-surface text-slate-ink">Mẫu</span>}
            </div>
          </div>
          <div className="shrink-0 text-right">
            <div className="font-mono text-sm font-semibold tabular-nums text-ink">
              {audit.geo_total?.toFixed(1) ?? '—'}
            </div>
            <div className="text-[9px] font-semibold uppercase tracking-[0.1em] text-muted-ink">
              {audit.person_key&&audit.config.person_version!==3?'PERSONAL GEO':'GEO TỔNG'}
            </div>
          </div>
        </div>
      </button>
      <button
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          onDelete(audit.id);
        }}
        className="absolute right-2 top-2 rounded-pill p-2.5 text-muted-ink opacity-0 transition-opacity hover:bg-coral-light hover:text-[#600000] focus-visible:opacity-100 group-hover:opacity-100"
        aria-label={`Xóa phiên đánh giá ${audit.config.brand_name}`}
      >
        <Trash2 className="h-3.5 w-3.5" />
      </button>
    </li>
  );
}

export function Sidebar({
  brands,
  selectedId,
  providerReady,
  onSelectBrand,
  onSelectAudit,
  onPrefetchAudit,
  onOpenNewModal,
  onDelete,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const selectedBrand = brands.find((brand) => brand.audits.some((audit) => audit.id === selectedId));
  const [expandedKey, setExpandedKey] = useState<string | null>(null);

  useEffect(() => {
    if (selectedBrand) {
      setExpandedKey(selectedBrand.key);
    } else if (!expandedKey) {
      setExpandedKey(brands[0]?.key ?? null);
    }
  }, [selectedBrand?.key, brands.length]);

  return (
    <>
      {mobileOpen && (
        <div
          className="fixed inset-0 z-30 bg-ink/30 backdrop-blur-[2px] lg:hidden no-print"
          onClick={onCloseMobile}
          aria-hidden="true"
        />
      )}

      <aside
        className={`no-print fixed inset-y-0 left-0 z-40 flex w-[284px] shrink-0 flex-col border-r border-hairline bg-canvas transition-transform duration-200 lg:static lg:translate-x-0 ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
        aria-label="Danh sách khách hàng và phiên đánh giá"
      >
        <div className="flex items-center justify-between border-b border-hairline px-5 py-5">
          <div className="flex items-center gap-3">
            <BrandMark size={40} />
            <div>
              <div className="font-display text-[16px] font-bold tracking-tight text-ink">GEOSpot</div>
              <div className="text-[9px] font-semibold uppercase tracking-[0.16em] text-muted-ink">
                by Agentee
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onCloseMobile}
            className="ui-icon-btn lg:hidden"
            aria-label="Đóng thanh bên"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-4">
          <button
            type="button"
            onClick={() => {
              onOpenNewModal();
              onCloseMobile();
            }}
            className="ui-btn-primary w-full"
          >
            <Plus className="h-4 w-4" />
            <span>Tạo phiên đánh giá</span>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-3 pb-4">
          <div className="flex items-center justify-between px-2 pb-3">
            <span className="ui-label">Khách hàng</span>
            <span className="rounded-pill bg-surface px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-ink">
              {brands.length}
            </span>
          </div>

          {brands.length === 0 ? (
            <div className="mx-2 rounded-card border border-dashed border-hairline bg-surface/60 px-4 py-6 text-sm leading-relaxed text-slate-ink">
              Chưa có khách hàng nào. Nhấn &ldquo;Tạo phiên đánh giá&rdquo; để bắt đầu.
            </div>
          ) : (
            <ul className="space-y-2">
              {brands.map((brand) => {
                const isSelected = brand.key === selectedBrand?.key;
                const isExpanded = brand.key === expandedKey;
                return (
                  <li key={brand.key}>
                    <div
                      className={`rounded-card border transition-colors ${
                        isSelected ? 'border-brand-yellow bg-yellow-light/45' : 'border-hairline-soft bg-canvas'
                      }`}
                    >
                      <div className="flex items-start gap-1">
                        <button
                          type="button"
                          onMouseEnter={() => onPrefetchAudit(brand.latest.id)}
                          onFocus={() => onPrefetchAudit(brand.latest.id)}
                          onTouchStart={() => onPrefetchAudit(brand.latest.id)}
                          onClick={() => onSelectBrand(brand)}
                          aria-current={isSelected ? 'page' : undefined}
                          className="min-w-0 flex-1 rounded-card px-3.5 py-3 text-left"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0 flex-1">
                              <div className="truncate text-[13px] font-semibold text-ink">{brand.name}</div>
                              <div className="mt-0.5 truncate text-[11px] text-muted-ink">
                                {brand.latest.person_key ? ['Nhân hiệu',brand.latest.config.person_profile?.role||brand.websiteUrl.replace(/^https?:\/\//,'')].filter(Boolean).join(' · ') : brand.websiteUrl.replace(/^https?:\/\//, '')}
                              </div>
                              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                                <span className="ui-pill bg-surface text-slate-ink">
                                  {brand.auditCount} lần đánh giá
                                </span>
                                {brand.isSample && <span className="ui-pill bg-surface text-slate-ink">Mẫu</span>}
                              </div>
                            </div>
                            <div className="shrink-0 text-right">
                              <div className="font-mono text-[18px] font-semibold leading-none tabular-nums text-ink">
                                {brand.latestScore !== null ? brand.latestScore.toFixed(1) : '—'}
                              </div>
                              <div className="mt-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-ink">
                                {brand.latest.person_key&&brand.latest.config.person_version!==3?'PERSONAL GEO':'GEO TỔNG'}
                              </div>
                              <span className={`ui-pill mt-1.5 ${deltaTone(brand.delta)}`}>
                                {deltaLabel(brand.delta)}
                              </span>
                            </div>
                          </div>
                          <div className="mt-2 flex flex-wrap items-center gap-1.5">
                            <span className={`ui-pill ${statusTone(brand.latest.status)}`}>
                              {brand.latest.status === 'awaiting_profile' && brand.latest.config.entity_type !== 'person' ? 'Chờ tạo câu hỏi' : STATUS_TEXT[brand.latest.status] ?? brand.latest.status}
                            </span>
                            <span className="text-[10px] text-muted-ink">
                              Lần cuối {formatDate(brand.latestCompleted?.last_measured_at ?? brand.lastAuditAt)}
                            </span>
                          </div>
                        </button>

                        <button
                          type="button"
                          onClick={() => setExpandedKey(isExpanded ? null : brand.key)}
                          aria-expanded={isExpanded}
                          className="mt-3 mr-2 rounded-pill p-2 text-muted-ink hover:bg-canvas/70 hover:text-ink"
                          aria-label={`${isExpanded ? 'Thu gọn' : 'Mở'} lịch sử ${brand.name}`}
                        >
                          {isExpanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                        </button>
                      </div>

                      {isExpanded && (
                        <ul className="space-y-1 border-t border-hairline-soft px-2 py-2">
                          {brand.audits.map((audit) => (
                            <AuditRow
                              key={audit.id}
                              audit={audit}
                              selected={audit.id === selectedId}
                              onSelect={onSelectAudit}
                              onDelete={onDelete}
                              onPrefetch={onPrefetchAudit}
                              onCloseMobile={onCloseMobile}
                            />
                          ))}
                        </ul>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="border-t border-hairline px-4 py-4">
          <div className="rounded-card bg-surface px-3.5 py-3">
            <div className="ui-label">Cách tính điểm</div>
            <div className="mt-1.5 font-mono text-[11px] leading-relaxed text-slate-ink">
              0.4 × Technical
              <br />
              + 0.6 × Visibility
            </div>
            <div
              className="mt-2 flex items-center gap-1.5 text-[10px] font-semibold text-muted-ink"
              title={providerReady ? 'Có ít nhất một nhà cung cấp AI khả dụng' : 'Cần nạp credit hoặc bật Gemini Search để tạo phiên đánh giá mới'}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${providerReady ? 'bg-success' : 'bg-[#f04438]'}`} />
              Nhà cung cấp AI: {providerReady ? 'Sẵn sàng' : 'Tạm khoá'}
            </div>
          </div>
        </div>
      </aside>
    </>
  );
}
