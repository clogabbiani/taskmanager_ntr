# ADR-007 — Playwright in CI: stack locale e login di test

Data: 2026-11-30 · Stato: accettata · Milestone: M2 (PR 3)

## Contesto

Decisione della review M0: Playwright entra in CI da M2. Gli E2E di `e2e/app/` hanno bisogno di un utente autenticato, ma il login è **solo Google** (CLAUDE.md §4) e non si può automatizzare; finora giravano solo in locale, dopo un login fatto a mano (`pnpm test:e2e:login`).

`docs/PROMPT_M2.md` §13 chiede: job separato, Postgres di servizio con le migrazioni applicate, bypass di login **solo in test** con una route che esiste esclusivamente quando `E2E_AUTH_BYPASS=1` e `NODE_ENV=test`, assente dal build di produzione (verificato da un test: 404).

## Decisioni

### 1. Backend del job: stack Supabase locale, non un Postgres nudo

L'app non parla con Postgres direttamente: legge e scrive attraverso PostgREST e Supabase Auth (client `supabase-js`, RLS con il JWT dell'utente). Un semplice `services: postgres` non basterebbe a far partire nemmeno il login. Il job `e2e` avvia quindi lo stack locale della CLI Supabase (`supabase start`: Postgres, PostgREST, Auth, Realtime in container), che **è** un Postgres usa-e-getta a cui applichiamo le nostre migrazioni con `pnpm db:migrate`, più i servizi che l'app si aspetta. Poi `pnpm db:seed`, `pnpm db:seed:demo` (progetto `DEMO`, usato dagli spec con `E2E_PROJECT_KEY=DEMO`) e `pnpm e2e:user`.

`supabase/config.toml` entra nel repo per questo: Studio, Storage e gli altri servizi non necessari sono disattivati; l'email non richiede conferma.

### 2. Route di login di test, fuori dal build di produzione

- File: `src/app/api/e2e/login/route.e2e.ts`. L'estensione `e2e.ts` è una *page extension* di Next.js **solo** quando `E2E_AUTH_BYPASS=1` e `NODE_ENV=test` (`pageExtensions()` in `next.config.ts`). In ogni altro caso Next non vede il file: la route non viene compilata e l'URL risponde 404. `next build` gira sempre con `NODE_ENV=production`, quindi un build di produzione non può contenerla, nemmeno impostando il flag sul server.
- Seconda guardia a runtime nella route (404 se manca il flag o se è produzione), nel caso il file venisse compilato per errore.
- La route **non usa chiavi privilegiate**: fa `signInWithPassword` con il client normale (anon key) per un utente creato prima, poi chiama `claim_signin()` come il callback OAuth. Allow-list, ruoli e RLS restano quelli veri.
- L'utente di test lo crea `scripts/e2e-user.ts` (`pnpm e2e:user`) con la registrazione pubblica dello stack locale (anon key) e lo inserisce in `users` / `workspace_members` come fa il seed. Lo script rifiuta qualunque URL Supabase che non sia `localhost`. La service role key non è coinvolta: il vincolo di §3.5 resta intatto.
- `/api/e2e/` è fra i percorsi pubblici del middleware: serve alla route in test e fa sì che in produzione risponda 404 (pagina inesistente) invece di un redirect al login.

### 3. Verifiche

- `tests/e2e-bypass.test.ts` (Vitest): la funzione che abilita l'estensione è vera solo con entrambe le variabili; la route sta in un file che il build normale non compila.
- Job `verify`, dopo `pnpm build`: avvia il build di produzione **con `E2E_AUTH_BYPASS=1`** e controlla che `GET /api/e2e/login` risponda 404.
- Job `e2e`: progetto Playwright `auth` (`e2e/auth.setup.ts`) passa dalla route, salva la sessione in `e2e/.auth/user.json`; il progetto `app` ne dipende.

Verificato in locale: con `NODE_ENV=test E2E_AUTH_BYPASS=1 next dev` la route risponde; con il solo flag (dev normale) risponde 404.

## Conseguenze

- Gli E2E girano in modalità sviluppo di Next (`next dev` con `NODE_ENV=test`), perché la route non può esistere in un build di produzione: sono più lenti (compilazione alla prima visita), quindi in CI i timeout sono larghi. Next avvisa che `NODE_ENV=test` non è standard: è atteso.
- Il login Google resta non coperto dagli E2E (non automatizzabile); il rifiuto degli account fuori allow-list è coperto dai test DB (`tests/db/rls.test.ts`).
- In locale restano entrambe le strade: `pnpm test:e2e:login` contro un progetto reale, oppure stack locale + `E2E_AUTH_BYPASS=1`.
- **Non verificato in questa sessione**: il job `e2e` non è mai stato eseguito (su questa macchina Docker non è avviato e manca la CLI Supabase). I nomi delle chiavi di `supabase status -o json` cambiano fra versioni della CLI: `scripts/ci-supabase-env.mjs` ne accetta diversi e, se non li trova, fallisce elencando quelli presenti. Il primo run su GitHub dirà se serve un ritocco.
