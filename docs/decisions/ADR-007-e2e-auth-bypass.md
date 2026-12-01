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

- Il login Google resta non coperto dagli E2E (non automatizzabile); il rifiuto degli account fuori allow-list è coperto dai test DB (`tests/db/rls.test.ts`).
- In locale restano entrambe le strade: `pnpm test:e2e:login` contro un progetto reale, oppure stack locale + `E2E_AUTH_BYPASS=1` (con `next dev`, avviato da Playwright).

## Revisione 2026-12-01 — primo run in CI e correzioni (`fix/ci-e2e`)

Il primo run del job `e2e` su GitHub Actions è fallito: 7 test su 12 in timeout a `keyboard.press("c")`, 28,9 minuti di Playwright su 30 di job. L'ho riprodotto in locale con lo stesso stack (`supabase start` + migrazioni + seed + utente di test).

### Causa: un bug dell'app, non della CI

In `IssueTable` i default `const { data = [] } = useQuery(...)` creavano un array nuovo a ogni render finché le query caricavano. Colonne e dati della tabella cambiavano identità a ogni render; TanStack Table ricalcolava il modello e accodava in microtask un reset di stato, che causava un altro render, senza fine fino all'arrivo dei dati. Un tasto premuto in quella finestra (la scorciatoia `C`) rendeva il ciclo sincrono: la scheda si bloccava per sempre, perché nemmeno le risposte delle query potevano più essere elaborate. Su un runner lento la finestra è larga e il blocco quasi certo; in produzione poteva capitare a chi preme `C` subito dopo aver aperto un progetto.

Correzione: `src/lib/empty.ts` espone un'unica lista vuota condivisa (`EMPTY`), usata come default in tutte le query (`data = EMPTY`); la tabella ha `autoResetAll: false`. Lo stesso schema c'era in `issue-children.tsx` (un effetto che copiava la lista in uno stato a ogni render).

### Il job gira su un build compilato, non su `next dev`

Con `next dev` ogni rotta viene compilata alla prima visita: in locale la navigazione al dettaglio di un'issue restava in attesa oltre 20 secondi. Il job ora esegue `next build` e `next start` con `NODE_ENV=test`. La regola resta quella del §2: la route esiste solo se il build è fatto con `E2E_AUTH_BYPASS=1` **e** `NODE_ENV=test`; un build di produzione (`NODE_ENV=production`, come su Vercel) non la contiene, e lo step del job `verify` continua a verificarlo (404).

La seconda guardia a runtime è cambiata: prima era "404 se `NODE_ENV` è `production`", ma il bundler sostituisce `process.env.NODE_ENV` con `"production"` in ogni build compilato, quindi nel build di test rispondeva sempre 404. Ora legge l'ambiente reale del server e applica la stessa regola del build: flag a `1` e `NODE_ENV=test`, altrimenti 404. È più stretta di prima (in `next dev` normale ora risponde 404 anche se il file venisse compilato).

### Limiti di tempo

- Job: `timeout-minutes: 15`.
- `supabase start`: 5 minuti, poi errore con lo stato dei container. API Supabase pronta: 60 secondi. Server Next pronto: 60 secondi, poi errore con il log del server.
- Playwright in CI: 60 s per test, 15 s per azione, 30 s per navigazione, 10 s per `expect`, 6 minuti in tutto, stop dopo 4 fallimenti. Prima erano 120 s per test senza limiti intermedi: per questo un blocco costava mezz'ora.
- La CLI Supabase è fissata alla versione 3.4.0 (prima `latest`).

### Alternativa valutata: progetto Supabase reale dedicato agli E2E, con secret di repository

Scartata, resta lo stack locale. Motivi:

- **La CLI non era il problema.** Nel run fallito lo stack è partito e i passi di setup sono andati a buon fine; il tempo è stato speso tutto nei test bloccati dal bug dell'app.
- **Login.** La route di test usa email e password. Su un progetto reale andrebbe abilitato il provider email, oppure usata la service role key: la prima è una porta in più da tenere chiusa in un progetto esposto su internet, la seconda viola §3.5.
- **Stato condiviso.** Gli spec creano issue vere: run concorrenti (due PR, più push) si disturberebbero e il progetto andrebbe ripulito. Lo stack locale nasce vuoto a ogni job.
- **Secret.** Non sono disponibili alle PR da fork né a Dependabot: il job fallirebbe o andrebbe saltato proprio lì.
- **Free tier.** Due progetti attivi al massimo e pausa dopo una settimana di inattività: il progetto principale è già andato in pausa una volta (novembre 2026).
- **Migrazioni.** Ogni PR con una migrazione dovrebbe applicarla a un database condiviso prima del merge.

Da rivalutare solo se `supabase start` dovesse superare spesso il limite di 5 minuti.

### Spec corretti

Gli spec non erano mai girati con un backend vero e avevano quattro difetti propri, corretti senza toccare l'app: tasti premuti prima che React avesse agganciato i listener (`pressUntil` in `e2e/app/helpers.ts`), un'etichetta ambigua ("Testo" è anche il filtro della tabella), campi compilati sull'epic prima che il pannello mostrasse il task, un trascinamento nel calendario che non teneva conto dello scroll della griglia.

Verificato in locale (stack Supabase locale, build di test, impostazioni CI): 12 test su 12 in 1,8 minuti. **Non ancora verificato**: il run su GitHub Actions di questa revisione.
