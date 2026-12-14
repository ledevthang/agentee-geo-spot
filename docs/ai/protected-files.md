# Protected Files

## Critical — change only with tests and explicit intent

| Path | Why |
|---|---|
| `src/lib/scoring.ts` | Shared scoring contract used by server and UI; changes alter every reported number and 14 tests |
| `src/types/audit.ts` | Single source of truth for all persisted and API shapes; breaking changes corrupt `data/audits.json` compatibility |
| `server/urlSecurity.ts` | SSRF boundary for all outbound user-controlled fetches |
| `server/store.ts` | Pipeline orchestration, status transitions, persistence semantics |
| `server/crawler.ts` | D1–D6 scoring rules and crawl behavior |

## Sensitive — data or configuration; do not hand-edit during runtime

| Path | Why |
|---|---|
| `data/audits.json` | Live audit state; the store rewrites it on every mutation |
| `data/ai-cache.json` | Live 24h cache; may contain prompt/response snippets |
| `data/orgs.json` | Live organizations/members; tenant and role source |
| `data/ai-cost-events.json` | Cost ledger used for org billing reconciliation |
| `config/ai-pricing.json` | Price table; a wrong value silently misprices every audit |
| `.env` | API keys (gitignored; local + server files currently have only a working Claude key) |
| `.env.example` | Key contract shown to operators; keep names in sync with code |
| `deploy/nginx/.htpasswd` | Basic-auth password hashes; gitignored |
| `deploy/nginx/.initial-password` | Initial plaintext password; delete after changing; gitignored |
| `deploy/certs/` | TLS private keys/certificates; gitignored |
| `server/seedData.ts` | Fallback sample data; large embedded fixture |

## Integration — external API contracts and parsers

| Path | Why |
|---|---|
| `server/aiClients.ts` | Four provider APIs, model names, fallbacks, retry/pacing, cache keys |
| `server/aiHelpers.ts` | Error classification, prompts, deterministic fallbacks, Anthropic block parsing |
| `server/auth.ts` | OIDC/PKCE flow, session cookie, role/org resolution |
| `server/orgStore.ts` | Organization/member persistence and tenancy source of truth |
| `server/keycloakAdmin.ts` | Keycloak Admin API user provisioning |
| `server/citationResolver.ts` | Redirect unwrapping and liveness rules |
| `server.ts` | Public HTTP route contract and JSON-only error behavior |
| `package.json`, `package-lock.json` | Runtime dependency and command contract; `npm ci` in Docker |
| `.github/workflows/build-image.yml` | CI verify + GHCR image contract |
| `Dockerfile` | Production runtime contract (Node 24, prod-only deps, data volume, healthcheck) |
| `docker-compose.yml` | Service topology, ports, env, volume, healthcheck |
| `deploy/nginx/geospot.conf` | Auth, rate limit, proxy timeouts, TLS behavior |

## Invariants

- Never hardcode API keys.
- Never fetch a user-supplied URL without `validatePublicUrl` / `safeFetchPublicUrl`.
- Keep `/api/*` responses JSON on both success and failure.
- Keep failed AI calls out of scoring denominators.
- Preserve human QA labels when re-analyzing or recomputing scores.
- Do not let the LLM decide objective name/domain matching; use `detectBrandMention` and `isDomainMatch`.
- Never publish port 3000 or bypass the Keycloak OIDC session in production.
- Never trust a client-supplied `org_id`; derive it from the session (`server/auth.ts`).
- Never bake `.env`, `data/`, or `deploy/nginx/.htpasswd` into the Docker image.
