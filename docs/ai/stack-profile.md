# Stack Profile

Source of truth for stack-specific assumptions used by CodexMinimal.

## Active Profile

- `generic`

## Generic-First Rule

- Detection evidence is not profile activation.
- Keep `generic` active until the user explicitly selects a supported profile or a bundled profile can be justified from repo evidence.
- This repository is a TypeScript/Node monolith. Do not apply NestJS or Rust profile rules.

## Detection Evidence

- `package.json` + `package-lock.json`: npm, TypeScript, Express 4, React 19, Vite 8, Tailwind CSS 4.
- `server.ts`: Express API + Vite dev middleware/static host.
- `src/`: React SPA + landing page.
- `Dockerfile` + `docker-compose.yml`: Node 24 production image, Nginx edge proxy.
- `server/auth.ts` + `openid-client`: Keycloak OIDC BFF.
- `server/crawler.ts` + `cheerio`: server-side crawler.
- `src/lib/pdfExport.ts` + `jspdf` + `html2canvas-pro`: client-side PDF export.
- `tsconfig.json`: `tsc --noEmit` typecheck only.
- Tests: `node:test` via `tsx`, colocated `*.test.ts`.

## Detected But Generic

- Express, React, Vite, Tailwind CSS, Keycloak OIDC, Docker Compose, Nginx.
- No active `nestjs` or `rust` profile.

## Allowed Profile Skills

- None. Use generic CodexMinimal skills (`project-init`, `project-indexer`, `idsd-orchestrator`, `repo-phase-orchestrator`, `tdd-builder`, `bug-fixer`, `code-reviewer`, `refactor-guardian`).

## Profile-Specific Rules

- None.

## Overrides

- 2026-12-14: Keep the current TypeScript/Node implementation for handover; no Rust migration.

## Product

Agentee GEOSpot — a GEO (Generative Engine Optimization) audit tool. Input: website URL + audit level (Low/Medium/High); brand, aliases, market, industry are auto-detected, competitors are discovered from AI answers. Modes: Low 10q×1×2 AI, Medium 25q×1×3 AI, High 50q×1 + selective retry 10q×2×3 AI; output depth is mode-specific. Audits are grouped by brand/domain to track progress across multiple audit runs. Output: technical AI-readiness score (D1–D6), AI-search visibility score across up to 4 engines, competitor matrix, Action Plan, and A4 PDF report.

## Runtime

| Layer | Technology | Version | Notes |
|---|---|---|---|
| Runtime | Node.js | **24** in production (local tests: 20.19.4) | Gemini SDK requires >=22; Docker image `node:24-bookworm-slim` |
| API | Express | ^4.21.2 | JSON API + Vite middleware/static host in one process |
| Dev loader | tsx | ^4.21.0 | Runs `server.ts` and unit tests |
| Server bundle | esbuild | ^0.28.0 | Bundles `server.ts` → `server.js` (ESM, external packages) |
| Frontend | React | ^19.0.1 | SPA, no router library (tab state) |
| Bundler | Vite | ^8.3.0 | Dev middleware + `vite build` |
| Styling | Tailwind CSS | ^4.3.3 | Via `@tailwindcss/vite` |
| Language | TypeScript | ^7.0.2 | `tsc --noEmit` only |
| Crawler | cheerio | ^1.2.0 | Server-side HTML parsing |
| PDF | jspdf + html2canvas-pro | ^4.2.1 / ^2.6.4 | Client-side raster PDF |
| Tests | node:test via tsx | - | 107 tests in 18 files |
| Runtime deps in production | express, cheerio, @google/genai, dotenv, openid-client, cookie-session | - | Build/UI packages are devDependencies |
| Edge proxy | Nginx | stable-alpine | Rate limit, reverse proxy, TLS-ready; app auth is Keycloak OIDC |
| Packaging | Docker Compose | - | `app` + `nginx` + named data volume; Keycloak is a separate stack |

## External Services

