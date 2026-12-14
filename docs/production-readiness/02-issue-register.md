# 02 — Issue Register (P0 / P1 / P2)

- **Ngày:** 2026-12-03
- **Tổng số issue:** 10 P0 · 14 P1 · 10 P2
- **Liên quan:** [`01-current-architecture.md`](01-current-architecture.md) · [`../codexminimal/plans/2026-12-03-production-readiness-phase-plan.md`](../codexminimal/plans/2026-12-03-production-readiness-phase-plan.md)

> Mỗi issue có **ID cố định** để plan, tracker, PR và commit message tham chiếu. Không đổi ID sau khi đã đưa vào tracker.

---

## 1. Bảng tổng hợp

| ID | Severity | Hạng mục | Vấn đề một dòng | Phase |
|---|---|---|---|---|
| P0-01 | P0 | Data | JSON file persistence, full rewrite, không atomic, lỗi bị nuốt, corrupt → seed | 1 |
| P0-02 | P0 | Jobs | Pipeline in-process, không queue/cancel/timeout/heartbeat | 2 |
| P0-03 | P0 | API/UI | Polling 1.8 giây × 3 request; rate limit 300r/m/IP; payload full audit | 4 |
| P0-04 | P0 | Security | Session/role/revocation chưa đủ chặt; admin surface chưa được giới hạn | 3 |
| P0-05 | P0 | Cost | Không quota/ngân sách/cancel; global key | 2 |
| P0-06 | P0 | Security | SSRF bypass qua DNS, port tùy ý, không giới hạn size; UA bot/robots | 3 |
| P0-07 | P0 | AI/Reliability | Không timeout/circuit breaker cho AI/Keycloak fetch | 2 |
| P0-08 | P0 | Ops | Backup thủ công, single VM, 10h/ngày, disk 20GB, health local | 1/8 |
| P0-09 | P0 | Data/Compliance | Hard delete, không audit log, không report snapshot | 1/7 |
| P0-10 | P0 | Tenancy | Keycloak + orgs.json dual source; không transaction; one-user-one-org | 6/7 |
| P1-01 | P1 | Product | Không có Brand entity; identity auto-detect nhưng không sửa được | 7 |
| P1-02 | P1 | Product | Không scheduling, không alert/notification | 7 |
| P1-03 | P1 | Product | Không share link/client portal/white-label; PDF raster | 7 |
| P1-04 | P1 | API | List không pagination/search; detail quá lớn | 4 |
| P1-05 | P1 | Ops | Không structured log/metrics/traces/Sentry/alert | 5 |
| P1-06 | P1 | Quality | Thiếu integration/e2e/staging; test list thủ công | 5 |
| P1-07 | P1 | Quality | TS chưa strict; không zod; env validation yếu | 5 |
| P1-08 | P1 | API | Chưa versioned/OpenAPI/webhook/API key | 7 |
| P1-09 | P1 | Product | Chỉ tiếng Việt; hardcode; timezone | 7 |
| P1-10 | P1 | Security | RBAC thô; một user một org; không invitation/MFA | 7 |
| P1-11 | P1 | Business | Không billing/usage UI/plan | 7 |
| P1-12 | P1 | Methodology | 1 repeat; CI 0 khi n=1; không lưu model/prompt version; benchmark thiếu | 7 |
| P1-13 | P1 | Crawler | Chỉ fetch/cheerio; không PDF/llms.txt/CWV/hreflang | 7 |
| P1-14 | P1 | Frontend | Bundle lớn; không router/ErrorBoundary; Evidence nặng; a11y | 4 |
| P2-01 | P2 | Code | Monolith file lớn; chưa tách module | 9 |
| P2-02 | P2 | Code | Không ESLint/Prettier | 9 |
| P2-03 | P2 | Frontend | Chưa code split/lazy PDF | 4 |
| P2-04 | P2 | Frontend | Chưa React Router/ErrorBoundary/deep link tab | 4 |
| P2-05 | P2 | Methodology | Chưa benchmark ngành/panel | 8 |
| P2-06 | P2 | AI | Chưa Perplexity/Copilot/AI Overviews | 8 |
| P2-07 | P2 | Product | Chưa product analytics/feature flags | 9 |
| P2-08 | P2 | Ops | Chưa status page/help center | 9 |
| P2-09 | P2 | Data | Chưa export CSV/retention UI | 7 |
| P2-10 | P2 | Repo | Docs drift; local `.git` state varies (`bun.lock` removed 2026-12-14) | 9 |

