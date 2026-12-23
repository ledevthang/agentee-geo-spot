# Module Index

## Modules

| Module | Path | Controllers | Services | Providers | Related Tests | Notes |
|---|---|---|---|---|---|---|
| API server | `server.ts` | Express routes | pipeline orchestrators | - | - | Composition root; JSON 404/error handlers; Vite/static host |
| Audit store | `server/store.ts` | - | `executeCrawlAndQuestionsPipeline`, `executeCollectAnalyzeAndReportPipeline`, `executeRegenerateQuestions`, `executeReanalyzeOnly`, `saveHumanQALabel` | - | - | In-memory Map + JSON file; concurrency helper; capabilities |
| Crawler | `server/crawler.ts` | - | `crawlAndAuditWebsite` | `cheerio`, `safeFetchPublicUrl` | - | robots/sitemap, bot-UA crawl, D1–D6 rule checks (100 pts) |
| AI clients | `server/aiClients.ts` | - | `detectSiteIdentityWithLLM`, `generateQuestionsWithLLM`, `collectSingleAIResponse`, `classifyAIResponseWithLLM`, `synthesizeActionPlanWithLLM`, `generateReportBlueprintWithLLM` | Gemini SDK, OpenAI/Anthropic/DeepSeek REST | - | Provider fallbacks, pacing, retry, cache, citations |
| AI helpers | `server/aiHelpers.ts` | - | prompt builder, model picker, error classifiers, deterministic fallbacks, synthesis sanitization, Anthropic block parser | - | `server/aiHelpers.test.ts` | Pure helpers; no network except none |
| AI cache | `server/aiCache.ts` | - | `aiCache` singleton (`get/setResponse`, `get/setClassification`, `get/setBlueprint`) | - | - | 24h TTL, 500 entries/bucket, sha256 keys, `data/ai-cache.json` |
| Citation resolver | `server/citationResolver.ts` | - | `resolveAndVerifyCitations`, `defaultProbeCitationUrl` | `safeFetchPublicUrl` | `server/citationResolver.test.ts` | Unwraps Google/Bing redirects, strips tracking, probes liveness |
| URL security | `server/urlSecurity.ts` | - | `validatePublicUrl`, `safeFetchPublicUrl`, `isBlockedIp` | node:dns, fetch | `server/urlSecurity.test.ts` | SSRF guard; manual redirects; private IPv4/IPv6 blocking |
| Seed data | `server/seedData.ts` | - | `getSeedAudits` | - | - | Complete Twendee sample (10 questions, 12 responses) |
| Domain contracts | `src/types/audit.ts` | - | - | - | - | Single source of truth for all shared shapes |
| API base helper | `src/lib/api.ts` | - | `apiUrl`, `parseAuditIdFromPath`, `getAuditIdFromPath`, `setAuditPath` | - | - | Prefixes `/api/...` with Vite `BASE_URL`; supports deep links `/geospot/audit-<id>` |
| Scoring engine | `src/lib/scoring.ts` | - | `computeAuditScores`, `calculateAnswerScore`, `calculateMarginOfError`, `detectBrandMention`, `isDomainMatch`, `normalizeProviderName`, `buildAppendixEvidenceSummary` | - | `src/lib/scoring.test.ts` | Deterministic, pure; GEO = 0.4 tech + 0.6 visibility |
| PDF pagination | `src/lib/pdfPagination.ts` | - | `computePdfPageSlices` | - | `src/lib/pdfPagination.test.ts` | Avoids slicing rows/keep-blocks; honors forced breaks |
| Toast feedback | `src/components/Toast.tsx` | - | - | - | - | ToastProvider + useToast; auto-dismiss 4.2s, success/error/info, aria-live |
| PDF export | `src/lib/pdfExport.ts` | - | `exportElementToPdf` | `html2canvas-pro`, `jspdf` | - | Raster A4 export with page slices, progress callback, page count return |
| UI shell | `src/App.tsx` | - | - | - | - | State, polling, tab routing, audit cache/prefetch, toasts, scroll reset, brand deep links, all API action handlers |
| Sidebar | `src/components/Sidebar.tsx` | - | - | - | - | Audit list, statuses, delete, score legend, mobile drawer |
| New audit modal | `src/components/NewAuditModal.tsx` | - | - | - | - | URL-only + Low/Medium/High; brand/market/competitors auto-detected; no platform picker |
| Brand grouping | `src/lib/brands.ts` | - | `brandKeyFromUrl`, `groupAuditsByBrand`, `brandProgressHistory`, `auditLevelLabel` | - | `src/lib/brands.test.ts` | Groups audits by domain into brand process; computes latest/previous/delta |
| Progress tab | `src/components/ProgressTab.tsx` | - | - | - | - | Brand-level GEO chart, metric deltas, audit history, create-next-audit CTA |
| Customer copy | `src/lib/copy.ts` | - | `friendlyCopy` | - | - | Rewrites internal/technical wording into customer-friendly Vietnamese; hides review counts; keeps proper nouns/acronyms |
| IAB metrics | `src/lib/iab.ts` | - | `buildIabMetrics`, `iabMeasurementGrade` | - | `src/lib/iab.test.ts` | 4P metrics (Presence/Prominence/Portrayal/Persuasion) + Exploratory/Directional grade |
| IAB panel | `src/components/IabPanel.tsx` | - | - | - | - | Compact 4P cards (Overview + PDF report) + method/limits disclosure |
| Strengths/weaknesses | `src/components/StrengthsWeaknesses.tsx` | - | - | - | - | Red-highlighted weaknesses first, strengths second; shared by Overview and PDF report |
| Audit levels | `src/lib/auditLevels.ts` | - | `getAuditLevelConfig`, `normalizeAuditLevel` | - | `src/lib/auditLevels.test.ts` | Low 10×1×10, Medium 25×2×20, High 50×3×30 |
| Site identity | `src/lib/siteIdentity.ts` | - | `deriveBrandFromUrl`, `deriveAliasesFromBrand`, `detectMarketFromText`, `buildFallbackSiteIdentity` | - | `src/lib/siteIdentity.test.ts` | Heuristic fallback for URL-only audits |
| Pipeline banner | `src/components/PipelineBanner.tsx` | - | - | - | - | 4-step sequential audit banner + run/retry actions + resume missing responses for partial audits |
| Overview tab | `src/components/OverviewTab.tsx` | - | - | - | - | Direct diagnosis hero with shared health/verdict, KPI strip, red weaknesses, IAB 4P, action plan, competitor matrix |
| Technical tab | `src/components/TechnicalTab.tsx` | - | - | - | - | D1–D6 summary/checks, audited-page table, recheck |
| Questions tab | `src/components/QuestionsTab.tsx` | - | - | - | - | Inline edit/add/delete/approve, regenerate, save, run |
| Evidence/QA tab | `src/components/EvidenceQATab.tsx` | - | - | - | - | Raw answers, citations with liveness, confidence filters, human labels, reanalyze |
| Action plan tab | `src/components/ActionPlanTab.tsx` | - | - | - | - | Strengths/weaknesses, prioritized items, category filter, re-synthesize, Markdown download for AI agents via `src/lib/actionPlanMarkdown.ts` |
| Report tab | `src/components/ReportPdfTab.tsx` | - | - | - | - | Print-ready A4 report: verdict/KPIs, platform cards, 1.1 strengths, 1.2 IAB cards, 1.3 summary, visibility funnel, technical, competitor analysis/table, Action Plan, methodology, appendix |
| Data files | `data/audits.json`, `data/ai-cache.json` | - | - | - | - | Runtime state; do not hand-edit while server runs |
| Docker image | `Dockerfile`, `.dockerignore` | - | - | - | - | Node 24 multi-stage build; runtime `node server.js`; `/app/data` volume |
| Compose stack | `docker-compose.yml` | - | - | - | - | `app` + `nginx`; healthcheck; named volume `geospot_data`; configurable host ports |
| Nginx config | `deploy/nginx/geospot.conf` | - | - | - | - | Basic auth, reverse proxy, rate limit, TLS-ready blocks, ACME webroot |
| Deploy docs | `deploy/README.md` | - | - | - | - | Env, auth, run, backup, update, TLS, cost/security checklist |
| Handover docs | `HANDOFF.md`, `README.md`, `AGENTS.md`, `docs/ai/rule-registry.md` | - | - | - | - | Current handover/runbook/checklist; keep commands, env names, and known gaps in sync |

## Constraints

- `src/lib/scoring.ts` and `src/types/audit.ts` are shared by server and client; changes affect both builds and tests.
- Provider model names/config live in `server/aiClients.ts`; do not hardcode keys.
- All new user-supplied URLs must go through `server/urlSecurity.ts`.
- `npm start` requires `server.js`; run `npm run build` first (Docker does this automatically).
- Production Node is **24**; the Gemini SDK requires Node >=22.

## Personal audits V2

New person audits use config.person_version = 2. Unversioned person audits retain V1 scoring and reports. The store pauses at awaiting_profile. PersonReview.tsx handles drafts, confirmation and review. src/lib/personV2.ts defines the intent slots and validation shared with server/personQuestions.ts. src/lib/person.ts weights identity and expertise including positioning equally. New and fully regenerated sets use person_questions = brand and the original five-category questionMix. V2 reports score only named questions and have no action plan. Repeated audits keep the original questions and standard.

New personal audits use person_version = 3. The confirmed profile replaces company identity detection. The technical crawler, QuestionsTab, scoring, competitor analysis, synthesis and PDF all use the brand workflow. Brand and comparison questions require confirmed disambiguating context. Reports from earlier standards stay separate.