| Service | Auth | Models / Endpoints | Usage |
|---|---|---|---|
| Google Gemini | `GEMINI_API_KEY` | `gemini-3.1-flash-lite`, fallback preview model | Question generation, classification, synthesis, blueprint, Gemini collection with Google Search grounding |
| OpenAI | `OPENAI_API_KEY` | `gpt-4.1-mini`, fallback `gpt-4o-mini`; `/v1/responses`, `/v1/chat/completions` | ChatGPT collection with web search; JSON fallback |
| Anthropic | `ANTHROPIC_API_KEY` | auto-discovered Haiku/Sonnet candidates | Claude collection with web search + prompt caching; JSON fallback |
| DeepSeek | `DEEPSEEK_API_KEY` | `deepseek-flash`, `deepseek-chat` | DeepSeek collection via 3-layer web-search fallback; JSON fallback |
| DataForSEO | `DATAFORSEO_LOGIN` / `DATAFORSEO_PASSWORD` | Google Maps live SERP | Local business profile + review platform discovery |
| Keycloak | OIDC client + admin service account | realm `geospot` | Login/session and user provisioning |

Minimum viable setup: one AI key, Gemini strongly recommended because all non-collection LLM steps prefer it.

## Commands

```bash
npm install
npm run dev        # http://localhost:3000 (Vite middleware)
npm run lint       # tsc --noEmit
npm test           # 107 unit tests
npm run build      # vite build + landing prerender + server.js bundle
npm run verify     # lint + test + build
npm start          # NODE_ENV=production node server.js (after build)
```

Production: `npm run build` → `NODE_ENV=production node server.js`. Docker does this automatically. `npm start` requires `server.js`; do not run it before a build.

## Configuration Files

- `package.json` — scripts/dependencies; `engines.node >=24`.
- `vite.config.ts` — React + Tailwind plugins, `@` alias, optional HMR disable, copies `src/assets` to `dist`; uses `import.meta.dirname`.
- `tsconfig.json` — ES2022, bundler module resolution, JSX react-jsx, `allowImportingTsExtensions`, `noUnusedLocals`, `noUnusedParameters`, `noEmit`.
- `.env.example` — key names, PORT/NODE_ENV, optional HTTP_PORT/HTTPS_PORT, OIDC/Keycloak settings.
- `metadata.json` — AI Studio app metadata.
- `index.html` — Vietnamese SPA shell, fonts, SEO tags.
- `landing.html` — public marketing page entry.
- `Dockerfile`, `.dockerignore`, `docker-compose.yml` — production image and stack.
- `deploy/nginx/geospot.conf` — proxy, rate limit, TLS blocks; legacy basic-auth block is commented.
- `deploy/README.md` — deploy, backup, TLS, security checklist.
- `.nvmrc` — Node 24.

## Persistence

- `data/audits.json` — entire audit state (JSON array), written on every mutation; each run has `org_id`.
- `data/ai-cache.json` — 24h AI response/classification/blueprint cache, namespaced by `orgId`.
- `data/orgs.json` — organizations and members (one user = one org).
- `data/ai-cost-events.json`, `data/ai-pricing.json` — cost ledger and price table.
- Docker uses the named volume `geospot_data` mounted at `/app/data`.
- App data remains file-based (no app database); Keycloak uses its own Postgres stack at `/opt/keycloak`.
- No multi-process locking; run one app instance.

## Local Environment Facts

- Dependencies installed; `dist/` and `server.js` are generated build output.
- Local `.env` exists (untracked, 600). Provider availability is reported by `GET /api/health`; keys may be placeholders or out of credit. Do not assume a key is usable until the capability is `true` and a live call succeeds.
- Docker stack is built by GitHub Actions into GHCR and runs on GCP `agentee-geo-spot`; public HTTPS at `https://geospot.agentee.digital/`. Keycloak runs on the same domain under `/realms/`, `/resources/`, `/admin/`. Data on `/opt/geospot-data`; systemd + Docker restart policies.
- GitHub repo: `JasonTwendee/agentee-geo-spot` (public).
- Use **npm**; `bun.lock` was removed and bun is not installed.
- Full reference docs live in the parent folder (`GEOSpot_MVP_GEO-Audit.md`, PDFs); current handover guide is `HANDOFF.md`.

## Handover Docs

- `HANDOFF.md` — current handover, operations runbook, smoke test, known gaps.
- `README.md` — product quickstart.
- `deploy/README.md` — Docker/Nginx/TLS/backup.
- `docs/production-readiness/` — P0/P1/P2 assessment and target architecture.
- `docs/ai/` — indexes and durable rules.