---

## 2. P0 — Chi tiết

### P0-01 — JSON file persistence không an toàn

**Evidence:**
- `server/store.ts` — `AuditStore` load/persist toàn bộ `data/audits.json`; `fs.writeFileSync` trong `persist()`; `catch {}` nuốt lỗi.
- `server/aiCache.ts` — cùng pattern cho `data/ai-cache.json`; prune + ghi toàn bộ mỗi `set`.
- `server/store.ts` — parse lỗi → fallback seed → `persist()` ghi đè.
- `server/store.ts` — mỗi `update()` gọi `persist()` đồng bộ.

**Impact:**
- Mất toàn bộ audit/org nếu file corrupt hoặc disk đầy.
- Event loop bị block mỗi lần ghi; audit High ghi hàng GB.
- Không thể chạy 2 instance; không transaction; không index/query.
- Lỗi ghi không được báo; không alert.

**Remediation:**
1. Interim: atomic write (`tmp` + `fsync` + `rename`), backup `.bak` trước ghi, quarantine file lỗi, không seed ghi đè, surface lỗi qua `/api/health` + log + alert.
2. Target: migrate sang PostgreSQL; raw response/PDF sang object storage; `schema_version` + migration.
3. Cache: Redis TTL hoặc Postgres TTL; không lưu raw lớn trong JSON.

**Acceptance criteria:**
- [ ] Không còn `writeFileSync` trực tiếp lên file live.
- [ ] Khi file JSON corrupt, server giữ file gốc, tạo `.corrupt-<ts>`, log error, trả readiness `degraded`, **không** ghi seed.
- [ ] Khi disk đầy, mutation trả lỗi rõ ràng; health `degraded`; alert.
- [ ] Có test mô phỏng corrupt file/disk error.
- [ ] Postgres migration có script backfill + rollback.

**Verification:** unit test corrupt/disk-full; integration test restart giữ data; load test ghi 1.000 audit.

**Effort:** L · **Phase:** 1 (interim), 6 (target) · **Depends on:** none.

---

### P0-02 — Pipeline in-process, không job bền vững

**Evidence:**
- `server.ts` — `void executeCrawlAndQuestionsPipeline`.
- `server.ts` — `void executeCollectAnalyzeAndReportPipeline`.
- `server/store.ts` — `activePipelines` chỉ là `Set` trong RAM.
- `server/store.ts` — toàn bộ pipeline trong một function; không timeout/heartbeat.
- `server/store.ts` — `resumeStaleAudits()` tự chạy lại mọi audit stale khi boot.
- `deploy/gcp/README.md` — VM stop 19:00 cắt audit.

**Impact:**
- Audit treo vô hạn nếu một promise không resolve.
- Restart giữa chừng → job mất; resume có thể gọi lại và tính tiền lại.
- Không cancel; không biết job nào đang chạy; không scale ngang.
- Hai request đồng thời (crawl + run) có thể race.

**Remediation:**
- Job table/queue (BullMQ/Redis hoặc pg-boss) + worker riêng.
- Mỗi bước là job: crawl, generate_questions, collect_response, analyze_response, score, synthesize, render_report.
- `idempotency_key`, `attempts`, `timeout_at`, `heartbeat_at`, `cancel_requested`.
- Per-org + per-provider concurrency; priority.
- Cancel endpoint + UI.
- Resume chỉ khi cache còn hạn hoặc user xác nhận.

**Acceptance criteria:**
- [ ] Audit sống sót qua restart; job tự resume đúng bước.
- [ ] Có `POST /api/audits/:id/cancel`; worker dừng trong ≤ 30s.
- [ ] Job quá 15 phút không heartbeat → `failed` + alert.
- [ ] Không có audit `collecting` quá 30 phút mà không có cảnh báo.
- [ ] Không chạy trùng job với cùng idempotency key.

**Verification:** kill process giữa audit; restart; kiểm tra state; test cancel; test 2 request đồng thời.

**Effort:** L · **Phase:** 2 (interim), 6 (target) · **Depends on:** P0-01 (job state cần persist).

---

### P0-03 — Polling + rate limit + payload full audit

