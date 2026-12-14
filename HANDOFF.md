# Agentee GEOSpot — Bàn giao Kỹ thuật & Vận hành

> **Snapshot:** 2026-12-14
> **Trạng thái:** TypeScript/Node monolith đang chạy được; **không chuyển sang Rust**.
> **Mục tiêu bàn giao:** người tiếp nhận có thể cài đặt, chạy, deploy, backup, rollback và kiểm tra sức khỏe hệ thống mà không cần đọc lại toàn bộ source.

Tài liệu này là điểm vào cho bàn giao. Chi tiết nền tảng nằm trong `README.md`, `deploy/README.md`, `docs/ai/`, và `docs/production-readiness/`.

---

## 1. Tình trạng bàn giao

| Hạng mục | Kết quả |
|---|---|
| Typecheck | `npm run lint` — pass |
| Unit tests | `npm test` — **107/107 pass**, 18 file |
| Production build | `npm run build` — pass (`dist/` + `server.js`) |
| Production smoke | **Pass 2026-12-14**: `/api/health` 200 JSON, `/` 200 HTML, `/app` 302 → `/auth/login` (chưa session) |
| Runtime production | Node.js **24** |
| Package manager | **npm** (`package-lock.json`); `bun.lock` đã xóa |
| Auth | Keycloak OIDC BFF, session cookie `geospot.sid` |
| Persistence | JSON file + Docker volume `geospot_data` |
| Deploy | Docker Compose + Nginx; image GHCR; GCP `agentee-geo-spot` |
| Docker image | Build + runtime smoke **pass 2026-12-14** (~320 MB; health/landing/app) |

**Quyết định kỹ thuật đã chốt:** giữ nguyên TypeScript/Node, không port Rust. Mọi tối ưu trước bàn giao chỉ là dọn dead code/dependency và bổ sung tài liệu; không rewrite các module protected.

---

## 2. Sản phẩm & kiến trúc trong 1 phút

Agentee GEOSpot nhận **website URL + mức độ audit (Low/Medium/High)**, tự nhận diện brand/market/industry, crawl website, sinh câu hỏi, thu thập câu trả lời từ các AI có web search, chấm điểm GEO, sinh Action Plan và xuất PDF A4.

```text
Browser (React 19 + Vite)
        │  /api/*, /auth/*
        ▼
Nginx (TLS, rate limit, proxy)
        ▼
Node 24 / Express (server.js)
  ├── server/auth.ts        Keycloak OIDC + session + org scoping
  ├── server/store.ts       AuditStore + crawl/collect/analyze/report pipeline
  ├── server/crawler.ts     robots/sitemap/HTML + D1–D6
  ├── server/aiClients.ts   Gemini / OpenAI / Anthropic / DeepSeek
  ├── server/dataForSeo.ts  Google Maps local profile (optional)
  └── data/*.json           audits, orgs, AI cache, cost events
        │
        ├── Keycloak (OIDC + Postgres, stack riêng)
        └── AI providers / DataForSEO
```

**Stack chính:** TypeScript 7, Node 24, Express 4, React 19, Vite 8, Tailwind CSS 4, cheerio, `@google/genai`, `openid-client`, `cookie-session`, jsPDF + html2canvas-pro (PDF client-side).

---

## 3. Chạy local

### Yêu cầu

- Node.js **24** cho production. Local có thể dùng Node 20.19.4 để test, nhưng production phải 24.
- npm.
- Ít nhất một AI API key; `GEMINI_API_KEY` được khuyến nghị.
- Docker + Docker Compose nếu deploy container.

### Cài đặt

```bash
npm install
cp .env.example .env
chmod 600 .env
# điền API key + OIDC/Keycloak nếu chạy auth thật
npm run dev
```

Mở:

- `http://localhost:3000/` — landing page công khai.
- `http://localhost:3000/app` — workspace; cần đăng nhập Keycloak.
- `http://localhost:3000/api/health` — kiểm tra server và capability của provider.

### Lệnh kiểm tra

```bash
npm run lint       # tsc --noEmit
npm test           # 107 unit tests
npm run build      # dist/ + server.js
npm run verify     # lint + test + build
```

---

## 4. Build & chạy production

```bash
npm run build
NODE_ENV=production node server.js
```

Hoặc:

```bash
npm run build
npm start
```

`npm start` yêu cầu `server.js` đã được build. `server.js` là bundle esbuild của `server.ts`; **không commit** file này (`dist/` và `server.js` nằm trong `.gitignore`).

