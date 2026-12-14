# Test Index

## Unit Tests

| Source | Test | Tests | Notes |
|---|---|---|---|
| `src/lib/scoring.ts` | `src/lib/scoring.test.ts` | 14 | Brand/domain matching, max level, readiness tiers, aggregate scores, branded/unbranded split, failed-call exclusion, appendix evidence, owned products |
| `src/lib/pdfPagination.ts` | `src/lib/pdfPagination.test.ts` | 3 | Single page, cut moved above keep-block, forced break-before |
| `src/lib/auditLevels.ts` | `src/lib/auditLevels.test.ts` | 8 | Level mapping, platform caps/defaults, selective retry, search budget, response estimates, legacy inference |
| `src/lib/reportDepth.ts` | `src/lib/reportDepth.test.ts` | 3 | Low/Medium/High depth matrix, legacy inference, default |
| `src/lib/retrySelection.ts` | `src/lib/retrySelection.test.ts` | 2 | Ambiguity ranking/cap, no retry for uniform high-confidence questions |
| `src/lib/siteIdentity.ts` | `src/lib/siteIdentity.test.ts` | 5 | Brand from domain, aliases, market detection, title preference, owned products |
| `src/lib/brandLeak.ts` | `src/lib/brandLeak.test.ts` | 8 | Brand leakage, branded/unbranded question rules, negative absence/evaluation |
| `src/lib/businessType.ts` | `src/lib/businessType.test.ts` | 4 | Local/B2B inference and guidance |
| `src/lib/brands.ts` | `src/lib/brands.test.ts` | 6 | Brand grouping, progress history, momentum |
| `src/lib/iab.ts` | `src/lib/iab.test.ts` | 3 | IAB 4P metrics and measurement grade |
| `src/lib/competitors.ts` | `src/lib/competitors.test.ts` | 5 | Competitor normalization/aggregation/filtering |
| `src/lib/cost.ts` | `src/lib/cost.test.ts` | 6 | Price resolution, Anthropic/OpenAI line items, provider-reported cost, unknown price |
| `server/urlSecurity.ts` | `server/urlSecurity.test.ts` | 2 | Blocked IP ranges, localhost/private/scheme rejection |
| `server/aiHelpers.ts` | `server/aiHelpers.test.ts` | 21 | Error classification, retryDelay, model choice, prompts, fallbacks, Anthropic parsing/continuation, synthesis sanitization |
| `server/crawler.ts` | `server/crawler.test.ts` | 8 | D2-4 table/list scoring, D5-2 entity signals, review-profile reconstruction/matching |
| `server/citationResolver.ts` | `server/citationResolver.test.ts` | 4 | Redirect wrappers, tracking cleanup, alive status, full resolve/sort |
| `server/orgStore.ts` | `server/orgStore.test.ts` | 3 | Org slug uniqueness, member email/cross-org rules, Keycloak-sub binding |
| `server/tenancy.ts` | `server/tenancy.test.ts` | 2 | Legacy org fallback, cross-org audit denial |

Total: **107 tests** across **18 files**, using Node's built-in test runner via `tsx`.

## Commands

```bash
npm test
# equivalent:
npx tsx --test src/lib/scoring.test.ts src/lib/brandLeak.test.ts src/lib/cost.test.ts src/lib/pdfPagination.test.ts src/lib/auditLevels.test.ts src/lib/reportDepth.test.ts src/lib/retrySelection.test.ts src/lib/businessType.test.ts src/lib/siteIdentity.test.ts src/lib/brands.test.ts src/lib/iab.test.ts server/urlSecurity.test.ts server/aiHelpers.test.ts server/crawler.test.ts server/citationResolver.test.ts server/orgStore.test.ts server/tenancy.test.ts src/lib/competitors.test.ts
```

## E2E Tests

No automated `test/e2e/` suite exists. Manual Playwright checks documented by the team:

| Feature | Test | Notes |
|---|---|---|
| Keycloak login + tenancy | manual Playwright | Super admin, org admin and member login against the real realm; `/api/me` roles; cross-org 404 checks |
| Admin modal | manual Playwright | Account menu, org/member lists, create-org/create-user forms |
| Production OIDC | manual Playwright | Public URL → Keycloak → callback → app; logout clears the Keycloak session |
| Public landing + `/app` split | manual Playwright (local production build) | Anonymous `/` landing; `/app` redirects to Keycloak; signed session gets 200; legacy `/audit-*`/`/brand-*` 302s |

## Gaps

- No automated tests for `server/store.ts` pipelines, `server/aiClients.ts` provider fallbacks, or React components.
- No automated integration/e2e suite yet; manual smoke coverage includes health, UI, Keycloak OIDC, org isolation/IDOR, admin user creation, crawl, dual-platform pipeline, scoring, synthesis, QA, restart persistence, and GCP deployment.
- `npm test` requires dependencies installed (`npm install`).
- Tests are colocated with source. Do not create a new test directory; add `*.test.ts` next to the code it covers.

## Handover Gate

Run `npm run verify` before handoff. Then run the production smoke test in `HANDOFF.md` (health, landing, `/app` auth redirect).
