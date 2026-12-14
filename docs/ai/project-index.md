# Project Index

## Purpose

High-level AI-readable map of the Agentee GEOSpot "GEO Audit" app.

## Project Facts

- Product: **Agentee GEOSpot — GEO Audit** (brand presence audit across AI search engines).
- Package manager: **npm** (`package-lock.json` is the source of truth). `bun.lock` was removed on 2026-12-14.
- Framework: **Express 4** API server + **React 19** SPA bundled by **Vite 8**, styled with **Tailwind CSS v4**.
- Detected stack: TypeScript, Node.js 24 (Docker runtime), Express, React, Vite, Tailwind, cheerio, `@google/genai`, jsPDF/html2canvas-pro.
- Active profile: generic.
- Main app entry: `server.ts` (API + dev Vite middleware + production static host). UI entry: `src/main.tsx` -> `src/App.tsx`.
- Public landing entry: `landing.html` -> `src/landing/main.tsx` -> `src/landing/LandingPage.tsx` at `/`; authenticated workspace at `/app`; legacy `/audit-*` / `/brand-*` redirect to `/app/...`.
- Production entry: `server.js` (esbuild bundle of `server.ts`), run with `node server.js`.
- Test command: `npm test` (107 tests).
- Lint/typecheck command: `npm run lint` (`tsc --noEmit`).
- Build command: `npm run build` (`vite build` + `esbuild` server bundle).
- Verify command: `npm run verify` (lint + test + build).
- Smoke command: `npm run dev` then `GET http://localhost:3000/api/health`; production smoke steps are in `HANDOFF.md`.
- CodexMinimal entrypoint: `AGENTS.md`; durable rules: `docs/ai/rule-registry.md`; refactor history: `docs/ai/refactor-log.md`.
- Deployment: `Dockerfile` + `docker-compose.yml` + Nginx + Keycloak OIDC, Node 24 runtime.
- Runtime prerequisites: Node 24 for production (Node 22+ minimum for Gemini SDK), dependencies installed, at least one AI API key.
- Current local state: `node_modules/`, `dist/`, `server.js`, and a local `.env` exist; `.env` is untracked. GitHub repo: `JasonTwendee/agentee-geo-spot` (public).

## Key Areas

| Area | Path | Responsibility |
|---|---|---|
| API entrypoint | `server.ts` | Express routes, auth/org guards, background pipeline kickoff, JSON error handling, Vite/static host |
| Orchestration | `server/store.ts` | `AuditStore` (JSON persistence, `org_id` scoping), crawl→questions and collect→analyze→report pipelines, QA labels |
| Auth / tenancy | `server/auth.ts`, `server/orgStore.ts`, `server/keycloakAdmin.ts`, `server/tenancy.ts` | Keycloak OIDC BFF, signed session, org/member JSON store, Admin API user provisioning, cross-org access checks |
| Crawl + D1–D6 | `server/crawler.ts` | robots.txt/sitemap discovery, bot-UA HTML crawl, brand-type-aware rule-based technical scoring (100 pts; local vs B2B platforms) |
| Business type | `src/lib/businessType.ts` | `inferBusinessType`, category guidance (local_service, b2b_software, ecommerce, saas…) used by crawler + synthesis |
| DataForSEO local profile | `server/dataForSeo.ts` | Google Maps live SERP for local brands (rating, reviews, address, phone, place_id); `$0.002`/call, 7-day cache, B2B skip |
| AI providers | `server/aiClients.ts` | Question generation, 4-platform collection, classification, synthesis, blueprint |
| AI helpers | `server/aiHelpers.ts` | Model selection, retry classification, prompts, deterministic fallbacks, Anthropic block parsing |
| AI cache | `server/aiCache.ts` | 24h disk cache in `data/ai-cache.json` (responses, classifications, blueprints), namespaced by `orgId` |
| Citations | `server/citationResolver.ts` | Redirect unwrapping, tracking-param cleanup, HTTP liveness probes |
| URL security | `server/urlSecurity.ts` | SSRF guard (`validatePublicUrl`, `safeFetchPublicUrl`) |
| Seed data | `server/seedData.ts` | Built-in Twendee sample audit, used only when `data/audits.json` is absent/empty |
| Domain contracts | `src/types/audit.ts` | All shared interfaces/enums (AuditRun, scores, analysis, tech checks, blueprint) |
| Scoring | `src/lib/scoring.ts` | Deterministic GEO scoring, branded/unbranded split, competitor matrix, telemetry, QA agreement |
| PDF export | `src/lib/pdfExport.ts`, `src/lib/pdfPagination.ts` | Client-side DOM→canvas→A4 PDF with smart page slicing |
| Public landing | `landing.html`, `src/landing/*` | Marketing page at `/` (no pricing): trust strip, problem, how-it-works, benefits, interactive report charts, real Twendee leadership team, FAQ; scroll reveal, sticky mobile CTA, CTAs to `/app`; separate Vite entry |
| UI shell | `src/App.tsx` | Audit list, 1.8s polling, brand progress + 5 audit tabs + report, all API actions |
| UI tabs | `src/components/*.tsx` | Brand sidebar + progress, new-audit modal, pipeline banner, overview, technical, questions, evidence/QA, action plan, report |
| Persistence | `data/audits.json`, `data/ai-cache.json`, `data/orgs.json` | File-based app state; Keycloak has its own Postgres |
| Docker image | `Dockerfile`, `.dockerignore` | Node 24 multi-stage build; runs `node server.js`; data volume at `/app/data` |
| Deployment stack | `docker-compose.yml`, `deploy/` | App + Nginx; Keycloak + Postgres at `/opt/keycloak`; TLS-ready; healthcheck |
| Static assets | `public/assets/aistudio/`, `.aistudio/artifacts/` | AI Studio images, spec copy, verification screenshots |