**Evidence:**
- `src/App.tsx` — poll mỗi 1.8 giây; mỗi lần `fetchActiveAudit` + `fetchListAndHealth`.
- `src/App.tsx` — `fetchListAndHealth` gọi `/api/audits` + `/api/health` → tổng 3 request/poll.
- `deploy/nginx/geospot.conf` — `limit_req_zone ... rate=300r/m`.
- `server.ts` — list/detail trả full audit; không pagination.
- `server.ts` — tính spend bằng cách duyệt toàn bộ response mỗi request.

**Impact:**
- 3 request/1.8 giây = 100 req/phút/tab; 3 tab = 300/phút → chạm giới hạn Nginx.
- High audit payload 0.5–1 MB; 33 poll/phút → 16–33 MB/phút/tab uncompressed.
- 10 người dùng chung NAT → 503/429 liên tục.
- CPU/bandwidth tăng tuyến tính theo số tab, không theo số audit.

**Remediation:**
- SSE `/api/audits/:id/events` chỉ đẩy `status/progress/counts`; fallback polling 10s khi SSE lỗi.
- Summary endpoint `GET /api/audits/:id/summary`; detail/evidence tách riêng + pagination.
- `ETag`/`If-None-Match`; `Cache-Control`.
- Rate limit theo user/org thay vì IP; nâng giới hạn API read.
- Nginx `proxy_buffering on` cho JSON/static; chỉ `off` cho SSE.

**Acceptance criteria:**
- [ ] 1 tab không tạo quá 10 request/phút khi audit chạy.
- [ ] 20 tab đồng thời sau một IP không nhận 503.
- [ ] Payload mỗi lần cập nhật < 20 KB.
- [ ] UI cập nhật tiến trình trong ≤ 3s.
- [ ] Có load test chứng minh.

**Verification:** k6 50 tab; đo bandwidth; kiểm tra Nginx log.

**Effort:** M · **Phase:** 4 · **Depends on:** P0-02 (progress state).

---

### P0-04 — Session/auth/revocation

**Evidence:** module auth/session, cấu hình Nginx và Keycloak. Chi tiết kỹ thuật đầy đủ lưu nội bộ.

**Impact:**
- Phiên đăng nhập có thể bị lạm dụng hoặc kéo dài quá mức.
- Quyền/trạng thái user thay đổi nhưng chưa được thu hồi ngay.
- Bề mặt quản trị chưa được giới hạn đủ chặt.

**Remediation:**
- Server-side session store; cookie chỉ chứa session ID.
- Re-check membership/status và session version định kỳ.
- Revoke session khi logout/disable/đổi quyền.
- CSRF/CSP/Permissions-Policy; giới hạn admin surface + MFA.
- Idle timeout + absolute timeout.

**Acceptance criteria:**
- [ ] Cookie < 1 KB; không chứa token/email/role.
- [ ] Disable user → request kế tiếp bị 401 trong ≤ 60s.
- [ ] Đổi role → quyền mới có hiệu lực trong ≤ 60s.
- [ ] Logout thu hồi session server-side.
- [ ] Admin surface không truy cập được từ Internet công cộng.
- [ ] CSP không block app; không có inline script lạ.

**Verification:** test disable/demote; kiểm tra cookie; kiểm tra admin surface từ ngoài; CSP report-only.

**Effort:** M · **Phase:** 3 · **Depends on:** P0-10 (membership source).

---

### P0-05 — Không quota/ngân sách AI

**Evidence:**
- `server.ts` — bất kỳ authenticated member tạo audit.
- `server.ts` — bất kỳ member chạy audit.
- `server/store.ts` — không kiểm tra quota/budget.
- `.env.example` — key global, không per-org.
- `server.ts` — spend chỉ token, không USD/ledger.

**Impact:**
- Một user có thể tạo 100 audit High → $224–299+; không ai chặn.
- Không biết org nào đang tiêu bao nhiêu.
- Không thể bán plan/seat.
- Provider quota cạn → ảnh hưởng mọi khách.

**Remediation:**
- `usage_ledger` (org, audit, provider, model, tokens, search_calls, cost_usd).
- `org_quotas` (plan, monthly_audit_limit, monthly_cost_limit, concurrent_limit).
- Preflight estimate + check trước `POST /run`; trả 402/429 nếu vượt.
- Hard cap + alert 80%/100%; admin override.
- Cancel audit; per-org concurrency.
- Billing/plan (Phase 7).

