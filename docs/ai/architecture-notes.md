# Architecture Notes

## System Shape

Single Node process:
- `server.ts` exposes JSON APIs, Vite middleware in dev, static SPA in production.
- `AuditStore` keeps all audits in memory and mirrors them to `data/audits.json`.
- Long-running pipelines are fire-and-forget promises; the UI polls `GET /api/audits/:id` every 1.8s.
- AI calls happen server-side; the browser only sees audit state and capability booleans.

## Authentication & Tenancy

- Keycloak OIDC (realm `geospot`) via a BFF authorization-code + PKCE flow. Express keeps a signed HttpOnly cookie session (`geospot.sid`); access tokens never reach the browser.
- `GET /auth/login`, `GET /auth/callback`, `GET /auth/logout`, `GET /api/me`, `POST /api/me/org` live in `server/auth.ts`.
- `server/orgStore.ts` stores organizations and members in `data/orgs.json`. One user belongs to one organization.
- Super admin is the Keycloak realm role `super-admin`; org roles (`org_admin`, `org_member`) live in `orgs.json`.
- Every audit has `org_id`. Legacy audits default to `twendee`. All audit routes derive the active org from the session and return 404 for cross-org IDs.
- AI cache keys include `orgId`; cache entries are tagged and crash recovery filters by the audit's org.

## End-to-End Flow

1. **Create** (`POST /api/audits`)
   - Form chỉ cần URL + mức độ audit (Low/Medium/High). Brand, aliases, market, industry được nhận diện tự động sau crawl; competitors để AI phát hiện qua câu trả lời.
   - Sidebar nhóm audit theo brand domain; brand có nhiều lần audit và tab Tiến trình theo dõi delta/score history.
  - Validate URL through `validatePublicUrl` (DNS + private IP checks).
  - Map level: Low 10 câu/1 lượt/10 trang · Medium 25/2/20 · High 50/3/30.
  - Persist run (`status=created`) and kick `executeCrawlAndQuestionsPipeline`.
2. **Crawl + questions**
   - `status=crawling`; fetch `robots.txt` (AI bot block detection) and sitemap(s).
   - Crawl up to `max_crawl_pages` with bot UA `ChatGPT-User/1.0`; skip non-HTML; follow internal links only from 2xx/3xx pages.
   - Score D1–D6; then auto-detect site identity (brand, aliases, market, industry) via LLM with heuristic fallback; `status=questions_ready`.
   - `generateQuestionsWithLLM` (Gemini first, fallback providers) with weighted categories; `status=awaiting_approval`.
3. **Approve** (`PUT /questions`)
   - Sanitizes fields; `has_brand_name` forced true for brand/comparison.
4. **Collect** (`POST /run`)
   - Requires ≥1 approved question; clears previous responses.
   - Tasks = approved questions × selected platforms × repeat_count; concurrency 4.
   - Each call: 24h cache lookup → provider call with per-platform pacing and retry → citation resolution.
5. **Analyze**
   - For each successful response: cache lookup → code checks (`detectBrandMention`, `is_brand_domain`) → Gemini JSON classification → deterministic fallback if LLM fails.
   - Classification prompt receives code-derived brand/domain facts.
6. **Score**
   - `computeAuditScores` with technical score + responses; human labels override model fields when reviewed.
7. **Synthesize**
   - LLM summary/action plan from precomputed numbers; deterministic fallback if all providers fail.
   - Final status `done`, `partial` (some failed calls), or `failed`.
8. **Report**
   - `ReportPdfTab` renders A4 HTML, exports raster PDF via html2canvas + jsPDF, supports print and JSON dump.

## Technical Scoring (100 points)

| Code | Dimension | Max | Main checks |
|---|---|---|---|
| D1 | Technical AI Readiness | 20 | robots bot access, static HTML content, sitemap, JSON-LD, PDF dependence |
| D2 | Content Architecture for RAG | 25 | FAQ/question headings, BLUF intro, standalone chunks, tables/lists, acronym explanations |
| D3 | CITABLE Score | 25 | internal linking/orphans, Organization/WebSite/Author schema, commercial schema, About page, brand consistency |
| D4 | Data Density & Information Gain | 15 | numbers per 500 words, external citations, expert quotes, proprietary data/case studies |
| D5 | Entity & Brand Signals | 10 | Organization + sameAs, LinkedIn/Wiki/review platforms, title + meta description |
| D6 | Content Freshness | 5 | dateModified/meta modified, recent visible year |