## Main Workflows

| Workflow | Entry Files | Notes |
|---|---|---|
| Public landing | `GET /` → `dist/landing.html` (Vite dev: `landing.html`) | Anonymous marketing page; `/app` requires a session; old `/audit-*` / `/brand-*` deep links 302 to `/app/...`; `robots.txt` disallows the app |
| Create audit | `src/components/NewAuditModal.tsx` → `POST /api/audits` → `server/store.ts` | URL + Low/Medium/High; server forces level config (questions/repeat/crawl), platform cap (Low 2, Medium/High 3), default Low ChatGPT+DeepSeek; validates URL (SSRF), starts crawl/questions, returns 201 immediately |
| Crawl + technical score | `executeCrawlAndQuestionsPipeline` → `server/crawler.ts` | robots.txt, sitemap/index, up to `max_crawl_pages`, bot UA, brand-type-aware D1–D6 checks + DataForSEO Google Maps local profile; `POST /technical/recrawl` re-crawls technical only and re-synthesizes |
| Detect site identity | `detectSiteIdentityWithLLM` / `buildFallbackSiteIdentity` | Auto-detect brand, aliases, market, industry after crawl; heuristic fallback |
| Generate/approve questions | `generateQuestionsWithLLM` → `QuestionsTab` → `PUT /questions` → `POST /run` | 10/25/50 questions by level; DataForSEO GBP facts are injected so factual address/rating questions are avoided; user must approve ≥1 |
| Collect AI answers | `POST /api/audits/:id/run` → `executeCollectAnalyzeAndReportPipeline` | Base run per question/platform; High adds adaptive retry for up to 10 ambiguous questions ×2; partial responses persisted; auto-resume after restart; 24h cache |
| Classify + score | `classifyAIResponseWithLLM` → `computeAuditScores` | Hybrid: deterministic brand/domain checks; skip LLM for clearly empty brand-absent answers; LLM fills visibility/ranking/competitors; failed calls excluded |
| Việt hóa nội dung | `translateTextsToVietnamese` → `translateAuditContent` | Dịch thuộc tính/ngành/category/evidence quote; giữ tên riêng + thuật ngữ chuyên ngành; raw evidence ở JSON/Evidence |
| Synthesize + report | `synthesizeActionPlanWithLLM` → `ReportPdfTab` | Mode-aware depth from `reportDepth.ts`: Low snapshot/Top3/3 actions/no appendix (3–4 pages); Medium Top5/10 recommendations/appendix (7–9); High Top10/full evidence/category insights (10–14); A4 PDF/JSON export |
| Human QA | `EvidenceQATab` → `POST /api/audits/:id/qa` | Stores human labels, recomputes agreements and all scores |
| Re-analyze / re-synthesize | `POST /reanalyze`, `POST /synthesize`, `POST /technical/recrawl` | Reuse stored raw responses to avoid new AI search costs; technical recrawl keeps questions/responses and only refreshes checks/scores/synthesis |
| Production deploy | `Dockerfile` → `docker-compose.yml` → Nginx → Keycloak | GitHub Actions builds GHCR; VM pulls on boot; Keycloak OIDC on the same domain (`/realms`); `geospot_data` volume for JSON state |

## Runtime Model

