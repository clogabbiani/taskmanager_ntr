# TASKME NTR

Task manager del team NTR Biosensors (sostituisce Jira). Governance e decisioni: [`CLAUDE.md`](CLAUDE.md); stato: [`STATUS.md`](STATUS.md).

## Setup locale

1. Prerequisiti: Node ≥ 20.18, pnpm 9 (`npm i -g pnpm@9`), un progetto Supabase già configurato ([guida](docs/SETUP_SUPABASE_VERCEL.md)).
2. `pnpm install`
3. `cp .env.example .env.local && cp .env.example .env` e compila `NEXT_PUBLIC_SUPABASE_*` e `DATABASE_URL`.
4. `pnpm db:migrate` — applica le migrazioni in `drizzle/` (schema, RLS, funzioni).
5. `pnpm db:seed` — crea workspace, utenti da `migration/user_mapping.json`, progetti NBI e PN.
   - `pnpm db:seed:demo` — progetto `DEMO` con le 77 issue dell'export Jira NBI mappate secondo CLAUDE.md §7 (idempotente; `--reset` lo svuota e lo ricrea, `--size 500` aggiunge issue generate per le prove di carico, `--dry-run` stampa solo il report). Tocca soltanto `DEMO`.
   - `pnpm import:jira --project NBI` — import definitivo da Jira (M4, [ADR-011](docs/decisions/ADR-011-import-strategy.md)): dry-run di default con report a terminale e in `migration/reports/`; `--apply` scrive e verifica le 10 issue di `migration/sample_check.json`; `--check` rifà solo la verifica. Si ferma se il progetto ha già issue (`--force`). Da lanciare seguendo `docs/CUTOVER.md`.
6. `pnpm dev` → http://localhost:3000, login con Google.
7. Verifiche: `pnpm lint && pnpm typecheck && pnpm test` (i test DB girano su PGlite, nessun Postgres richiesto).
8. E2E: `pnpm exec playwright install chromium && pnpm test:e2e`.
   - Gli spec in `e2e/app/` richiedono una sessione: `pnpm test:e2e:login` apre Chrome su `/login`, accedi con Google a mano; la sessione finisce in `e2e/.auth/user.json` (ignorato da git). Senza sessione quegli spec vengono saltati.
   - Creano issue vere nel progetto `E2E_PROJECT_KEY` (default `E2E`): crealo prima da Impostazioni → Progetti, non usare `NBI`.
   - In CI (job `e2e`) e, volendo, in locale: stack Supabase locale + login di test, senza Google ([ADR-007](docs/decisions/ADR-007-e2e-auth-bypass.md)). Serve Docker e la CLI Supabase: `supabase start`, poi `.env` con URL, anon key e `DATABASE_URL` stampati da `supabase status`, quindi `pnpm db:migrate && pnpm db:seed && pnpm db:seed:demo && pnpm e2e:user` e infine `E2E_AUTH_BYPASS=1 E2E_PROJECT_KEY=DEMO pnpm test:e2e` (con `E2E_USER_EMAIL` / `E2E_USER_PASSWORD` impostate). La route di login di test non esiste nei build di produzione. In CI gli E2E girano su un build compilato (`NODE_ENV=test next build`, poi `next start` e `E2E_BASE_URL`); in locale Playwright avvia `next dev`.
9. Schema: modifica `src/db/schema.ts`, poi `pnpm db:generate`; SQL manuale con `pnpm drizzle-kit generate --custom`.
10. Stringhe UI solo in `src/i18n/it.ts`.

## Email, job pianificati e backup (M3)

Variabili Vercel, dominio Resend, attivazione della coda email e prove: [docs/SETUP_M3.md](docs/SETUP_M3.md).