- `total_score` = sum of dimension scores; readiness tiers: `<20 Kritisch`, `<40 Đầu tiên`, `<60 Đang xây dựng`, `<80 Vững`, `>=80 Gần như sẵn sàng`.
- All checks are rule-based; no LLM in the crawler.

## Visibility Scoring

- Level points: recommended 100, evaluated 80, positioned 65, linked 50, mentioned 35, source_only 15, absent 0.
- `answer_score = achieved_points / question.max_level_points × 100`.
- `visibility_score` = mean of valid answer scores.
- Failed calls (`status !== success`) are excluded from all denominators.
- Branded = brand/comparison questions; unbranded = category/buying_advice/problem_solving.
- CI margin uses repeat-run means when >1 run, otherwise per-answer spread.
- Rates: mentioned, recommended, top3/5/10, cited domain, replaced (competitor listed while brand absent).
- Competitors aggregated from `providers_listed`, normalized names, self row forced in.
- `GEO Total = 0.4 × Technical + 0.6 × Visibility`.
- Human QA labels override model fields, then scores are recomputed.

## AI Provider Strategy

- **Gemini**: primary for question generation, classification, synthesis, blueprint; `ThinkingLevel.LOW`, JSON schemas; fallback model on quota/404.
- **OpenAI**: Responses API with `web_search`; fallback Chat Completions; model fallback.
- **Anthropic**: discovers available models per key (10-min cache), prefers Haiku 5.5 → 4.5 → Sonnet; prompt caching; web_search; continues on `pause_turn`/`max_tokens` (max 2 turns).
- **DeepSeek**: three fallback paths to guarantee web search; model varies by path.
- **Cross-provider fallback**: `callFallbackJsonProvider` tries OpenAI → DeepSeek → Anthropic when Gemini cannot produce JSON.
- **Pacing**: minimum 1100ms between Gemini dispatches, 250ms for others.
- **Retry**: only retryable errors (429/5xx/network); honors `retryDelay`; 2 retries max.
- **Cache**: 24h disk cache keyed by org + platform/prompt/URL/run and by org + brand + question + raw response + citations.

## Production Deployment

- `npm run build` produces `dist/` (SPA) and `server.js` (esbuild ESM bundle of `server.ts`, external packages).
- Vite is dynamically imported only in the non-production branch, so the production image does not install it.
- Runtime dependencies are `express`, `cheerio`, `@google/genai`, `dotenv`, `openid-client`, `cookie-session`; build/UI packages are devDependencies.
- `Dockerfile` is multi-stage: `node:24-bookworm-slim`, `npm ci`, build, then a runtime stage with production dependencies only (~316 MB image).
- `docker-compose.yml` runs `app` + `nginx`; the app is not published directly, only Nginx is.
- Nginx enforces rate limiting (`300r/m`, burst 100), security headers, 600s proxy timeouts for LLM routes, and ACME webroot. App authentication is Keycloak OIDC; the old basic-auth block remains commented for emergency rollback.
- Persistent state is `/app/data`; local Compose uses named volume `geospot_data`, GCP uses bind mount `/opt/geospot-data` (`audits.json`, `ai-cache.json`, `orgs.json`).
- Local host port 80 is already used by another service, so local Compose uses `HTTP_PORT=8080` / `HTTPS_PORT=8443`; server defaults remain 80/443.
- Production deployment is GCP Compute Engine `agentee-geo-spot` (asia-southeast1-b): repo `/opt/geospot`, data `/opt/geospot-data`, Docker Compose, image `ghcr.io/jasontwendee/agentee-geo-spot:latest`, Nginx bound to `0.0.0.0:80/443`, public URL `https://geospot.agentee.digital/`.
- Public routing: `/` serves the marketing landing page (`landing.html` + `src/landing/*`); the authenticated workspace is `/app`. Legacy `/audit-*` and `/brand-*` URLs 302 to `/app/...`. The app shell is `noindex`; `robots.txt` disallows `/app`, `/api`, `/auth`, and `/admin`.
- Keycloak 26.8.2 + Postgres run as a separate stack at `/opt/keycloak`, exposed on the same domain `https://geospot.agentee.digital` through Nginx paths `/realms/`, `/resources/`, `/admin/`, `/js/`, `/login-actions/`. The app reaches Keycloak internally at `http://keycloak:8080` on the shared `geospot_default` network; `KEYCLOAK_INTERNAL_URL` enables the private backchannel while browser redirects use the public issuer.
- `COOKIE_SECURE=false` is intentional on this host because Tailscale Funnel terminates TLS and forwards HTTP to Nginx; the cookie is still HttpOnly + SameSite and the public path is HTTPS.
- Build/push via GitHub Actions to GHCR; VM pulls image on boot or via `deploy/gcp/update.sh`.
- Deploy/backup/TLS instructions: `deploy/README.md`; GCP runbook: `deploy/gcp/README.md`.

