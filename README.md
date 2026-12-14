# Agentee GEOSpot — GEO Audit

GEOSpot là workspace GEO Audit cho agency/nhóm marketing: mỗi **brand** (khách hàng) có nhiều **lần audit** theo thời gian để theo dõi tiến trình hiện diện trên AI và sức khỏe kỹ thuật.

## Tình trạng bàn giao

- Stack hiện tại: **TypeScript/Node** (Express + React + Vite); không có kế hoạch port Rust trong đợt bàn giao này.
- Baseline 2026-12-14: `npm run verify` pass — lint, **107/107 unit tests**, production build.
- Hướng dẫn bàn giao/vận hành đầy đủ: [`HANDOFF.md`](HANDOFF.md).
- Quy tắc cho AI assistant: [`AGENTS.md`](AGENTS.md) và [`docs/ai/rule-registry.md`](docs/ai/rule-registry.md).
- Package manager: **npm** (`package-lock.json`); `bun.lock` đã được xóa.

## Chức năng

- Sidebar tổ chức theo **Brand**; mỗi brand có lịch sử nhiều lần audit, điểm GEO, delta và biểu đồ tiến trình.
- Chỉ cần nhập **website URL + mức độ audit (Low / Medium / High)**; có thể chọn 1 hoặc nhiều nền tảng AI (ChatGPT/Claude/DeepSeek). Hệ thống tự nhận diện thương hiệu, tên gọi khác, thị trường/ngôn ngữ, ngành và đối thủ.
- Crawl website bằng danh tính bot AI, chấm điểm Technical Readiness D1–D6 (100 điểm).
- **Chấm theo loại hình:** local service dùng `LocalBusiness/BeautySalon`, Google Business Profile, Yelp, Facebook, Instagram, TikTok, Booksy/Fresha; B2B dùng `Organization`, LinkedIn, Clutch, G2, GoodFirms — không bắt tiệm nail phải có LinkedIn/Wikipedia.
- Sinh bộ câu hỏi theo 5 nhóm nhu cầu, cho phép duyệt/sửa trước khi chạy.
- Gửi câu hỏi tới tối đa 4 nền tảng AI có web search, lưu nguyên văn + nguồn trích dẫn + trạng thái link.
- Đọc câu trả lời (LLM + kiểm tra deterministic), chấm điểm AI Visibility, tách **khách đã biết tên** / **khách chưa biết tên**, lập ma trận đối thủ.
- **Chẩn đoán trực diện:** block “Vì sao khách chưa biết tên thấp” nêu số câu AI nhắc, nhóm yếu, đối thủ được chọn thay và phần website còn thiếu.
- **Local ground truth:** Google Maps profile qua DataForSEO (rating, review, địa chỉ, phone) cho local/healthcare/hospitality; cache 7 ngày, ~$0.002/lần; B2B bỏ qua.
- **Việt hóa nội dung:** thuộc tính AI, ngành, category Google Maps và evidence quote được dịch sang tiếng Việt; PDF chỉ hiển thị bản dịch, bản gốc lưu trong JSON/Evidence. Toast/UI không còn chữ “cache”.
- Báo cáo **IAB AI Visibility 4P**: Presence → Prominence → Portrayal → Persuasion, kèm mức đo Exploratory/Directional và giới hạn đo.
- Overview nêu thẳng **điểm mạnh / điểm yếu**, ưu tiên điểm yếu bằng màu đỏ; Action Plan gắn với từng điểm yếu.
- **Smooth UX:** toast phản hồi, prefetch/cache audit khi hover brand, scroll-to-top khi đổi tab, deep link `/brand-<domain>`, PDF export có progress + toast.
- Sinh Executive Summary + Action Plan, xuất báo cáo A4 PDF/JSON.
- Hiển thị thời điểm đo; cache câu trả lời 24h để tiết kiệm, nút **Đo lại AI** bỏ cache để đo mới.
- Kiểm chứng thủ công để đo tỷ lệ khớp giữa AI và người chấm.

## Mức độ audit

| Mức | Câu hỏi | Lặp | AI tối đa | Trang crawl | Output chính |
|---|---:|---:|---:|---:|---|
| Low | 10 | 1 | 2 mặc định / 3 tối đa | 10 | Snapshot, Top 3 đối thủ, 3 việc chính |
| Medium | 25 | 1 | 3 | 20 | Top 5, citation, 10 recommendations |
| High | 50 | 1 + retry tối đa 10 câu ×2 | 3 | 30 | Top 10, full evidence, action plan đầy đủ |

## Nguồn dữ liệu, provider & cache