### Smoke test tối thiểu

```bash
# terminal 1
npm run build
PORT=3100 NODE_ENV=production SESSION_SECRET="$(openssl rand -hex 32)" node server.js

# terminal 2
curl -fsS http://localhost:3100/api/health
curl -fsS http://localhost:3100/ | head
curl -sI http://localhost:3100/app | head
```

Kỳ vọng:

- `/api/health` trả JSON `{ ok: true, capabilities: ... }`.
- `/` trả landing HTML.
- `/app` trả 302 sang Keycloak nếu chưa có session (hoặc 200 nếu đã đăng nhập).

> `SESSION_SECRET` là bắt buộc trong production. Giá trị smoke tạo ngẫu nhiên chỉ dùng cho lần chạy thử; server thật phải dùng secret cố định từ secret manager và không thay đổi tùy tiện (đổi sẽ logout toàn bộ user).

---

## 5. Deploy Docker

```bash
./deploy/init.sh                 # tạo .env + legacy basic auth nếu chưa có
# sửa .env: AI keys, OIDC_*, SESSION_SECRET, APP_URL
docker compose up -d --build
docker compose ps
docker compose logs -f app
```

Kiểm tra:

```bash
curl -s http://localhost/api/health
curl -sI https://geospot.example.com/
```

Nếu Nginx dùng port khác:

```bash
curl -s http://localhost:8080/api/health
```

- Chỉ Nginx publish port 80/443; **không publish trực tiếp port 3000**.
- App + Nginx + volume `geospot_data`.
- Keycloak là stack riêng: `deploy/keycloak/README.md`.
- Hướng dẫn TLS/backup/update/security: `deploy/README.md`.
- GCP + GitHub Actions + Tailscale: `deploy/gcp/README.md`.

---

## 6. Auth, Keycloak & tenancy

- Luồng: browser → `/auth/login` → Keycloak → `/auth/callback` → session cookie `geospot.sid` (HttpOnly, SameSite=Lax, 8h).
- Token không gửi xuống browser; API dùng session server-side.
- Biến môi trường chính:

```env
OIDC_ISSUER=https://auth.example.com/realms/geospot
OIDC_CLIENT_ID=geospot-web
OIDC_CLIENT_SECRET=...
OIDC_REDIRECT_URI=https://geospot.example.com/auth/callback
KEYCLOAK_ADMIN_CLIENT_ID=geospot-admin
KEYCLOAK_ADMIN_CLIENT_SECRET=...
SESSION_SECRET=<random 32+ bytes>
APP_URL=https://geospot.example.com
SUPER_ADMIN_EMAIL=...
TWENDEE_ADMIN_EMAIL=...
COOKIE_SECURE=true
```

- Nếu app container không gọi được issuer public, đặt `KEYCLOAK_INTERNAL_URL=http://keycloak:8080`.
- `COOKIE_SECURE=false` chỉ khi TLS terminate ở upstream (ví dụ Tailscale Funnel) và Nginx nhận HTTP.
- Keycloak 26.8.2+ cần client scope `kc-admin-api` cho service account.
- Role: realm role `super-admin`; org roles `org_admin` / `org_member` trong `data/orgs.json`.
- Mọi audit có `org_id`; API trả 404 khi truy cập audit của org khác. Không tin `org_id` do client gửi.

Chi tiết: `deploy/keycloak/README.md`, `deploy/README.md`, `docs/ai/architecture-notes.md`.

---

## 7. Dữ liệu & backup

### File dữ liệu

| File | Nội dung |
|---|---|
| `data/audits.json` | Toàn bộ audit, response, score, synthesis |
| `data/ai-cache.json` | Cache 24h cho response/classification/blueprint |
| `data/orgs.json` | Organization + member + role |
| `data/ai-cost-events.json` | Cost ledger theo org/audit |
| `data/ai-pricing.json` | Bảng giá model |

Docker dùng volume `geospot_data` mount tại `/app/data`. GCP dùng bind mount `/opt/geospot-data`.

### Backup

```bash
# Local / bind mount
tar -czf "geospot-data-$(date +%F).tgz" data/

# Docker named volume
docker run --rm \
  -v geospot_data:/data:ro \
  -v "$PWD":/backup \
  alpine tar -czf "/backup/geospot-data-$(date +%F).tgz" -C /data .
```

### Restore