## Security

- `validatePublicUrl` rejects non-http(s), credentials in URL, localhost/.local/.internal, private/reserved IPv4 and IPv6, resolves DNS and checks every address.
- `safeFetchPublicUrl` validates every redirect hop manually (max 3 by default), with per-request timeout.
- Citation probes also go through the SSRF guard.
- The app requires a valid Keycloak OIDC session for HTML and `/api/*` (except `/api/health` and `/auth/*`). Tenant scoping is enforced server-side from the session, never from client-supplied `org_id`. Do not publish port 3000.
- Keycloak 26.8.2+ requires the built-in `kc-admin-api` client scope on custom service-account clients; without it Admin API returns 401 even with `manage-users`.
- Do not trust client `org_id`; audit access checks use `server/tenancy.ts` and return 404 for cross-org IDs.

## Known Gotchas

1. `npm start` requires `server.js`; run `npm run build` first (the Docker image does).
2. Production Node must be 24 (`@google/genai` requires >=22; `html2canvas-pro` declares >=24).
3. Pipelines are not durable: restarting the server mid-run leaves `collecting`/`analyzing` stuck.
4. File persistence has no locking; concurrent writers or multiple processes can lose data.
5. `executeReanalyzeOnly` has no per-item fallback around `classifyAIResponseWithLLM`; one thrown error aborts the request.
6. UI polling stops at `failed`; failed runs need manual retry via `/crawl` or `/run`.
7. PDF is raster (large, non-selectable text); a server-side Playwright PDF route remains a backlog item.
8. `GEMINI_API_KEY` placeholder `MY_GEMINI_API_KEY` is treated as missing.
9. `data/audits.json` currently contains one sample; deleting it causes seed regeneration on next boot.
10. The repo has no git history, so diff-based incremental indexing is unavailable.
11. `README.md` is the current quickstart; `HANDOFF.md` is the current handover/runbook; `deploy/README.md` covers Docker/Nginx/TLS/backup.
12. Docker Compose still bind-mounts `deploy/nginx/.htpasswd`; it is unused while basic auth is commented out. Keep the file or remove the mount after the OIDC rollout is permanent.
13. The Vite client bundle is ~1.37 MB minified (~396 KB gzip) as of 2026-12-14; no code splitting yet.
14. The Docker image excludes `.env` and `data/`; secrets and state come from Compose env and the volume.

## Production Readiness

The 2026-12-03 assessment and phased remediation plan live in
`docs/production-readiness/`:

- `README.md` — executive summary, severity/status definitions, decisions.
- `01-current-architecture.md` — current system shape and flows.
- `02-issue-register.md` — P0/P1/P2 issues with evidence and acceptance criteria.
- `03-data-and-jobs.md` — target Postgres/Redis/object-storage/queue design.
- `04-security-auth-tenancy.md` — session, SSRF, RBAC, secrets.
- `05-ai-cost-reliability.md` — provider matrix, quota, circuit breaker, methodology.
- `06-api-frontend-performance.md` — SSE, pagination, PDF, frontend performance.
- `07-observability-testing-cicd.md` — logs/metrics/traces, tests, staging.
- `08-deployment-maintenance.md` — SLO, backup/DR, runbooks.
- `09-scale-up-plan.md` — capacity math and stage 0–3.
- `10-product-features.md` — features needed for real users.

Plan: `docs/codexminimal/plans/2026-12-03-production-readiness-phase-plan.md`
Tracker: `docs/codexminimal/trackers/2026-12-03-production-readiness-tracker.md`