- **Collection mặc định:** OpenAI `gpt-4.1-mini` + web search; Low mặc định 2 AI ~$0.22 (3 AI ~$0.33), Medium 3 AI ~$0.80–1.05, High 3 AI ~$2.24–2.99 (có selective retry).
- **Collection tiết kiệm:** OpenRouter `deepseek/deepseek-v4.1-flash:online` (~$0.19/25 call; dùng trong Low/Medium).
- **Sinh câu hỏi / phân loại / tổng hợp:** OpenCode Go DeepSeek hoặc OpenRouter DeepSeek.
- **Gemini:** text fallback; Google Search grounding cần billing (`GEMINI_SEARCH_READY`).
- **Claude:** collection + web search với key Anthropic (gửi qua header `x-api-key`); đã verify 10/10 Low. Đặt `CLAUDE_READY=false` nếu key lỗi/hết credit.
- **Cache 24h** cho câu trả lời, phân loại và blueprint; chạy lại dùng cache để tiết kiệm. Nút **Đo lại AI** gửi `fresh=true` để bỏ cache.
- Mỗi câu trả lời lưu `timestamp`; UI hiển thị “Đo lúc …”.

## Yêu cầu

- Node.js **24** cho production (Gemini SDK cần >=22).
- npm (repo dùng `package-lock.json`).
- Ít nhất một AI API key; `GEMINI_API_KEY` được khuyến nghị.
- Docker + Docker Compose nếu deploy bằng container.

## Chạy local

```bash
npm install
cp .env.example .env
chmod 600 .env
# điền API key vào .env
npm run dev
```

Mở `http://localhost:3000` để xem landing page, hoặc `http://localhost:3000/app` để vào workspace (cần đăng nhập).

## Kiểm tra

```bash
npm run lint       # typecheck
npm test           # 107 unit tests
npm run build      # dist/ + server.js
npm run verify     # lint + test + build
```

## Chạy production

```bash
npm run build
npm start          # NODE_ENV=production node server.js
```

`server.js` là bản bundle của `server.ts`; `npm start` yêu cầu đã chạy `npm run build`.

## Deploy

```bash
./deploy/init.sh                 # tạo .env + legacy basic auth nếu chưa có
# sửa .env, điền AI keys + OIDC_* (xem deploy/keycloak/README.md)
docker compose up -d --build
```

- App + Nginx + volume dữ liệu `geospot_data`; đăng nhập bằng Keycloak OIDC.
- Mặc định Nginx mở port 80/443; đổi `HTTP_PORT`/`HTTPS_PORT` trong `.env` nếu bị chiếm.
- Hướng dẫn đầy đủ (TLS, backup, update, bảo mật): [`deploy/README.md`](deploy/README.md).
- Deploy GCP + GitHub Actions + Tailscale: [`deploy/gcp/README.md`](deploy/gcp/README.md).

> App yêu cầu OIDC session cho HTML và `/api/*` (trừ `/api/health` và `/auth/*`). Không publish trực tiếp port 3000; luôn đặt sau HTTPS và Nginx rate limit.

## Cấu trúc chính

| Path | Vai trò |
|---|---|
| `server.ts` | Express API + Vite dev middleware / static production host |
| `server/store.ts` | AuditStore JSON + pipeline crawl/collect/analyze/report |
| `server/crawler.ts` | Crawl robots/sitemap/HTML + D1–D6 |
| `server/aiClients.ts` | 4 nhà AI, retry/pacing/cache, classification, synthesis |
| `server/auth.ts`, `server/orgStore.ts` | Keycloak OIDC, session, tổ chức/thành viên, phân quyền tenant |
| `server/keycloakAdmin.ts` | Tạo/khóa user qua Keycloak Admin API |
| `src/components/AdminModal.tsx` | Quản trị tổ chức và tài khoản |
| `server/urlSecurity.ts` | Chống SSRF |
| `src/lib/scoring.ts` | Chấm điểm GEO deterministic |
| `src/components/` | UI brand progress + 5 tab audit + báo cáo PDF |
| `data/` | `audits.json`, `ai-cache.json`, `orgs.json` (Docker volume) |
| `Dockerfile`, `docker-compose.yml`, `deploy/` | Đóng gói và vận hành; `deploy/keycloak/` là stack Keycloak |

## Tài liệu

- [`HANDOFF.md`](HANDOFF.md) — bàn giao kỹ thuật, runbook vận hành, smoke test, checklist và known gaps.
- [`deploy/README.md`](deploy/README.md) — vận hành, TLS, backup, bảo mật.
- [`docs/ai/`](docs/ai/) — index điều hướng cho AI coding assistant và rule bền vững.
- [`docs/production-readiness/`](docs/production-readiness/) — đánh giá P0/P1/P2 và target architecture.
- `../GEOSpot_MVP_GEO-Audit.md` — đặc tả MVP.

## Bảo mật

- Không commit `.env`, `data/`, `deploy/nginx/.htpasswd`, `deploy/keycloak/.env`.
- Keycloak 26.8.2+ cần client scope `kc-admin-api` cho service account.
- Audit được scope theo `org_id`; API trả 404 khi truy cập ID của tổ chức khác.
- Rotate API key nếu từng lưu ở file plaintext.
- Mọi URL người dùng nhập đều đi qua kiểm tra SSRF trước khi fetch.
