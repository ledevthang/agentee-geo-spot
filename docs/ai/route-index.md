# Route Index

## Routes

| Method | Path | Owner | Entry Point | Input Contract | Output Contract | Notes |
|---|---|---|---|---|---|---|
| GET | `/api/health` | `server.ts` | `getServerCapabilities()` | - | `{ ok, capabilities: { gemini, chatgpt, claude, deepseek } }` | Boolean key availability only |
| GET | `/api/audits` | `server.ts` | `auditStore.list()` | - | `{ audits: AuditListItem[] }` | Summary rows, sorted newest first |
| GET | `/api/audits/:id` | `server.ts` | `auditStore.get(id)` | path id | `{ audit: AuditRun }` / 404 JSON | Polled by UI every 1.8s while running |
| POST | `/api/report-blueprint` | `server.ts` | `generateReportBlueprintWithLLM` | `Partial<AuditRunConfig>` (url required; brand derived if absent) | `{ blueprint }` | Pre-audit value preview; no crawl |
| POST | `/api/audits` | `server.ts` | `auditStore.create` + `executeCrawlAndQuestionsPipeline` | `website_url` + `audit_level` (+ optional overrides) | 201 `{ audit }` | URL-only supported; brand/market auto-detect after crawl; level maps Low 10×1×10 / Medium 25×2×20 / High 50×3×30; kicks background job; audits group by domain into brand process |
| POST | `/api/audits/:id/crawl` | `server.ts` | `executeCrawlAndQuestionsPipeline` | path id | 202 `{ ok, audit }` | Re-crawl + regenerate questions; also used as retry |
| POST | `/api/audits/:id/person-profile/:action` | `server.ts` | `updatePersonV2` | `{ person_fields }` | `{ audit }` | draft clears confirmation, confirm validates and generates |
| POST | `/api/audits/:id/questions/:qid/regenerate` | `server.ts` | `updatePersonV2` | question ID | `{ audit }` | Personal profiles, before collection |
| POST | `/api/audits/:id/questions/generate` | `server.ts` | `executeRegenerateQuestions` | path id | `{ questions, audit }` | Awaits LLM; keeps status when already running |
| PUT | `/api/audits/:id/questions` | `server.ts` | `auditStore.update` | `{ questions: AuditQuestion[] }` | `{ audit }` | Sanitizes text/category/max_level; derives `has_brand_name` |
| POST | `/api/audits/:id/run` | `server.ts` | `executeCollectAnalyzeAndReportPipeline` | path id | 202 `{ ok, audit }` | Profile audits require confirmation and no invalid questions. V3 follows the brand approval rule. Other audits require ≥1 approved question. collect→analyze→score→synthesize in background |
| POST | `/api/audits/:id/reanalyze` | `server.ts` | `executeReanalyzeOnly` | path id | `{ audit }` / 404 / 500 | Reclassifies stored `raw_response`, preserves human labels, no new search calls |
| POST | `/api/audits/:id/qa` | `server.ts` | `saveHumanQALabel` | `{ responseId, brand_mentioned, visibility_level, is_top3, notes? }` | `{ audit }` / 404 | Recomputes QA agreement + all scores |
| POST | `/api/audits/:id/synthesize` | `server.ts` | `synthesizeActionPlanWithLLM` | path id | `{ audit }` | Requires existing scores; regenerates summary + action plan |
| DELETE | `/api/audits/:id` | `server.ts` | `auditStore.delete` | path id | `{ ok: true }` / 404 | Removes audit from JSON store |
| ANY | `/api/*` (unmatched) | `server.ts` | fallback middleware | - | 404 `{ error }` JSON | Guarantees JSON, never HTML |
| - | `/api/*` errors | `server.ts` | error middleware | - | 500 `{ error }` JSON | Only for `/api` paths |
| GET | `/*` (non-API) | `server.ts` | Vite middleware (dev) or `express.static(dist)` (prod) | - | SPA HTML/assets | Production requires `dist/` and `NODE_ENV=production` |

## Notes

- App routes require a Keycloak OIDC session (`server/auth.ts`); `/api/health` and `/auth/*` are public. Audit routes are scoped by `org_id`; cross-org IDs return 404.
- Background endpoints return immediately (202); clients must poll `GET /api/audits/:id`.
- JSON body limit is 2 MB.
- Production build: `npm run build` emits `dist/` + `server.js`; `npm start` runs `node server.js` (Node 24).
- Docker stack: Nginx → app:3000; only Nginx publishes host ports.
- Nginx proxy timeouts are 600s for LLM-awaiting routes; rate limit 300r/m per IP, burst 100.