1. Dừng app: `docker compose stop app`.
2. Giải nén backup vào đúng volume/bind mount.
3. Kiểm tra quyền file (app chạy user `node`).
4. `docker compose start app`.
5. Kiểm tra `/api/health` và một audit gần nhất.

> **Giới hạn hiện tại:** JSON persistence không có multi-process locking; chỉ chạy **một instance app**. Ghi file đồng bộ mỗi mutation; lỗi ghi có thể bị nuốt. Đây là P0-01 trong `docs/production-readiness/02-issue-register.md`.

---

## 8. AI providers, cache & chi phí

- **Gemini** (khuyến nghị): sinh câu hỏi, phân loại, tổng hợp, blueprint; Google Search grounding cần billing (`GEMINI_SEARCH_READY`).
- **OpenAI**: ChatGPT collection + web search; JSON fallback.
- **Anthropic**: Claude collection + web search + prompt caching; model auto-discovery.
- **DeepSeek**: 3-layer web-search fallback; có thể tắt search bằng `DEEPSEEK_WEB_SEARCH=false`.
- **OpenRouter / OpenCode Go / company gateway**: fallback text/collection tùy cấu hình.
- **DataForSEO**: Google Maps profile cho local brand; cache 7 ngày; B2B skip.
- **Cache 24h**: response/classification/blueprint; nút **Đo lại AI** gửi `fresh=true` để bỏ cache.
- **Cost**: `data/ai-cost-events.json` + `config/ai-pricing.json`; UI có org cost overview và CSV export.

Không hardcode key; chỉ dùng biến môi trường. Nếu key từng nằm trong file plaintext, rotate trước khi bàn giao.

---

## 9. Runbook vận hành

### Health & logs

```bash
curl -s http://localhost/api/health
docker compose ps
docker compose logs -f app
docker compose logs -f nginx
```

### Restart

```bash
docker compose restart app
# hoặc
docker compose up -d --force-recreate app
```

### Update image

```bash
docker compose pull
docker compose up -d
```

### Rollback

```bash
# Giữ tag image cũ trước khi update
docker compose down
GEOSPOT_IMAGE=ghcr.io/...:<old-tag> docker compose up -d
```

Nếu rollback do lỗi dữ liệu: stop app, restore backup, start app. Không restore đè khi app đang chạy.

### Rotate secrets

1. Tạo key mới ở provider/Keycloak.
2. Cập nhật `.env` (hoặc secret manager).
3. `docker compose up -d --force-recreate app`.
4. Kiểm tra health + login.
5. Thu hồi key cũ.

Đổi `SESSION_SECRET` sẽ logout toàn bộ user.

### Disk / log

- Log Docker đã giới hạn `10m × 3` trong compose.
- Theo dõi dung lượng `data/` và `dist/`; backup trước khi update lớn.
- Nếu disk đầy, app có thể không ghi được audit; kiểm tra log và dung lượng.

---

## 10. Checklist bàn giao

### Access & accounts

- [ ] GitHub repo `JasonTwendee/agentee-geo-spot` (quyền admin/CI).
- [ ] GHCR package access.
- [ ] GCP project/VM `agentee-geo-spot` + SSH.
- [ ] DNS + TLS cho domain.
- [ ] Keycloak admin account + realm `geospot`.
- [ ] AI provider accounts: Gemini/OpenAI/Anthropic/DeepSeek/OpenRouter (nếu dùng).
- [ ] DataForSEO account (nếu dùng local profile).
- [ ] Nơi lưu secret an toàn (không gửi qua chat/email plaintext).

### Configuration

- [ ] `.env` production đầy đủ: AI keys, `OIDC_*`, `KEYCLOAK_*`, `SESSION_SECRET`, `APP_URL`, `COOKIE_SECURE`.
- [ ] `npm run verify` pass trên máy bàn giao.
- [ ] `docker compose config` không lỗi.
- [ ] Image GHCR mới nhất pull được.
- [ ] Volume/bind mount dữ liệu đúng đường dẫn.
- [ ] Backup `data/` + `.env` + certs được tạo và **restore thử**.
- [ ] Health check + login + một audit mẫu chạy được.

### Handover notes

- [ ] Người nhận biết các P0 trong `docs/production-readiness/02-issue-register.md`.
- [ ] Người nhận biết chạy `npm run verify` trước mọi thay đổi.
- [ ] Người nhận biết không sửa `data/*.json` khi app đang chạy.
- [ ] Người nhận biết rollback image + restore data.
- [ ] Bàn giao kèm quyền truy cập key/secret qua kênh an toàn.

