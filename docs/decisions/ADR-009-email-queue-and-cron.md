# ADR-009 — Email, coda con ritardo e job pianificati

Data: 2026-12-01 · Stato: accettata; **email spente dal 2026-12-02** (vedi Revisione in fondo) · Milestone: M3 (PR 3)

## Contesto

CLAUDE.md §5.4: email via Resend secondo `notification_prefs`, "un'email per evento, mai per evento già letto in-app entro 2 minuti (coda con ritardo)", digest giornaliero opzionale, job alle 07:30 Europe/Rome per `due_soon` e digest. §6.5: export settimanale JSON in Storage. §3.5: service role key solo per script, webhook e job email. `docs/PROMPT_M3.md` §11–§16 chiede Vercel Cron per entrambi i job, un lock contro i doppi invii e una guida operativa.

## Decisioni

### 1. La coda è la tabella `notifications`

Nessuna tabella o servizio in più. Una notifica nasce con `emailed_at = null` (PR 2). Ogni passaggio della coda (`processEmailQueue`):

1. legge le notifiche **non lette**, **non inviate**, create da più di 2 minuti e da meno di 48 ore;
2. scarta quelle il cui tipo è spento nelle preferenze del destinatario (`selectForEmail`, funzione pura);
3. le **blocca** con `claim_notification_emails(ids)`: un `UPDATE … SET emailed_at = now() WHERE emailed_at IS NULL AND read_at IS NULL RETURNING id`. Il passaggio invia solo gli id che gli tornano indietro;
4. compone le email e le invia a Resend in un'unica richiesta batch (massimo 50 per passaggio).

Conseguenze:

- **Letta entro 2 minuti = nessuna email.** Il filtro `read_at IS NULL` è applicato due volte: nella selezione e nel lock, quindi anche una notifica letta fra i due momenti non parte.
- **Due passaggi sovrapposti non inviano due volte.** L'`UPDATE` è atomico: una riga viene restituita a un solo chiamante. È il "lock ottimistico" chiesto dal prompt, provato in `tests/db/email-queue.test.ts`.
- **Idempotente.** Richiamare la route non reinvia nulla.
- **Se l'intera richiesta a Resend fallisce** (rete, limite di frequenza, servizio giù) le righe vengono rilasciate (`emailed_at = null`) e ritentate al passaggio dopo. Se Resend rifiuta un singolo indirizzo, quella notifica non viene ritentata all'infinito: resta segnata e l'errore finisce nel report della route.
- **Le scadenze partono subito.** I 2 minuti servono a non scrivere a chi sta già guardando l'app. Una `due_soon` la crea il job del mattino: aspettare non ha senso, e senza il job dei 2 minuti partirebbe il giorno dopo. `IMMEDIATE_KINDS` la esenta dall'attesa (non dal controllo "non letta").
- **Preferenza spenta**: la notifica resta con `emailed_at = null` (nessuna email è partita, e il campo non mente) ed esce dalla coda da sola dopo 48 ore. Lo stesso vale per le notifiche rimaste in coda mentre il job era fermo: dopo due giorni un'email non serve più.
- **Senza `RESEND_API_KEY`** la coda non blocca e non invia nulla: risponde `disabled`. In `NODE_ENV=test` (unit test e build E2E) non parte mai nessuna richiesta HTTP verso Resend, nemmeno con la chiave impostata (`sendingDisabled`, con test).

### 2. Quali email, e il digest

- Tipo → interruttore: tabella di ADR-008 §6 (`PREF_OF_KIND`).
- **Digest giornaliero** (chi sceglie "Ogni giorno alle 07:30"): elenco delle notifiche delle ultime 24 ore **ancora non lette**, qualunque sia il loro tipo e anche se un'email singola è già partita. Nessuna notifica non letta, nessun digest. Chi vuole solo il riepilogo spegne i tre interruttori; chi li lascia accesi riceve entrambi. Il digest non tocca `emailed_at`.
- Oggetto `[TASKME] DEMO-12: titolo` (su una riga sola), corpo con chi ha fatto cosa, estratto del commento (280 caratteri), pulsante verso l'issue, piede con il link alle preferenze. HTML generato con `@react-email/render` da componenti React (`src/features/email/templates.tsx`: un template per tipo più il digest); alternativa in testo semplice scritta a mano. Il pacchetto `@react-email/components` risulta dismesso su npm e non è usato: i template sono tabelle con stili inline.
- Testi in `src/i18n/it.ts`, sezione `email`.
- Link: `APP_URL`, oppure il dominio di produzione che Vercel espone (`VERCEL_PROJECT_PRODUCTION_URL`).

