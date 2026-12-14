# Rule Registry

Source of persisted durable rules for CodexMinimal.

AGENTS.md is the operational rendered view.
This file is the durable rule source.

## Protected Paths

See `docs/ai/protected-files.md` for the full list and invariants. The highest-risk paths are:

- `src/lib/scoring.ts` — shared scoring contract; changes alter every reported number.
- `src/types/audit.ts` — persisted/API shape contract; breaking changes corrupt `data/audits.json` compatibility.
- `server/urlSecurity.ts` — SSRF boundary for all user-controlled fetches.
- `server/store.ts` — pipeline orchestration, status transitions, persistence semantics.
- `server/crawler.ts` — D1–D6 scoring rules and crawl behavior.
- `server/aiClients.ts`, `server/aiHelpers.ts` — provider contracts, prompts, retries, cost accounting.
- `server.ts` — public HTTP route contract and JSON error behavior.
- `.env`, `data/`, `deploy/nginx/.htpasswd`, `deploy/certs/`, `deploy/keycloak/.env` — secrets/runtime state.

## Generic Workflow Rules

- Use the smallest suitable skill.
- Route new features through intake before execution.
- Read indexes before broad repository search.
- Keep runtime state aligned with the active plan and tracker.
- Write repeated user-confirmed feedback directly into `Promoted Feedback Rules` below.
- For handover work, prefer small, reversible changes with `npm run verify` after each change. Do not start a language rewrite.

## Generic Testing Rules

- Run targeted verification first, then `npm run verify` before handover.
- Every behavior change needs a colocated test (`src/**/*.test.ts` or `server/*.test.ts`).
- Do not weaken, skip, or delete tests to make a change pass.
- Keep build artifacts (`dist/`, `server.js`) out of commits; `npm run build` regenerates them.
- Document any verification gap explicitly in the handover report.

## Active Profile

- `generic` — see `docs/ai/stack-profile.md`.
- No NestJS or Rust profile is active. Do not add profile-specific framework rules.

## Profile-Specific Rules

- None. Keep generic TypeScript/Node/Express rules in this registry and `AGENTS.md`.

## Safety Rules

- Do not commit `.env`, `data/`, private keys, or deployment credentials.
- Do not hardcode API keys.
- Do not fetch a user-supplied URL without `validatePublicUrl` / `safeFetchPublicUrl`.
- Keep `/api/*` responses JSON on success and failure.
- Keep failed AI calls out of scoring denominators.
- Preserve human QA labels when re-analyzing or recomputing scores.
- Do not publish port 3000; production is behind Nginx + Keycloak OIDC.
- Never trust a client-supplied `org_id`; derive it from the session.
- Do not hand-edit `data/audits.json`, `data/ai-cache.json`, or `data/orgs.json` while the server is running.
- Run one app instance only; JSON persistence has no multi-process locking.

## Promoted Feedback Rules

<!-- CODEXMINIMAL:PROMOTED_FEEDBACK_RULES START -->
- 2026-12-14: Keep the current TypeScript/Node implementation. Do not migrate the backend to Rust; optimize for handover stability instead.
- 2026-12-14: Handover must remain operable: document setup/run/deploy/rollback, keep `npm run verify` green, and smoke-test the production bundle before handoff.
- 2026-12-14: "Trim code" means safe dead-code/dependency cleanup, not a large pre-handover rewrite of protected modules. Defer structural splits of `server/aiClients.ts`, `server/store.ts`, and `server/crawler.ts` unless separately approved with tests.
<!-- CODEXMINIMAL:PROMOTED_FEEDBACK_RULES END -->

## User Overrides

- Keep the existing TypeScript/Node stack for this handover. Any future Rust port requires a new explicit decision and an ADR/phase plan.