**Acceptance criteria:**
- [ ] Mỗi audit lưu cost thực tế theo provider.
- [ ] Vượt quota → `POST /run` trả 402 kèm lý do.
- [ ] Dashboard usage theo org/audit/provider.
- [ ] Alert khi 80%/100% quota.
- [ ] Có test quota boundary.

**Verification:** integration test tạo audit vượt quota; kiểm tra ledger.

**Effort:** M · **Phase:** 2/7 · **Depends on:** P0-01.

---

### P0-06 — SSRF/crawler safety

**Evidence:** module URL security, crawler và citation resolver. Chi tiết kỹ thuật đầy đủ lưu nội bộ.

**Impact:**
- SSRF có thể truy cập tài nguyên nội bộ ngoài phạm vi cho phép.
- Crawler có thể bị lạm dụng để gây tải hoặc vi phạm robots.
- Response lớn có thể gây cạn bộ nhớ.

**Remediation:**
- Pin DNS/IP đã validate; chỉ cho phép scheme/port an toàn.
- Giới hạn content-length, thời gian đọc và số redirect.
- UA riêng; tuân thủ robots; rate limit theo domain.
- Egress firewall; chặn metadata/private network.
- Coi nội dung crawl là untrusted; delimiter + schema validation.

**Acceptance criteria:**
- [ ] SSRF test không truy cập được private IP.
- [ ] Port nội bộ bị chặn.
- [ ] Response > 5 MB bị cắt/lỗi, không OOM.
- [ ] Robots Disallow được tôn trọng (hoặc có lý do override rõ).
- [ ] UA không giả OpenAI.

**Verification:** security test với harness DNS/port; kiểm tra response lớn.

**Effort:** M · **Phase:** 3 · **Depends on:** none.

---

### P0-07 — Không timeout/circuit breaker

**Evidence:**
- `server/aiClients.ts` — `fetch` OpenAI/Anthropic/DeepSeek không AbortController.
- `server/keycloakAdmin.ts` — fetch Admin API không timeout.
- `server/auth.ts` — OIDC fetch không timeout (ngoài SDK).
- `server/aiClients.ts` — retry/backoff nhưng không circuit breaker.
- `server/store.ts` — `runWithConcurrency` chờ tất cả; một call treo → cả audit treo.

**Impact:**
- Một kết nối treo làm audit không bao giờ kết thúc; UI poll mãi.
- Retry storm khi provider down; tốn thời gian/tiền.
- Keycloak chậm làm login/admin treo.

**Remediation:**
- `AbortController` + timeout cho mọi fetch (15–60s tùy loại).
- Per-step deadline; job deadline.
- Circuit breaker theo provider (open/half-open/closed).
- Retry có jitter; không retry auth/quota.
- Provider health check + fast-fail.

**Acceptance criteria:**
- [ ] Không còn `fetch` nào không có timeout trong server.
- [ ] Provider treo 60s → audit fail trong ≤ 2 phút với lỗi rõ.
- [ ] Provider down 5 phút → circuit open, không gọi liên tục.
- [ ] Có test giả lập timeout.

**Verification:** mock fetch treo; đo thời gian fail; xem log.

**Effort:** M · **Phase:** 2 · **Depends on:** none.

---

### P0-08 — Backup/DR/availability

**Evidence:**
- `deploy/gcp/README.md` — VM schedule theo lịch vận hành.
- `deploy/gcp/README.md` — snapshot/export mô tả, không automation trong repo.
- `docker-compose.yml` — một app instance, volume local.
- `server/store.ts` — lỗi ghi bị nuốt.
- `deploy/gcp/README.md` — khuyến nghị bảo mật, chưa triển khai.

**Impact:**
- Không thể cam kết SLA 24/7.
- Audit bị cắt lúc 19:00; khách ngoài giờ không dùng được.
- Disk 20 GB đầy → mất data âm thầm.
- VM chết → không có failover; backup có thể chưa được test.

**Remediation:**
- 24/7 nếu có khách trả tiền.
- Managed Postgres PITR + snapshot; object storage versioning.
- Backup daily + offsite; restore drill hàng quý; RPO 15 phút, RTO 2 giờ.
- Disk/usage alert; retention job.
- External uptime + alert.
- Multi-instance API ở Phase 8.