---

## 11. Known gaps & rủi ro

Các vấn đề dưới đây **chưa được fix** trong đợt bàn giao này; xem chi tiết + acceptance criteria trong `docs/production-readiness/02-issue-register.md`.

| Ưu tiên | Vấn đề | Ảnh hưởng |
|---|---|---|
| P0-01 | JSON persistence, full rewrite, không atomic, lỗi bị nuốt | Mất dữ liệu khi disk lỗi/ghi đồng thời |
| P0-02 | Pipeline in-process, không queue/cancel/timeout/heartbeat | Restart giữa chừng có thể treo audit |
| P0-03 | Polling 1.8s, payload full audit, rate limit theo IP | Tải API/UI khi nhiều audit |
| P0-04 | Session/role/revocation chưa đủ chặt | Rủi ro auth khi mở rộng |
| P0-05 | Không quota/ngân sách/cancel AI | Chi phí AI có thể vượt kiểm soát |
| P0-06 | SSRF còn bypass qua DNS/port/size | Rủi ro crawler |
| P0-07 | Thiếu timeout/circuit breaker cho AI/Keycloak | Request treo, chậm |
| P0-08 | Backup thủ công, single VM | RTO/RPO chưa đảm bảo |
| P0-09 | Hard delete, không audit log/report snapshot | Không truy vết/compliance |
| P0-10 | Keycloak + orgs.json dual source | Lệch quyền khi scale |

**Test gaps:** chưa có automated e2e/integration; `server/store.ts`, `server/aiClients.ts` provider fallbacks và React components chưa có test tự động. Trước khi thay đổi lớn, chạy smoke test thủ công trong mục 4 và cân nhắc bổ sung test.

**Dependency audit (2026-12-14):** `npm audit --omit=dev` báo **4 moderate** trong chuỗi `cheerio → cheerio-select → css-select → css-what`. `npm audit fix` yêu cầu downgrade breaking về `cheerio@0.22.0`; **không chạy `--force`**. Theo dõi bản cheerio/css-what mới và nâng cấp khi có fix không breaking.

---

## 12. Bản đồ tài liệu

| Tài liệu | Dùng để |
|---|---|
| `README.md` | Quickstart sản phẩm + lệnh chính |
| `HANDOFF.md` | Tài liệu này — bàn giao, vận hành, checklist |
| `deploy/README.md` | Docker/Nginx/TLS/backup/security |
| `deploy/gcp/README.md` | GCP VM, systemd, Tailscale, update |
| `deploy/keycloak/README.md` | Keycloak realm/client/user |
| `docs/ai/project-index.md` | Bản đồ module/route/data cho AI assistant |
| `docs/ai/stack-profile.md` | Stack, commands, persistence, môi trường |
| `docs/ai/rule-registry.md` | Rule bền vững của repo |
| `docs/ai/refactor-log.md` | Lịch sử refactor/cleanup |
| `docs/ai/protected-files.md` | File rủi ro cao + invariant |
| `docs/production-readiness/` | Đánh giá P0/P1/P2 + target architecture |
| `DEMO_PACKET.md` | Input/output/cost demo |
| `UI-AUDIT.md` | Audit UI/UX |

---

## 13. Thay đổi trong đợt bàn giao (2026-12-14)

- Giữ nguyên TypeScript/Node; **không** chuyển Rust.
- Xóa dead code nhỏ: unused `orgId()` trong `server/orgStore.ts`, unused `unbrandedMentionRate` trong `src/components/ReportPdfTab.tsx`.
- Xóa dependency không dùng: `motion`, `autoprefixer`.
- Xóa legacy `bun.lock`; npm là package manager duy nhất.
- Thêm `AGENTS.md`, `docs/ai/rule-registry.md`, `docs/ai/refactor-log.md`.
- Cập nhật `docs/ai/stack-profile.md`, `test-index.md`, `dependency-index.md`, `project-index.md`, `protected-files.md`, `context-map.json`.
- Viết lại `HANDOFF.md` (tài liệu này) và bổ sung mục bàn giao trong `README.md`.
- Không split `server/aiClients.ts`, `server/store.ts`, `server/crawler.ts`; đây là thay đổi lớn, rủi ro cao trước bàn giao. Nếu cần, làm thành refactor riêng có test và approval.

**Verification:** `npm run verify` pass (lint + 107/107 tests + build); production smoke test health/landing/app pass; Docker image build + runtime smoke pass.