### 3. Pianificazione — **ESCALATION: il job ogni 2 minuti non può stare in `vercel.json` sul piano Hobby**

Verificato sulla documentazione Vercel (dicembre 2026): sul piano **Hobby** i cron job possono girare **al massimo una volta al giorno** e un'espressione più frequente **fa fallire il deploy** ("Hobby accounts are limited to daily cron jobs. This cron expression would run more than once per day"). Inoltre su Hobby l'orario è preciso all'ora, non al minuto, e gli orari sono sempre in UTC.

Mettere `*/2 * * * *` in `vercel.json`, come chiede il prompt, bloccherebbe quindi i deploy di produzione se il progetto è su Hobby. Per questo:

- **`vercel.json` contiene solo il job giornaliero**, che è compatibile con ogni piano.
- **`/api/cron/email` esiste ed è pronta**, protetta da `CRON_SECRET`; chi la chiama ogni 2 minuti è una scelta di configurazione, non di codice. `docs/SETUP_M3.md` descrive le due strade:
  - **A. Supabase `pg_cron` + `pg_net`** (gratis, consigliata sul piano Hobby): il database chiama la route ogni 2 minuti. Il segreto sta in Supabase Vault, non nel repo.
  - **B. Vercel Pro**: una riga in più in `vercel.json` (`{ "path": "/api/cron/email", "schedule": "*/2 * * * *" }`).
- **Rete di sicurezza**: il job giornaliero fa comunque un passaggio della coda. Senza A né B le email partono una volta al giorno invece che dopo 2 minuti: degradato, ma niente va perso entro le 48 ore.

**Decisione che spetta a Claudio**: A oppure B. Fino ad allora vale la rete di sicurezza. Il vincolo "Vercel Cron" di CLAUDE.md §5.4 riguarda il job delle 07:30, che resta su Vercel Cron.

### 4. Il job giornaliero e le 07:30 di Roma

`/api/cron/daily` fa, nell'ordine: notifiche `due_soon`, digest, export settimanale (solo il lunedì), un passaggio della coda email. Ogni passo è isolato: se uno fallisce gli altri girano lo stesso e la risposta (HTTP 500 con il dettaglio) dice quale.

- **Ora legale**: Vercel pianifica in UTC. `vercel.json` ha due voci, `30 5 * * *` → `/api/cron/daily` e `30 6 * * *` → `/api/cron/daily/winter` (stesso codice). La route lavora solo se a Roma sono le 7: d'estate passa la prima, d'inverno la seconda. Su Hobby l'invocazione può arrivare in qualunque momento dell'ora, quindi il controllo è sull'ora e non sul minuto.
- **Una volta al giorno**: all'avvio la route crea `runs/daily-<data>.json` nel bucket `backups` (creazione che fallisce se esiste). Una seconda invocazione nello stesso giorno (Vercel può consegnare un evento due volte) si ferma lì e non rimanda i digest. Nello stesso file viene poi salvato il report della corsa.
- `?force=1` esegue comunque (per provare a mano); `?backup=1` fa anche l'export fuori dal lunedì.
- **`due_soon`**: issue non archiviate, non in categoria `done`, con `due_date` oggi o domani (date di Roma), con almeno un assegnatario. La scadenza è una data senza ora: "entro 24 ore" diventa "il giorno prima e il giorno stesso". La de-duplica di ADR-008 evita la seconda notifica se la prima non è stata letta.
- **Tiene sveglio Supabase**: il job interroga il database ogni giorno, quindi il progetto free non va più in pausa per inattività.

### 5. Export settimanale e manuale

- **Settimanale**: un file `backups/<slug-workspace>/<data>.json` per workspace, scritto con la service role nel bucket privato `backups` (creato dalla migrazione `0008`, senza alcuna policy: i client non lo leggono né lo scrivono). Si conservano gli ultimi 8 (`backupsToPrune`). Contiene tutto il workspace, compresi follower, allow-list e preferenze; degli allegati solo i metadati, i file restano in Storage.
- **Manuale** (Impostazioni → Dati, visibile a tutti): "Esporta tutto (JSON)" e "Esporta issue (CSV)" per progetto. Sono due Route Handler che usano la **sessione dell'utente**: la RLS decide cosa finisce nel file, quindi un progetto privato compare solo ai suoi membri. Il CSV è pensato per Excel in italiano: separatore `;`, BOM UTF-8, date `gg/mm/aaaa`, celle che iniziano con `= + - @` neutralizzate.
- Stesso codice per i due export (`buildWorkspaceExport`), con client diverso.