**Acceptance criteria:**
- [ ] Uptime 24/7 (trừ maintenance window).
- [ ] Backup tự động hàng ngày; restore test thành công.
- [ ] RPO ≤ 15 phút; RTO ≤ 2 giờ.
- [ ] Alert khi disk > 80%.
- [ ] Có runbook restore.

**Verification:** restore từ backup; đo RTO; chaos test VM reboot.

**Effort:** L · **Phase:** 1/8 · **Depends on:** P0-01.

---

### P0-09 — Hard delete/audit log/report snapshot

**Evidence:**
- `server.ts` — `auditStore.delete` xóa khỏi Map + persist.
- `server/store.ts` — hard delete.
- Không có bảng audit log.
- `ReportPdfTab` render từ live audit; không lưu PDF/snapshot.
- `server/store.ts` — config/questions/scores mutable.

**Impact:**
- Một click xóa mất audit vĩnh viễn; không restore.
- Không biết ai xóa/sửa.
- Báo cáo đã gửi khách có thể thay đổi nếu data đổi; không tái lập.
- Không đáp ứng yêu cầu audit/compliance.

**Remediation:**
- Soft delete (`deleted_at`, `deleted_by`); trash + restore.
- `audit_logs` append-only cho admin/action.
- Immutable `audit_snapshot` + `report_version` (config, model, prompt, scores, PDF object key).
- Report share link trỏ tới version, không live data.

**Acceptance criteria:**
- [ ] Xóa audit → soft delete; restore được trong 30 ngày.
- [ ] Mọi mutation quan trọng ghi audit log.
- [ ] Report đã publish có version + snapshot; không đổi khi audit update.
- [ ] Có test restore/report immutability.

**Verification:** integration test delete/restore; so sánh report version.

**Effort:** M · **Phase:** 1/7 · **Depends on:** P0-01.

---

### P0-10 — Keycloak + orgs.json dual source

**Evidence:**
- `server/orgStore.ts` — org/member JSON; một user một org.
- `server.ts` — tạo org rồi tạo Keycloak user; không transaction/compensation.
- `server.ts` — tạo Keycloak user rồi add member; không compensation.
- `server/auth.ts` — resolve member theo sub/email.
- `server/keycloakAdmin.ts` — reuse user theo email; reset password.

**Impact:**
- Org mồ côi/user mồ côi khi một bước fail.
- Keycloak và orgs.json lệch quyền/trạng thái.
- Một user không thể thuộc nhiều org; không invitation.
- Admin cuối cùng có thể bị disable.

**Remediation:**
- Postgres `organizations`, `memberships` là source of truth; Keycloak chỉ identity.
- Invitation flow + outbox event; idempotent provisioning.
- Role org_owner/org_admin/org_member/brand_viewer; last-admin guard.
- Sync job/health check giữa Keycloak và DB.
- Multi-org membership nếu cần.

**Acceptance criteria:**
- [ ] Tạo org/user là transaction hoặc có compensation; không orphan.
- [ ] Invitation qua email; accept mới tạo membership.
- [ ] Không disable admin cuối cùng.
- [ ] User có thể thuộc nhiều org (nếu bật).
- [ ] Có sync check định kỳ.

**Verification:** integration test fail giữa bước; kiểm tra rollback; test last-admin.

**Effort:** L · **Phase:** 6/7 · **Depends on:** P0-01, P0-04.

---

## 3. P1 — Chi tiết

### P1-01 — Brand entity & identity editing

**Evidence:** `src/lib/brands.ts` (group by domain ở client); `src/types/audit.ts` (NewAuditInput chỉ URL/level/platforms); `server.ts` không có endpoint update config.

**Impact:** AI detect sai brand/aliases/market/industry/competitors thì không sửa được; multi-domain client bị tách; không thể rename/archive/merge.

**Remediation:** bảng `brands` + `brand_domains`; API/UI edit identity/competitors; merge/split domain; audit gắn `brand_id`; migration derive brand từ audit cũ.

**Acceptance:** tạo/sửa/merge brand; audit mới dùng brand đã sửa; trend không gãy; test.

**Effort:** L · **Phase:** 7 · **Depends on:** P0-01.

### P1-02 — Scheduling & notifications

**Evidence:** không có cron/scheduler trong `server.ts`/`server/*`; không notification.

