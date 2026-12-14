# Refactor Log

## Entries

| Date | Refactor | Files/Modules | Verification | Notes |
|---|---|---|---|---|
| 2026-12-14 | Handover cleanup: removed unused locals, unused devDependencies, and legacy `bun.lock`; added CodexMinimal entrypoint/rules and refreshed handover docs. | `server/orgStore.ts`, `src/components/ReportPdfTab.tsx`, `package.json`, `package-lock.json`, `bun.lock`, `AGENTS.md`, `docs/ai/rule-registry.md`, `docs/ai/stack-profile.md`, `docs/ai/test-index.md`, `HANDOFF.md`, `README.md`, `docs/ai/*` indexes | `npm run verify` — lint, 107/107 tests, production build pass; local production smoke pass; Docker image build + runtime smoke pass (`/api/health`, `/`, `/app` redirect) | Protected modules were intentionally not split. `aiClients.ts`, `store.ts`, and `crawler.ts` remain monolithic to avoid a risky pre-handover rewrite. |