### 6. Service role key

L'unico modulo che la legge è `src/lib/supabase/admin.ts` (`server-only`), importato solo dalle route sotto `src/app/api/cron/`. I moduli che fanno il lavoro (`process-queue.ts`, `daily.ts`, gli export) ricevono il client come parametro e non lo creano. `tests/admin-client.test.ts` segue gli import e fallisce se il client admin diventa raggiungibile da una pagina, da un componente, da un modulo `"use client"` o da una server action.

I job passano da PostgREST con la service role: **`DATABASE_URL` non serve su Vercel**. Se in futuro una funzione serverless dovesse aprire una connessione Postgres diretta, deve usare il **Transaction pooler** (porta 6543) con `prepare: false` in postgres.js; è annotato in `.env.example`.

### 7. Sicurezza delle route

`Authorization: Bearer <CRON_SECRET>`, confronto a tempo costante; senza segreto, o con un segreto più corto di 16 caratteri, le route rispondono sempre 401. Vercel Cron invia quell'intestazione da solo quando la variabile è impostata sul progetto. Le route sono escluse dal redirect al login del middleware (non hanno sessione utente) e si proteggono da sé.

## Test

- `src/features/email/queue.test.ts`: finestra dei 2 minuti, lette escluse, preferenze per tipo, limite del batch, regola del lock.
- `tests/db/email-queue.test.ts` (PGlite): il lock nel database, il rilascio dopo un invio fallito, funzione chiusa ai client, bucket `backups` invisibile ai client.
- `src/features/email/render.test.ts`: testo di ogni template (snapshot), HTML con i link giusti, escape di ciò che scrivono le persone, oggetto su una riga, digest.
- `src/features/email/mailer.test.ts`: in `NODE_ENV=test` nessuna richiesta HTTP; con Resend simulato, una sola richiesta batch con mittente, destinatari e i due corpi.
- `src/features/cron/schedule.test.ts`: ora di Roma estate/inverno e nei giorni di cambio dell'ora, lunedì, potatura dei backup, bearer.
- `src/features/export/csv.test.ts`, `tests/admin-client.test.ts`.

## Revisione 2026-12-02 — email rinviate alla Fase 2 (`EMAIL_ENABLED`)

Decisione di Claudio: in Fase 1 le notifiche restano solo in-app. Il codice di questa ADR resta nel repo, spento da una variabile.

- **`EMAIL_ENABLED`**, default spento. La accendono solo i valori `true` e `1` (`src/features/email/enabled.ts`): una variabile mancante, vuota o scritta male lascia le email spente.
- Con la variabile spenta:
  - `sendingDisabled()` risponde `email_disabled` **prima** di ogni altro controllo: nessuna richiesta raggiunge Resend, anche con `RESEND_API_KEY` impostata e in produzione;
  - `processEmailQueue` non legge nemmeno la coda: niente lock, `emailed_at` resta `null`;
  - `GET /api/cron/email` risponde `200` con `{"status":"disabled","reason":"email_disabled",…}` senza toccare il database (e senza bisogno della service role);
  - il job giornaliero **genera comunque le notifiche `due_soon` in-app**, fa il backup del lunedì e interroga il database ogni giorno (quindi Supabase non va in pausa); non invia digest né email di scadenza;
  - in Impostazioni → Profilo gli interruttori email e il digest sono nascosti, con la riga "Le notifiche email arriveranno in futuro". Le righe di `notification_prefs` restano come sono.
- **L'escalation del punto 3 è sospesa**: senza email non serve nessun job ogni 2 minuti. Si riapre il giorno in cui si attivano le email (strada A `pg_cron` o B Vercel Pro).
- Per riattivare: `EMAIL_ENABLED=true` su Vercel più i passi "solo con le email" di `docs/SETUP_M3.md`. Le notifiche nate mentre le email erano spente e più vecchie di 48 ore non generano email arretrate; quelle più recenti e non lette sì, al primo passaggio della coda.
- Test: `src/features/email/mailer.test.ts` (nessuna richiesta a Resend con la variabile spenta, in produzione e con la chiave impostata), `src/features/email/process-queue.test.ts` (coda non letta; job giornaliero che crea le `due_soon` e il backup senza digest né email).