- Single Node process hosts API, landing and SPA; dev uses Vite middleware, production serves `dist/landing.html` at `/` and `dist/index.html` at `/app`.
- In production the server is the esbuild bundle `server.js`; Nginx proxies to the app container and Keycloak handles authentication. Tailscale Funnel terminates public TLS.
- Pipelines are **in-memory** (`void execute...`) but partial responses/progress are persisted to `data/audits.json`; `resumeStaleAudits()` auto-resumes collecting/analyzing/scoring/reporting audits after restart and recovers paid responses from cache.
- Frontend polls `GET /api/audits/:id` every 1800 ms while status is running.
- `AuditStore` loads `data/audits.json` on boot; if the file is missing/empty it seeds the Twendee sample and persists it.
- AI calls are server-side only; API keys come from environment variables (`.env` in local Compose, server env in production).

## Security Invariants

- Every user-supplied URL must pass `validatePublicUrl` / `safeFetchPublicUrl` before fetch (blocks localhost, private ranges, metadata IPs, DNS rebinding checks per redirect hop).
- API keys are never hardcoded or sent to the client; only boolean capabilities are exposed via `/api/health`.
- Unknown `/api/*` routes and API errors must return JSON, never HTML.
- The app enforces Keycloak OIDC sessions and org-scoped authorization for all `/api/*` routes except `/api/health` and `/auth/*`. Nginx still provides rate limiting and security headers.
- Cross-org IDs return 404; never trust a client-supplied `org_id`.
- Keycloak 26.8.2+ custom service-account clients need the `kc-admin-api` client scope.
- `.env`, `deploy/nginx/.htpasswd`, and `deploy/nginx/.initial-password` are secrets; never add them to the image or repository.

## Lookup Strategy

1. Read `docs/ai/context-map.json`.
2. Read this file.
3. Read `docs/ai/module-index.md`, `route-index.md`, `entity-index.md`, `test-index.md`.
4. Open exact indexed files.
5. Search the source folder.
6. Search whole repository last.

## Production Readiness Docs

| Doc | Path | Purpose |
|---|---|---|
| Index | `../production-readiness/README.md` | Executive summary, severity/status definitions, doc map |
| Current architecture | `../production-readiness/01-current-architecture.md` | System shape, flows, deployment, strengths |
| Issue register | `../production-readiness/02-issue-register.md` | P0/P1/P2 issues with evidence, fix, acceptance criteria |
| Data & jobs | `../production-readiness/03-data-and-jobs.md` | Target schema, migration, queue/worker design |
| Security | `../production-readiness/04-security-auth-tenancy.md` | Threat model, session, SSRF, RBAC, secrets |
| AI & cost | `../production-readiness/05-ai-cost-reliability.md` | Provider matrix, quota, circuit breaker, methodology |
| API & frontend | `../production-readiness/06-api-frontend-performance.md` | SSE, pagination, rate limit, PDF, frontend perf |
| Observability/testing | `../production-readiness/07-observability-testing-cicd.md` | Logs/metrics/traces, tests, CI/CD, staging |
| Deployment/maintenance | `../production-readiness/08-deployment-maintenance.md` | SLO, backup/DR, runbooks, patch cadence |
| Scale-up | `../production-readiness/09-scale-up-plan.md` | Capacity math, stage 0–3, DB/queue scale |
| Product features | `../production-readiness/10-product-features.md` | Features needed for real users |
| Plan | `../codexminimal/plans/2026-12-03-production-readiness-phase-plan.md` | Phased implementation plan |
| Tracker | `../codexminimal/trackers/2026-12-03-production-readiness-tracker.md` | Task-level status/evidence |

## Related Docs

- CodexMinimal entrypoint: `../../AGENTS.md`
- Durable rules: `rule-registry.md`
- Refactor history: `refactor-log.md`
- Product spec: `../../../GEOSpot_MVP_GEO-Audit.md`, `../../public/assets/aistudio/GEOSpot_MVP_GEO-Audit_1e0ac125.md`
- Technical handoff: `../../HANDOFF.md` (current handover, operations runbook, smoke test, known gaps)
- Reference PDFs: `../../../Twendee GEO-Audit.pdf`, `../../../geospot-report-twendee-software.pdf`, `../../../Agentee GEOSpot – Giới thiệu sản phẩm.pdf`
- Deployment: `../../deploy/README.md`
- Demo input/output/cost: `../../DEMO_PACKET.md`
- GCP deployment: `../../deploy/gcp/README.md`
- UI audit + Miro direction: `../../UI-AUDIT.md`
- Architecture notes: `architecture-notes.md`
- Protected paths: `protected-files.md`