**Impact:** sản phẩm “theo dõi” nhưng phải chạy tay; không alert khi score tụt.

**Remediation:** `schedules` table; worker cron; email/Slack/Zalo; alert rule (score drop, competitor overtake, audit fail); unsubscribe.

**Acceptance:** tạo lịch weekly/monthly; chạy đúng; gửi notification; retry/alert.

**Effort:** L · **Phase:** 7 · **Depends on:** P0-02, P0-05.

### P1-03 — Report sharing/server PDF/white-label

**Evidence:** `src/lib/pdfExport.ts` client-side raster; `ReportPdfTab` 1.183 dòng; không share link.

**Impact:** PDF 2.4–3.6 MB, không search/copy; không gửi khách chuyên nghiệp; không client portal.

**Remediation:** Playwright PDF server-side; `reports` table + object storage; signed share token; branding; report version.

**Acceptance:** PDF < 2 MB, text searchable; share link expiry; white-label logo/màu.

**Effort:** L · **Phase:** 7 · **Depends on:** P0-09.

### P1-04 — Pagination/search/ETag

**Evidence:** `server.ts`; `src/App.tsx`.

**Impact:** list/detail lớn; không tìm audit; poll nặng.

**Remediation:** cursor pagination; search theo brand/domain/status; summary endpoint; ETag.

**Acceptance:** list 1.000 audit vẫn < 500ms; search; ETag 304.

**Effort:** M · **Phase:** 4 · **Depends on:** P0-03.

### P1-05 — Observability

**Evidence:** chỉ `console.log/warn`; không metrics/tracing/Sentry.

**Impact:** không biết lỗi ở đâu; không đo SLO; debug production khó.

**Remediation:** pino + request ID; OpenTelemetry; Sentry; Prometheus; dashboard/alert.

**Acceptance:** trace 1 audit đầy đủ; dashboard 5 chỉ số; alert 5xx/queue/disk/cost.

**Effort:** M · **Phase:** 5 · **Depends on:** none.

### P1-06 — Testing/CI/staging

**Evidence:** `package.json` test list thủ công; không integration/e2e; CI chỉ verify + build.

**Impact:** regression khó phát hiện; deploy mù; không test auth/tenancy/pipeline.

**Remediation:** testcontainers; Playwright; staging; migration dry-run; smoke test; canary.

**Acceptance:** PR chạy integration; staging deploy tự động; smoke pass trước prod.

**Effort:** L · **Phase:** 5 · **Depends on:** P0-01/P0-02.

### P1-07 — Type safety/validation

**Evidence:** `tsconfig.json` không bật strict; không zod; env đọc rải rác.

**Impact:** lỗi runtime; persisted JSON không validate; config thiếu phát hiện muộn.

**Remediation:** strict + noUncheckedIndexedAccess; zod env/request/persisted; fail fast.

**Acceptance:** `tsc` strict pass; invalid request trả 400; invalid env fail startup.

**Effort:** M · **Phase:** 5 · **Depends on:** none.

### P1-08 — API versioning/OpenAPI/webhook

**Evidence:** route không prefix version; không spec; không API key/webhook.

**Impact:** breaking change khó; không tích hợp được.

**Remediation:** `/api/v1`; OpenAPI; API key; webhook + signature; rate limit theo key.

**Acceptance:** spec generate; API key CRUD; webhook retry.

**Effort:** L · **Phase:** 7 · **Depends on:** P0-04.

### P1-09 — i18n

**Evidence:** chuỗi Việt hardcode trong server/UI; không framework i18n.

**Impact:** không bán Malaysia/Singapore; report chỉ tiếng Việt.

**Remediation:** i18n vi/en; message catalog; locale report; timezone.

**Acceptance:** chuyển ngôn ngữ; report theo locale; không hardcode.

**Effort:** M · **Phase:** 7 · **Depends on:** none.

### P1-10 — RBAC/membership/invitations

**Evidence:** `server/orgStore.ts`; `server/auth.ts` roles; `AdminModal`.

**Impact:** mọi member thấy mọi brand; không mời user; không MFA.

**Remediation:** role org/brand; invitation; MFA; SSO sau.

**Acceptance:** brand-level access; invitation accept; MFA admin.

**Effort:** L · **Phase:** 7 · **Depends on:** P0-10.

