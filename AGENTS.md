# AGENTS.md

Use this file as the Codex / OpenCode / Claude Code entrypoint for the repository. Keep it short; push detailed or frequently changing context into `docs/ai/` and `docs/codexminimal/`.

## Project Facts

- Product: Agentee GEOSpot — GEO Audit (AI-search visibility audit for brands/agencies).
- Stack: TypeScript, Node.js 24 in production, Express 4, React 19, Vite 8, Tailwind CSS 4, cheerio, Keycloak OIDC.
- Backend entry: `server.ts`; production bundle: `server.js` (esbuild); frontend entry: `src/main.tsx`; landing entry: `landing.html` + `src/landing/main.tsx`.
- Package manager: **npm** (`package-lock.json`). Do not add `bun.lock` or switch package managers.
- Commands: `npm run dev`, `npm run lint`, `npm test`, `npm run build`, `npm run verify`, `npm start`.
- Tests: 107 unit tests in 18 colocated files (`src/**/*.test.ts`, `server/*.test.ts`) using `node:test` via `tsx`.
- Handover docs: `HANDOFF.md` (operations + handover checklist), `README.md`, `deploy/README.md`, `docs/production-readiness/`.
- Stack profile: **generic** (see `docs/ai/stack-profile.md`).
- Durable decision: keep the current TypeScript/Node implementation; do not migrate the backend to Rust. Optimize for handover stability, not a language rewrite.

<!-- CODEXMINIMAL:ROUTING START -->
## Always-On Task Router Protocol

Before any non-trivial task, internally classify the request, choose the smallest suitable skill, then decide whether to proceed, ask first, or block.

Use `task-router` for ambiguous, risky, multi-step, protected, refactor, review, scan, or orchestration work. For trivial requests, answer directly.

Default feature intake:
1. `idsd-orchestrator`
2. `repo-phase-orchestrator`
3. Native tool execution (Codex CLI, OpenCode build agent, or Claude Code session)

Do not jump from a rough feature prompt straight into coding. Capture intent, decision evidence, acceptance evidence, and phase boundaries first. Ask first if the task touches protected files, architecture boundaries, env/deploy/database, CI/CD, public API contracts, or wide multi-module changes.

Before implementation, restate the requirement and ask blocking questions when acceptance criteria, actor, scope, data source, or success metric are unclear. Silence is not approval. Start coding only when the intent block is approved.
<!-- CODEXMINIMAL:ROUTING END -->

<!-- CODEXMINIMAL:MODEL_ROUTING START -->
## Model Routing

Default to the cheapest capable model and effort. Escalate only when risk justifies it: complex architecture, multi-module changes, failing tests with unclear cause, database/env/deploy work, or protected boundaries. Never escalate without a concrete reason.
<!-- CODEXMINIMAL:MODEL_ROUTING END -->

<!-- CODEXMINIMAL:CONTEXT_BUDGET START -->
## Context Budget

Start with the smallest budget that can answer the task:
- `low`: indexes plus up to 5 files
- `medium`: indexes plus up to 12 files
- `high`: only for risky, ambiguous, or multi-module work

Do not broad-scan under `low`. If confidence stays low after budget is exhausted, reroute or ask. Rely on the tool's built-in auto-compaction for long sessions; do not manage compaction by hand.
<!-- CODEXMINIMAL:CONTEXT_BUDGET END -->

<!-- CODEXMINIMAL:SEARCH_POLICY START -->
## Search Policy

Always go index-first:
1. `docs/ai/context-map.json`
2. `docs/ai/project-index.md`
3. relevant `docs/ai/*-index.md`
4. indexed files
5. local folders
6. repository-wide search only as last resort

Treat `docs/ai/` as the primary navigation layer. If source code conflicts with an index, trust source code and update the index afterward. If indexes are missing or stale, use `project-indexer`.
<!-- CODEXMINIMAL:SEARCH_POLICY END -->

<!-- CODEXMINIMAL:SKILL_POLICY START -->
## Skill Selection Policy

Use the smallest suitable skill:
- `project-init`: sync `AGENTS.md`, `docs/ai`, `docs/codexminimal`, durable rules, and protected-file guidance
- `project-indexer`: build or repair repository indexes and `context-map.json`
- `idsd-orchestrator`: default gate for intent contract, decision ledger, acceptance evidence, and phase-plan handoff; select `solution_challenger`, `system_designer`, `senior_qa` quality gates only when they add confidence
- `repo-phase-orchestrator`: write the phase plan and tracker, then hand off execution
- profile-specific skills only when `docs/ai/stack-profile.md` shows an active profile; default to `generic`

Prefer deterministic local helpers for repetitive repo operations; fall back to prompt-only work when helpers are missing or blocked. Do not use a broader skill when a narrower one is sufficient.
<!-- CODEXMINIMAL:SKILL_POLICY END -->

<!-- CODEXMINIMAL:TESTING_SPEC START -->
## Testing Specification

- Run `npm run verify` (lint + all unit tests + production build) before declaring handover-ready.
- Add or update a colocated unit test for every behavior change. Do not create a new test directory.
- Do not weaken, skip, or delete a test to make a change pass.
- For a handover smoke test, start the production bundle and check `GET /api/health`, `/`, and `/app` as documented in `HANDOFF.md`.
<!-- CODEXMINIMAL:TESTING_SPEC END -->

<!-- CODEXMINIMAL:PROTECTED_FILES START -->
## Protected Files Policy

Before editing, read `docs/ai/protected-files.md`. If a required change touches a protected file, stop, explain why, and ask for explicit approval first.
<!-- CODEXMINIMAL:PROTECTED_FILES END -->

<!-- CODEXMINIMAL:USER_RULE_MUTATION START -->
## User Rule Mutation Policy

When the user changes a durable rule, persist it immediately in `docs/ai/rule-registry.md` and related generated docs. Treat repeated user-confirmed feedback as durable: write it into the rule registry directly.
<!-- CODEXMINIMAL:USER_RULE_MUTATION END -->