### P1-11 — Billing/usage

**Evidence:** không plan/seat/invoice; usage chỉ token.

**Impact:** không bán được; không kiểm soát margin.

**Remediation:** plan/seat/quota; usage dashboard; Stripe; invoice.

**Acceptance:** tạo plan; tính usage; invoice; downgrade/upgrade.

**Effort:** L · **Phase:** 7 · **Depends on:** P0-05.

### P1-12 — Methodology/measurement rigor

**Evidence:** `src/lib/scoring.ts` CI; `src/lib/iab.ts`; High chỉ 1 repeat + 10 retry; model version không lưu.

**Impact:** điểm thiếu ổn định; so sánh trend sai; khách mất niềm tin.

**Remediation:** stable question bank + version; repeat 2–3; model/prompt registry; benchmark; QA sampling; hallucination metric.

**Acceptance:** so sánh 2 audit cùng bank; CI hiển thị đúng; model version trong report.

**Effort:** L · **Phase:** 7 · **Depends on:** P1-01.

### P1-13 — Crawler coverage

**Evidence:** `server/crawler.ts` fetch + cheerio; không Playwright; không PDF text; không llms.txt/CWV/hreflang.

**Impact:** SPA/CSR bị chấm sai; bỏ sót tín hiệu AI quan trọng.

**Remediation:** Playwright sample 5–10 trang; PDF text; llms.txt; canonical/hreflang; CWV; structured data validation.

**Acceptance:** CSR audit chính xác; PDF text; check mới có test.

**Effort:** L · **Phase:** 7 · **Depends on:** P0-06.

### P1-14 — Frontend performance/a11y

**Evidence:** bundle 1.37 MB; `src/App.tsx` polling; `EvidenceQATab` render all; không ErrorBoundary/router.

**Impact:** tải chậm; mobile kém; lỗi render trắng trang.

**Remediation:** code split; lazy PDF; router; ErrorBoundary; virtualize; WCAG audit.

**Acceptance:** initial JS < 300 KB gzip; Lighthouse ≥ 90; không lỗi a11y critical.

**Effort:** M · **Phase:** 4 · **Depends on:** none.

---

## 4. P2 — Danh sách

| ID | Vấn đề | Remediation | Phase |
|---|---|---|---|
| P2-01 | `server.ts` 872, `aiClients.ts` 2.613, `store.ts` 994, `ReportPdfTab` 1.183 dòng | Tách module theo domain; giữ API contract | 9 |
| P2-02 | Không ESLint/Prettier | Thêm config + CI lint/format | 9 |
| P2-03 | Chưa code split/lazy PDF | Dynamic import PDF libs; split tab | 4 |
| P2-04 | Chưa React Router/ErrorBoundary/deep link tab | Router + boundary + URL state | 4 |
| P2-05 | Chưa benchmark ngành/panel | Dataset benchmark + percentile | 8 |
| P2-06 | Chưa Perplexity/Copilot/AI Overviews | Provider adapter + rollout flag | 8 |
| P2-07 | Chưa product analytics/feature flags | PostHog/GA4 + flag service | 9 |
| P2-08 | Chưa status page/help center | Statuspage/help docs | 9 |
| P2-09 | Chưa export CSV/retention UI | Export + retention settings | 7 |
| P2-10 | Docs drift; local `.git` state varies (`bun.lock` removed 2026-12-14) | Chuẩn hóa docs/lockfile/repo | 9 |

---

## 5. Mapping issue → phase

| Phase | Issues |
|---|---|
| 0 Baseline | (assessment, backup baseline, flags) |
| 1 Data durability | P0-01, P0-08, P0-09 |
| 2 Jobs/cost/reliability | P0-02, P0-05, P0-07 |
| 3 Security | P0-04, P0-06, P0-10 (một phần) |
| 4 API/frontend | P0-03, P1-04, P1-14, P2-03, P2-04 |
| 5 Observability/testing | P1-05, P1-06, P1-07 |
| 6 Data platform | P0-01, P0-02, P0-10 |
| 7 Product features | P1-01, P1-02, P1-03, P1-08, P1-09, P1-10, P1-11, P1-12, P1-13, P2-09 |
| 8 Scale/DR | P0-08, P2-05, P2-06 |
| 9 Maintenance | P2-01, P2-02, P2-07, P2-08, P2-10 |
