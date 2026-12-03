# STATUS.md — TASKME NTR

Aggiornato: 2026-12-03 (M4 completa in tre PR: `feat/m4-import`, `feat/m4-polish`, `feat/m4-cutover`)

## Checklist finale di accettazione (Claudio + Edoardo, dopo il merge e il cutover)
Unisce le verifiche di M3 mai eseguite e quelle di M4. Prerequisiti: le tre PR di M4 mergiate con CI verde, deploy Vercel terminato, Parte A di `docs/SETUP_M3.md` fatta (`CRON_SECRET`, `SUPABASE_SERVICE_ROLE_KEY`), `docs/CUTOVER.md` eseguito fino al passo 7. Le verifiche 1–5 si fanno su una issue di prova creata in NBI (titolo "Prova accettazione"), da eliminare definitivamente alla fine.

**Collaborazione (M3)**
- [ ] **1. Menzione.** Claudio apre l'issue di prova e scrive un commento con `@Edo…`, sceglie Edoardo dall'elenco (frecce + Invio), invia con `Ctrl+Invio`. Nel commento il nome è un chip. Edoardo, con l'app aperta su un'altra pagina, vede il contatore della campanella passare a 1 **senza ricaricare**; apre la campanella, legge "Claudio Gabbiani ti ha menzionato in NBI-…", clicca: si apre l'issue e il contatore sparisce.
- [ ] **2. Commento.** Edoardo risponde con un commento senza menzioni. Claudio lo vede comparire **senza ricaricare** e riceve la notifica "ha commentato". Edoardo modifica il proprio commento (compare "modificato") e poi lo elimina.
- [ ] **3. Assegnazione e "Non seguire più".** Claudio assegna l'issue a Edoardo e cambia lo stato da To Do a In Progress: Edoardo riceve due notifiche distinte ("ti ha assegnato", "ha cambiato lo stato"). Poi Claudio, dal menu `…` dell'issue, sceglie "Non seguire più": al commento successivo di Edoardo non riceve nulla. La tab Attività mostra "ha cambiato Stato da To Do a In Progress", "ha commentato".
- [ ] **4. Allegato PDF.** Claudio trascina un PDF sul pannello dell'issue: compare in "Allegati" con nome, dimensione, autore. Clic sul nome: **anteprima nel riquadro**; "Scarica" lo salva con il nome originale. Edoardo vede lo stesso allegato. Nella tab Attività: "ha allegato …". Dal telefono: "Scatta foto" apre la fotocamera.
- [ ] **5. Scadenza (`due_soon`) la mattina dopo.** Edoardo ha l'issue di prova assegnata, non completata, con scadenza domani. **Il mattino dopo**, dopo le 07:30, trova in campanella "… scade entro 24 ore". Il lunedì successivo in Supabase → Storage → `backups` compare `ntr-biosensors/<data>.json`.
- [ ] **6. Email spente.** In Impostazioni → Profilo → Notifiche non ci sono interruttori, solo la riga "Le notifiche email arriveranno in futuro". Dopo le prove sopra non è arrivata nessuna email a nessuno.

**Migrazione (M4)**
- [ ] **7. Campione dell'import.** `pnpm import:jira --project NBI --check` stampa "Campione: 10 su 10 ✓"; le 10 issue della tabella di `docs/CUTOVER.md` §3, aperte in produzione, mostrano gli stessi valori.
- [ ] **8. Timeline di NBI.** `/p/NBI?v=timeline`: 12 epic, barre con le date vere colorate per rischio, linea "oggi", "Non pianificate" in fondo; trascinare una barra cambia le date nel pannello (poi rimetterla a posto). Scorre senza scatti.
- [ ] **9. Kanban di NBI.** Quattro colonne; Review vuota ma presente, fra In Progress e Done.
- [ ] **10. Guida rapida.** Menu dell'account → "Guida rapida": la pagina `/help` si legge bene anche dal telefono; le scorciatoie della tabella funzionano (provarne tre: `C`, `Ctrl+K`, `Alt+→` su una card del Kanban).
- [ ] **11. Banner del primo accesso.** Al primo ingresso dopo il deploy compare "Benvenuto in TASKME. Leggi la guida rapida"; chiuso con la X non ricompare ricaricando.
- [ ] **12. Vista salvata.** Salvare una vista, poi "Elimina vista": la conferma è una finestra dell'app (non del browser); Annulla la lascia, Elimina la toglie dalla barra laterale.
- [ ] **13. DEMO e TST archiviati.** Non compaiono nella barra laterale né in "I miei task"; in Impostazioni → Progetti risultano "Archiviato".
- [ ] **14. "I miei task" di ciascuno** mostra le proprie issue di NBI (anche per Marco e Nicola al loro primo accesso).

Esito: quando tutte le voci sono spuntate la DoD di M3 e di M4 è superata e la Fase 1 è chiusa. Una voce che fallisce va scritta qui sotto con quello che si è visto.

## Stato
- **Fase 1: M0–M3 chiuse e in produzione; M4 completa nel codice**, in tre PR da mergiare nell'ordine `feat/m4-import` → `feat/m4-polish` → `feat/m4-cutover` (ognuna parte dalla precedente).
- **Il cutover non è ancora stato eseguito**: lo esegue Claudio con `docs/CUTOVER.md`. L'import con `--apply` sul DB reale non è stato lanciato.
- Notifiche via email rinviate alla Fase 2 (decisione 2026-12-02): codice presente, spento da `EMAIL_ENABLED`.

## Prossimo passo
- **Nessuno pianificato; raccolta feedback per 4 settimane.** Le idee raccolte sono in CLAUDE.md §5.6, "Fase 2 — candidati".
- Prima, a mano (Claudio): aprire e mergiare le tre PR guardando la CI, poi `docs/CUTOVER.md`, poi la checklist qui sopra con Edoardo.

## Da fare a mano prima del cutover (Claudio)
1. Aprire le tre PR dai link (non c'è `gh` su questa macchina) e mergiarle in ordine, con i job `verify` ed `e2e` verdi:
   - https://github.com/clogabbiani/taskmanager_ntr/pull/new/feat/m4-import
   - https://github.com/clogabbiani/taskmanager_ntr/pull/new/feat/m4-polish (base: `feat/m4-import`, oppure `main` dopo il merge della prima)
   - https://github.com/clogabbiani/taskmanager_ntr/pull/new/feat/m4-cutover
2. **Note UI** di Claudio ed Edoardo: non ricevute (vedi M4 PR 2). Se ce ne sono, vanno fatte prima del cutover o annotate per la Fase 2.
3. Eliminare definitivamente la issue di prova `NBI-1` archiviata (passo 0 del runbook): senza, l'import si rifiuta.
4. Confermare le email di Marco Brunengo e Nicola Ferrante in `migration/user_mapping.json` e che "Marco" = "Merk" (CLAUDE.md §10, Q2).
5. Liberare spazio sul disco C: (circa 0,25 GB liberi).

## M4 — PR 3 (cutover, branch `feat/m4-cutover`)
- **`docs/CUTOVER.md`**: runbook in 10 passi (0–9) con comandi e clic esatti, tabella dei valori attesi per le 10 issue del campione, misura dei tempi di caricamento, cosa fare se qualcosa va storto (rifiuto, errore a metà, campione con ✗, rifare da zero).
- **Verificato per il runbook**: le istruzioni SQL dei passi "eliminare DEMO e TST" e "rifare l'import da zero" sono lette dal file ed eseguite su PGlite con le migrazioni vere (`tests/db/cutover.test.ts`): cancellano progetto, issue, commenti, attività e allegati, non toccano NBI, non cancellano un progetto non archiviato. **Jira controllato il 2026-12-03** (sola lettura): NBI ha 77 issue, nessuna creata o modificata dopo il 29 ottobre, data dell'export: l'export è aggiornato.
- **Non verificato**: i passi su Jira (non so se il piano gratuito permette di cambiare i ruoli del progetto: il runbook dà l'alternativa); i passi su Vercel e Supabase; l'app non ha un pulsante per eliminare un progetto, per questo il passo 9 usa l'SQL Editor.
- **Chiusura Fase 1** nei documenti: CLAUDE.md §9 con lo stato delle milestone, §5.6 con "Fase 2 — candidati" (da "Idee" di questo file, che resta come storico).
- Guida rapida: corretta la riga sulla priorità ("da Minima a Massima", come nell'app).
- Verifiche: `pnpm lint`, `pnpm typecheck`, test (460 Vitest con `--maxWorkers=3`), `next build` senza avvisi. E2E non eseguiti in locale (vedi PR 2).

## M4 — PR 1 (import definitivo)
- **`pnpm import:jira --project NBI`** (`scripts/import-jira.ts`, logica in `scripts/lib/jira-import.ts`, ADR-011): riusa `jira-parser.ts` e `applyImport` di M2. Dry-run di default (transazione di sola lettura) con report a terminale e in `migration/reports/import-<data>.md` (cartella ignorata da git): issue per tipo e stato, campi letti, ogni nome Jira e cosa diventa (utente o collaboratore esterno), utenti attivi / in attesa, etichette presenti o da creare, date delle epic, descrizioni residue, avvisi. `--apply` scrive in una transazione sola, `--check` rilegge solo il campione, `--force` procede anche su un progetto non vuoto.
- **Progetto non vuoto → rifiuto** (codice 2, nulla scritto). Il dry-run elenca le issue presenti e quali verrebbero sovrascritte.
- **Utenti in attesa**: chi ha un'email nel mapping ma non è mai entrato riceve una riga provvisoria come nel seed (`claim_signin` la riallinea al primo accesso): le assegnazioni non si perdono.
- **Epic**: inizio = minimo e scadenza = massimo dei figli, solo se tutti i figli hanno entrambe le date. Con l'export attuale 9 epic con date; **NBI-3, NBI-4, NBI-11 restano senza** (figli senza inizio: NBI-78, NBI-79, NBI-31, NBI-80).
- **Nessuna notifica**: l'import non chiama `notify_issue_event`; test sul contenuto di `notifications` e sul codice del percorso di import.
- **Campione** `migration/sample_check.json`: 10 issue con i valori attesi scritti a mano dall'export; dopo `--apply` tabella atteso/trovato con ✓/✗, codice di uscita 1 con un solo ✗.
- PN tolto da CLAUDE.md §7 e variabili `JIRA_*` tolte da `.env.example`; tre righe nel registro decisioni §11.
- Report del dry-run (dai file): 12 epic (9 To Do, 3 In Progress) + 65 task (32 To Do, 8 In Progress, 25 Done); 61 con inizio, 64 con scadenza, 61 con giorni pianificati, 28 con avanzamento > 0, rischio 28 basso / 12 medio / 8 alto; etichette In linea (8) e Obiettivo (1); 10 collaboratori esterni; nessuna descrizione residua, nessun avviso. "Merk" (9 issue) e "Marco" → Marco Brunengo tramite il mapping.

### Dry-run sul DB reale (2026-12-03, sola lettura)
- **NBI non è vuoto: contiene 1 issue**, `NBI-1` "Compressione dati pre trasmissione", creata il 2026-11-01, **archiviata** (resto della prova manuale di M1). Contatore a 1. `--apply` si rifiuterebbe. **Da fare prima del cutover (Claudio)**: eliminarla definitivamente dalla UI (Tabella di NBI → filtro "Mostra archiviate" → menu `…` → Elimina definitivamente, digitando `NBI-1`). Non usare `--force`: l'epic Jira NBI-1 erediterebbe attività e commenti della issue di prova. Il passo entra in `docs/CUTOVER.md` (PR 3).
- Utenti: Claudio ed Edoardo attivi; **Marco Brunengo in attesa** (riga del seed, mai entrato); **Nicola Ferrante mai entrato e senza riga** (la crea l'import).
- Etichette `In linea` e `Obiettivo` già presenti. Nessuno stato mancante.

### Verifiche fatte e non fatte (M4 PR 1)
- Fatte: `pnpm lint`, `pnpm typecheck`, `pnpm test` (444 Vitest; 15 nuovi in `tests/db/import-jira.test.ts` su PGlite con le migrazioni vere e l'export reale: dry-run senza scritture, 77 issue create, utenti in attesa, attività `created`, zero notifiche, campione 10 su 10 ✓, valore diverso e issue mancante segnalati, rifiuto su progetto non vuoto senza scritture, `--force` = 0 create e 77 aggiornate, progetto assente o archiviato), `next build` senza avvisi. **Dry-run eseguito sul DB reale** in sola lettura (esito sopra).
- **Non fatte**: `--apply` sul DB reale (lo lancia Claudio seguendo `docs/CUTOVER.md`); il job `e2e` su GitHub Actions (parte all'apertura della PR; questa PR non tocca il codice dell'app). La transazione vera con postgres.js in scrittura è provata solo dal gemello `db:seed:demo` di M2, che usa lo stesso `applyImport`.

## M4 — PR 2 (rifinitura e operatività, branch `feat/m4-polish`)
- **Note UI di Claudio ed Edoardo**: la sezione "Note UI" del prompt M4 era vuota. **Nessuna nota ricevuta**: chieste a Claudio; quando arrivano, una voce per nota qui sotto con esito (fatto / rinviato con motivo).
- **Vista salvata**: l'eliminazione chiede conferma in un dialog shadcn (`AlertDialog`), non più con `window.confirm`; per una vista condivisa il testo avvisa che sparisce per tutto il team. Lo spec `saved-view.spec.ts` ora annulla e poi conferma.
- **Upload orfani** (`src/features/cron/orphan-uploads.ts`): il lunedì il job giornaliero elenca i file del bucket `attachments`, toglie quelli senza riga in `attachments` più vecchi di 24 ore (al massimo 500 per corsa) e lo scrive nel report della corsa (`cleanup`). Prima i file, poi le righe: una conferma che arriva nel mezzo è vista. `?cleanup=1` lo forza in un altro giorno. Nessuna migrazione: usa le API di Storage con la service role, come il backup.
- **I due cron si escludono**: nuovo test su ogni giorno del 2026 e del 2027 (ai minuti 0, 30, 59 dell'ora): fra il trigger delle 05:30 UTC e quello delle 06:30 UTC ne lavora sempre esattamente uno. **Un doppio run è innocuo**: il secondo trova il segnaposto `runs/daily-<data>.json` (upload senza sovrascrittura) e risponde `already run` (test su `claimDailyRun`); inoltre il DB non duplica una `due_soon` non letta (ADR-008).
- **Vercel Schedules** (valutazione, nessuna migrazione fatta): è disponibile anche su Hobby, in beta ("limits may change before general availability"), con fuso orario per schedule (un solo job alle 07:30 `Europe/Rome` al posto dei due trigger UTC) e frequenza minima di 15 minuti su Hobby (1 minuto su Pro); i Cron Jobs attuali sono dichiarati "legacy" e saranno migrati. **Consiglio: Fase 2.** I due cron funzionano e sono coperti da test; migrare ora vorrebbe dire dipendere da una beta alla vigilia del cutover, e i 15 minuti non bastano comunque per la coda email ogni 2 minuti. Fonti: vercel.com/docs/schedules, /docs/schedules/limits, /docs/schedules/migrate-from-cron-jobs (lette il 2026-12-03).
- **Guida rapida** `/help` (una pagina, solo testo, contenuti in `it.help`): creare un'issue, epic/task/sottoattività, i campi, le quattro viste e quando usarle, I miei task, commenti e menzioni, allegati, campanella e "Segui", viste salvate, tabella delle scorciatoie (20 righe), chi può fare cosa, "le chiavi NBI-n sono le stesse di Jira". Link "Guida rapida" nel menu utente.
- **Banner di benvenuto**: "Benvenuto in TASKME. Leggi la guida rapida", sopra il contenuto di ogni pagina finché non lo si chiude o non si apre il link. Ricordato per utente nel browser (`localStorage`): nessuna colonna aggiunta. Conseguenza: su un secondo dispositivo ricompare una volta; lo vedranno anche Claudio ed Edoardo al primo accesso dopo il deploy.
- **Colonna "Review" vuota nel Kanban**: verificato nel codice e con un test (`grouping.test.ts`): le colonne vengono dagli stati del progetto in ordine di `position`, non dalle issue, quindi una colonna senza issue resta al suo posto. Nessuna modifica.
- **Prestazioni sul DB reale: non misurate.** Due motivi: l'import su NBI non è ancora applicato (lo lancia Claudio), e il Chrome di questa macchina non ha una sessione TASKME (il login Google non lo eseguo io). La misura è un passo di `docs/CUTOVER.md` (PR 3): quattro indirizzi e una riga da incollare nella console; i numeri vanno nella tabella qui sotto, accanto a quelli di M2.

| Vista (NBI, 77 issue, produzione) | M2, senza rete (mediana) | DB reale, rete inclusa (LCP) |
|---|---|---|
| Tabella | 125 ms | da misurare |
| Kanban | 103 ms | da misurare |
| Timeline | 62 ms | da misurare |
| Calendario | 41 ms | da misurare |

### Verifiche fatte e non fatte (M4 PR 2)
- Fatte: `pnpm lint`, `pnpm typecheck`, `pnpm test` (456 Vitest; nuovi: pulizia degli orfani pura e con uno Storage simulato, esclusione dei due cron su due anni, segnaposto del doppio run, colonna vuota del Kanban, rendering della guida con tutte le sezioni e coerenza della tabella dei ruoli con `permissions.ts`), `next build` senza avvisi. Nota: su questa macchina `pnpm test` a piena parallelità ha fatto cadere tre worker PGlite (memoria, non asserzioni); con `pnpm vitest run --maxWorkers=3` 456 su 456.
- **Non fatte**: gli **E2E in locale** (nuovo `help.spec.ts`, `saved-view.spec.ts` esteso). Il disco C: ha circa 0,6 GB liberi e lo stack Supabase locale in Docker rischiava di riempirlo: Docker avviato, controllato e rispento senza creare lo stack. Li esegue il job `e2e` della PR: **guardare che sia verde prima del merge**. Non visti in un browser vero: la pagina `/help`, il banner, il dialog di eliminazione della vista. La pulizia degli orfani non è stata provata contro uno Storage vero (solo simulato): al primo lunedì controllare `cleanup` in `backups/runs/daily-<data>.json`, oppure forzarla con `?force=1&cleanup=1`.

## Email rinviate alla Fase 2 (2026-12-02, branch `fix/email-flag`)
- Nuova variabile **`EMAIL_ENABLED`**, spenta se assente; la accendono solo `true` e `1`.
- Con la variabile spenta: nessuna email e **nessuna chiamata a Resend**, anche con `RESEND_API_KEY` impostata e in produzione (test in `mailer.test.ts`); la coda non viene letta e `emailed_at` non viene toccato; `GET /api/cron/email` risponde `200` `{"status":"disabled","reason":"email_disabled"}` senza usare il database.
- Il job giornaliero continua a generare le notifiche `due_soon` in-app, a fare il backup del lunedì e a interrogare il database ogni giorno (Supabase non va in pausa); non invia riepiloghi né email di scadenza (test in `process-queue.test.ts`).
- Impostazioni → Profilo: interruttori email e riepilogo nascosti, con la riga "Le notifiche email arriveranno in futuro". Le righe di `notification_prefs` restano intatte.
- Documenti: CLAUDE.md §5.4 e §5.6 (email → Fase 2), DoD di M3 in §9 senza "e riceve l'email", una riga nel registro decisioni §11; `docs/SETUP_M3.md` diviso in "da fare ora" (due variabili: `CRON_SECRET`, `SUPABASE_SERVICE_ROLE_KEY`) e "solo quando si attivano le email" (Resend, `EMAIL_FROM`, `RESEND_API_KEY`, `pg_cron`, ora §6); ADR-009 con la revisione; `.env.example`.
- Verifiche: `pnpm lint`, `pnpm typecheck`, `pnpm test`, `next build`. **Non rieseguiti in locale gli E2E** per questo branch (lo spec delle preferenze ora controlla la riga "arriveranno in futuro" quando le email sono spente): li esegue il job `e2e` della PR.

## M3 — PR 3 (email, job pianificati, export)
> Le email descritte qui sotto esistono nel codice ma sono **spente** (`EMAIL_ENABLED`, vedi sopra): si attiveranno in Fase 2.
- **Email** (`src/features/email/`, ADR-009): un template per tipo (menzione, assegnazione, commento, cambio di stato, scadenza) più il riepilogo; oggetto `[TASKME] DEMO-12: titolo`, chi ha fatto cosa, estratto del commento, pulsante verso l'issue, link alle preferenze nel piede. HTML da componenti React con `@react-email/render`, più la versione in solo testo. Testi in `it.email`. Mittente da `EMAIL_FROM` (default `onboarding@resend.dev`).
- **Coda con ritardo**: la coda è `notifications` (`emailed_at`). `GET /api/cron/email` invia le email delle notifiche non lette, non inviate, create da più di 2 minuti (le scadenze subito) e da meno di 48 ore, secondo le preferenze; una richiesta batch a Resend, massimo 50 per passaggio. Lock nel DB (`claim_notification_emails`): due passaggi sovrapposti non inviano due volte. Letta entro 2 minuti = nessuna email.
- **Job giornaliero** `GET /api/cron/daily` (07:30 Europe/Rome, due trigger UTC per l'ora legale, una sola corsa al giorno): notifiche `due_soon` (scadenza oggi o domani), riepiloghi, **backup settimanale** il lunedì nel bucket privato `backups` (ultime 8 copie), un passaggio della coda. Tiene sveglio il progetto Supabase.
- **Service role**: solo `src/lib/supabase/admin.ts`, importato solo dalle route `/api/cron/*`; un test segue gli import e fallisce se diventa raggiungibile da pagine, componenti, moduli client o server action. Route protette da `Authorization: Bearer <CRON_SECRET>`.
- **Export manuale**: Impostazioni → Dati (per tutti): "Esporta tutto (JSON)" e "Esporta issue (CSV)" per progetto, generati con i permessi dell'utente (RLS). CSV per Excel in italiano.
- **Guida operativa** `docs/SETUP_M3.md`: Resend, dominio e record DNS, variabili Vercel, cron, prove con `curl`, lettura dei log.
- Nessuna richiesta a Resend in `NODE_ENV=test` (con test). `DATABASE_URL` non serve su Vercel.

### Verifiche fatte e non fatte (PR 3)
- `pnpm lint`, `pnpm typecheck`, `pnpm test` (Vitest: selezione della coda, lock su PGlite, testo dei template, mailer senza HTTP in test e con Resend simulato, orari di Roma, CSV, confinamento della service role), `next build` senza avvisi.
- **`pnpm db:migrate` eseguito sul DB reale** (`0008`).
- Stack Supabase locale: 22 E2E su 22 (nuovo `export.spec.ts`: download CSV e JSON, 401 delle route senza segreto). Build di produzione con un finto server Resend in locale: due chiamate simultanee alla coda → una sola invia (una richiesta batch, 2 email); notifica letta e notifica troppo recente escluse; terza chiamata a zero. Job giornaliero forzato: 1 issue in scadenza → notifiche, riepilogo inviato, backup di 151 kB scritto nel bucket, report della corsa salvato. Ricetta `pg_cron` + `pg_net` della guida provata sul DB locale (risposta 200).
- **Non verificate** (servono account e segreti che non ho): invio reale con Resend e consegna in casella; verifica del dominio; i Cron Jobs su Vercel (compresa l'accettazione di `vercel.json` al deploy); `pg_cron` sul progetto Supabase reale; il job `e2e` su GitHub Actions.

## M3 — PR 2 (follower e notifiche in-app)
- **Chi segue un'issue** (`issue_followers`, ADR-008): righe aggiunte da trigger per creatore, assegnatari e chi commenta; chi viene menzionato inizia a seguire con la notifica. "Segui / Non seguire più" nel menu `…` dell'issue; chi smette resta in tabella con `muted = true` e non viene riaggiunto. Le issue esistenti sono state riempite dalla migrazione (132 righe sul DB reale).
- **Generazione** (`notify_issue_event`, funzione DB chiamata dalle server action): l'app dice cosa è successo, il DB decide i destinatari. `mention` ai menzionati, `assigned` ai nuovi assegnatari, `comment` e `status_changed` ai follower non silenziati, `due_soon` agli assegnatari (solo dal job della PR 3). Mai all'attore, solo a chi può leggere l'issue, niente doppioni finché la precedente non è letta; chi è menzionato in un commento riceve la menzione e non anche "ha commentato". Import e seed non la chiamano: non notificano nessuno.
- **Sicurezza**: rimossa la policy `notifications_insert` di M0 (un membro poteva scrivere una notifica a un collega); ora le notifiche nascono solo dalla funzione.
- **Campanella** in topbar: contatore delle non lette aggiornato via Realtime, popover con le ultime 12 (icona per tipo, "Edoardo ti ha menzionato in DEMO-12", titolo dell'issue, data relativa), clic che apre l'issue e segna come letta, "Segna tutte come lette", "Vedi tutte".
- **Pagina `/notifications`**: elenco completo a pagine di 30, filtro Tutte / Non lette / Lette.
- **Preferenze** in Impostazioni → Profilo → Notifiche: tre interruttori (menzioni; assegnazioni e scadenze; attività sulle issue che seguo) e riepilogo giornaliero. Valgono per le email della PR 3; in campanella le notifiche arrivano sempre. Corrispondenza tipi → interruttori in ADR-008 §6.
- E2E: secondo utente di test ("E2E Collega", `E2E_USER2_EMAIL`), login di test con `?as=2`.

### Verifiche fatte e non fatte (PR 2)
- `pnpm lint`, `pnpm typecheck`, `pnpm test` (345 Vitest; 20 nuovi test DB su destinatari per tipo, esclusione dell'attore, silenziati, progetto privato, de-duplica, RLS), `next build` senza avvisi, `drizzle-kit generate` senza differenze.
- **`pnpm db:migrate` eseguito sul DB reale** (`0006`, `0007`): tabella e policy presenti, `notifications` nella publication, controllati con una query.
- Stack Supabase locale: 20 E2E su 20, di cui 3 nuovi (`notifications.spec.ts`): A menziona B, B vede il contatore passare a 1 senza ricaricare, la notifica apre l'issue e il contatore sparisce; segui / non seguire; preferenze salvate. A mano: assegnazione + cambio di stato + commento → tre notifiche distinte al collega; popover e pagina a 390 px senza scroll orizzontale.
- **Non verificate**: Realtime della campanella in produzione fra due persone vere; il job `e2e` su GitHub Actions.

## M3 — PR 1 (commenti e allegati)
- **Commenti** (`src/features/comments/`): lista cronologica sotto la descrizione (più vecchi in alto, si apre sull'ultimo), avatar, nome, data relativa con tooltip assoluta, "modificato". Editor Tiptap come la descrizione più le menzioni; `Ctrl/Cmd+Invio` invia. Modifica ed eliminazione (soft, `archived_at`) dei propri commenti; admin e owner di tutti.
- **Menzioni**: `@` apre l'elenco di chi può leggere il progetto (tutti i membri, o solo i membri del progetto se è privato), ricerca per nome o email, frecce/Invio/Esc. In Markdown `@[Nome Cognome](user:<uuid>)`, mostrate come chip. Attive anche nella descrizione dell'issue.
- **Allegati** (`src/features/attachments/`, ADR-010): bucket privato `attachments` creato dalla migrazione, policy su `storage.objects` che seguono l'issue scritta nel percorso `workspace/<ws>/issue/<issue>/<uuid>-<nome>`. Upload in tre passi (signed upload URL dal server → file inviato dal browser a Storage → conferma che scrive la riga); limite 25 MB su bucket, tabella e action; nessuna service role key. Drop sull'intero pannello e sull'editor dei commenti (i file dell'editor restano legati al commento); immagine incollata → upload e link nel testo. Lista con icona o miniatura, nome, dimensione, autore, data; anteprima di immagini (lightbox) e PDF (iframe, signed URL a 1 ora); download; eliminazione di autore o admin che rimuove anche l'oggetto.
- **Mobile**: pulsanti "Allega file" e "Scatta foto" (`<input capture>`, solo sotto 768 px), lista commenti e anteprima a tutta larghezza.
- **Attività**: "ha commentato", "ha allegato report.pdf", "ha eliminato un commento", "ha eliminato l'allegato …".
- **Realtime**: `comments` e `attachments` nella publication; un canale per issue aperta (`use-issue-realtime.ts`) filtrato lato server su `issue_id`. Scelta diversa dalla lettera del prompt ("canale per progetto"): quelle tabelle non hanno una colonna di progetto, il canale di progetto riceverebbe i commenti di tutto il workspace. Motivata in ADR-010.
- **Hard delete di un'issue**: ora rimuove da Storage i file suoi e delle sottoattività.
- Indirizzo stabile degli allegati: `/api/attachments/<id>` (redirect a una signed URL dopo il controllo RLS).
- Migrazione `0005_m3_comments_attachments.sql`: idempotente; la parte Storage è saltata dove lo schema `storage` non esiste.

### Verifiche fatte e non fatte (PR 1)
- `pnpm lint`, `pnpm typecheck`, `pnpm test` (316 Vitest: menzioni, nomi file, limite, percorsi, attività; RLS di commenti e allegati e policy Storage su PGlite), `next build` senza avvisi, `drizzle-kit generate` senza differenze.
- **`pnpm db:migrate` eseguito sul DB reale**: bucket `attachments` (privato, 25 MB), tre policy su `storage.objects`, `comments` e `attachments` nella publication Realtime, controllati con una query.
- Stack Supabase locale con Storage (Docker): 16 E2E su 16, di cui 4 nuovi (`comments.spec.ts`, `attachments.spec.ts`). A mano, nello stesso stack: commento arrivato a una seconda sessione in circa 0,3 s, immagine incollata con link stabile, layout a 390 px senza scroll orizzontale.
- **Non verificate**: anteprima PDF in un browser vero (Chromium headless non ha il visualizzatore PDF: la risposta di Storage è `application/pdf` senza `X-Frame-Options`, quindi dovrebbe aprirsi); upload dalla fotocamera di un telefono; file vicino a 25 MB; il job `e2e` su GitHub Actions con Storage attivo (parte più lento: scarica un'immagine in più).

## Fix CI E2E (2026-12-01, branch `fix/ci-e2e`)
- Il primo run del job `e2e` era fallito per timeout. Causa: **bug dell'app**, non della CI. In Tabella i default `data = []` delle query cambiavano identità a ogni render durante il caricamento e TanStack Table entrava in un ciclo di render; premendo `C` in quel momento la scheda si bloccava. Corretto con `EMPTY` (`src/lib/empty.ts`) in tutte le query e `autoResetAll: false`. Dettagli nella revisione di ADR-007.
- Job `e2e`: limite 15 minuti, ogni attesa con limite e messaggio, build compilato in modalità test al posto di `next dev`, CLI Supabase fissata a 3.4.0. Resta lo stack Supabase locale; l'alternativa "progetto reale + secret" è valutata e scartata in ADR-007.
- Guardia a runtime della route di login di test: ora richiede `NODE_ENV=test` reale (prima "non production").
- Quattro spec corretti (corse con l'idratazione, selettore ambiguo, campo sull'issue sbagliata, drag nel calendario).
- Verificato in locale con Docker e stack Supabase locale: 12 E2E su 12 in 1,8 minuti; 265 Vitest; lint, typecheck, build di produzione; `/api/e2e/login` → 404 nel build di produzione con il flag. **Da verificare**: il run su GitHub Actions.

## DoD M2
Superata: verificata a mano in produzione sul progetto DEMO (Kanban in due browser, drag sul Gantt, calendario, I miei task).

## M2 — PR 3 (I miei task, Realtime, CI, rifiniture)
- **I miei task** `/me` (`src/features/my-tasks/`; `/my-tasks` reindirizza): issue assegnate a me, non archiviate, non in categoria `done`, di tutti i progetti leggibili; sezioni Scadute / Oggi / Questa settimana (fino a domenica) / Più avanti / Senza data con contatore; riga compatta con chiave, titolo, progetto, stato e avanzamento modificabili, scadenza. Interruttore "Considera Review come completato" (spento di default, ricordato nel browser). Link in sidebar sopra i progetti con badge delle scadute. Logica pura in `buckets.ts` (6 test).
- **Realtime** (ADR-006, `src/features/realtime/`): migrazione `0004_realtime_publication.sql` (idempotente, provata su PGlite) aggiunge `issues`, `issue_assignees`, `issue_labels`, `statuses` a `supabase_realtime`. Un canale per progetto aperto invalida le query TanStack; al massimo un refetch ogni 500 ms; eventi ignorati mentre una mutazione locale è in corso (niente flicker); rilettura alla riconnessione. Scheduler puro con 7 test.
- **Playwright in CI** (ADR-007): job `e2e` con stack Supabase locale (`supabase start`), migrazioni, seed, `pnpm e2e:user`, poi `pnpm test:e2e`. Login di test in `src/app/api/e2e/login/route.e2e.ts`, compilato solo con `E2E_AUTH_BYPASS=1` e `NODE_ENV=test`; nessuna chiave privilegiata. Verificato in locale: route presente in `next dev` di test, **404 nel build di produzione anche con il flag impostato**; lo stesso controllo è uno step del job `verify`. `supabase/config.toml` entra nel repo (era non tracciato).
- **Rifiniture M1**: il link nella descrizione usa un popover shadcn (indirizzo + testo, validazione, rimozione); tutti i tab abilitati.
- **Prestazioni**: in Tabella e in "I miei task" i Select Radix di riga vengono montati solo al primo uso (`LazySelect`): un Select chiuso monta comunque tutte le opzioni, ed erano due per riga.
- Nuovi E2E: `e2e/auth.setup.ts`, `e2e/app/my-tasks.spec.ts`, `e2e/app/description-link.spec.ts` (oltre a timeline, board, calendar delle PR 1 e 2).
- Test a fine PR 3: 262 Vitest.

### Prestazioni misurate (PROMPT_M2 §15)
Build di produzione (`next build` + `next start`), Chromium headless di Playwright, viewport 1440×900, dati DEMO caricati in memoria (anteprima locale senza backend, non committata). Tempo dal clic sul tab al secondo frame dopo la comparsa della vista, mediana di 5 passaggi (min–max):

| Vista | 77 issue | 500 issue (`--size 500`) |
|---|---|---|
| Tabella | 125 ms (122–156) | 123 ms (121–169) |
| Kanban | 103 ms (80–157) | 153 ms (119–240) |
| Timeline | 62 ms (49–104) | 71 ms (55–104) |
| Calendario | 41 ms (36–74) | 59 ms (52–91) |

Tutte sotto 1 s (§6.1). Con 500 issue il Kanban monta 140 card (due colonne virtualizzate), la Timeline 26 barre. Prima di `LazySelect` la Tabella impiegava circa 0,9–1,2 s (misurata con la macchina sotto carico; nelle stesse condizioni dopo la modifica circa 0,35 s). **Limite della misura**: non comprende il tempo di rete di Supabase, che sul DB reale non è stato possibile misurare.

### Verifiche fatte e non fatte (PR 3)
- Fatte: `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm format:check`, `next build` senza avvisi, `drizzle-kit check` e generate senza differenze. In Chromium headless sull'anteprima locale: Tabella (cella pigra con mouse e tastiera), Kanban (drag reale fra colonne, comprimi colonna), Timeline (drag, frecce), ruolo viewer senza comandi di modifica, popover dei link (selezione, indirizzo non valido, Esc, nuovo link, rimozione, nessuna finestra del browser), layout a 390 px di Kanban, Timeline e Calendario.
- **Non fatte**: Realtime fra due browser (serve il DB reale), `pnpm db:migrate` e `pnpm db:seed:demo` sul DB reale, job CI `e2e` (mai eseguito: qui Docker è spento e manca la CLI Supabase), E2E con sessione, prova su telefono, prova in produzione. Le PR non sono aperte: `gh` non è installato, vanno aperte dai link di `git push`.



## M2 — PR 1 (prerequisiti e Timeline)
- **Parser Jira** `src/features/import/jira-parser.ts` (puro, 26 test): mapping di CLAUDE.md §7 campo per campo (descrizione a segmenti, rischio da label con precedenza sulla descrizione, `In linea`/`Obiettivo` come etichette, `start_date` solo se `created` è alle 00:00:00 locali, alias e normalizzazione dei collaboratori esterni, rank per ordine di `created`). M4 lo riusa così com'è.
- **`pnpm db:seed:demo`** (`scripts/seed-demo.ts`, `scripts/lib/import-apply.ts`): progetto `DEMO` con le 77 issue dell'export NBI; idempotente (upsert su progetto+numero), `--reset`, `--size N` (issue generate, deterministiche), `--dry-run`. Scrive solo `DEMO`. Provato su PGlite con le migrazioni vere (`tests/db/seed-demo.test.ts`: 77 issue, NBI-41 campo per campo, idempotenza, 500 issue, reset). Report del dry-run: 12 epic + 65 task, 61 con inizio, 64 con scadenza, 61 con giorni pianificati, 48 con rischio, nessuna descrizione residua.
- **ADR-005**: Timeline costruita in casa in SVG + React (le librerie valutate non coprono "Non pianificate" e linea "oggi" senza edizione commerciale, o non virtualizzano).
- **Vista Timeline** (`src/features/timeline/`): epic come gruppi espandibili (barra di riepilogo sui task, oppure barra propria se l'epic ha date), barra `start_date→due_date` con riempimento = avanzamento e colore = rischio, drag per spostare e resize dai bordi (pointer events, snap al giorno, anteprima con le date), salvataggio con `useUpdateIssue` (ottimistico, rollback + toast), zoom giorno/settimana/mese/trimestre (`+`/`-`), linea "oggi" e pulsante Oggi, weekend ombreggiati, **frecce `blocks`**, sezione "Non pianificate" con maniglia da trascinare sulla timeline (inizio = giorno di rilascio, fine = inizio + giorni pianificati o +5; Invio = da oggi). Virtualizzazione verticale e tacche solo nell'intervallo visibile.
  - Tastiera sulla barra: `←/→` sposta di un giorno, `Maiusc+←/→` cambia la scadenza, `Alt+←/→` l'inizio, `Invio` apre il dettaglio.
  - Mobile (< 768px): sola lettura, zoom fisso a settimana, scroll orizzontale, colonna titoli stretta.
- **Stato vista nell'URL** (`use-view-state.ts`): `v=` (tab attivo), `zoom`, `collapsed`; le viste salvate hanno il loro `kind` e memorizzano anche zoom e gruppi compressi (dentro `config.query`). Gli aggiornamenti usano `history.replaceState`, senza giro sul server. La sidebar elenca le viste salvate di ogni tipo.
- Badge "Bloccata" (lucchetto) nelle righe, dai link del progetto (`fetchProjectLinks`).
- E2E locale `e2e/app/timeline.spec.ts`: pianifica, trascina, ridimensiona, verifica le date nel pannello; zoom da tastiera.
- Test a fine PR 1: 206 Vitest.

### Verifiche fatte e non fatte (PR 1)
- Fatte: `pnpm lint`, `pnpm typecheck`, `pnpm test`, `next build`. Timeline provata a mano nel browser con i dati DEMO caricati da un'anteprima locale senza backend (non committata): drag, resize, pianificazione da "Non pianificate", rollback con toast su errore, zoom, compressione gruppi, frecce.
- **Non fatte** (progetto Supabase irraggiungibile, vedi Escalation): `pnpm db:seed:demo` sul DB reale, E2E con sessione vera, prova in produzione, prova su telefono.

## M2 — PR 2 (Kanban e Calendario)
- **Kanban** (`src/features/board/`): colonne = stati in ordine `position` (pallino colore, nome, conteggio, comprimibili); raggruppamento alternativo per assegnatario, epic, etichetta, priorità, rischio (`?by=`). Spostare una card fra colonne cambia il campo del raggruppamento; per assegnatari ed etichette aggiunge il valore della colonna di arrivo e toglie quello di partenza (logica pura in `grouping.ts`, 22 test). Riordino nella colonna con `rank` (`reorderIssue`), posizione di rilascio rispettata anche fra colonne. Swimlane per epic (`?lanes=1`, comprimibili; una card resta nella sua lane). Card: chiave, tipo, priorità, titolo, etichette come puntini con nome al passaggio, scadenza (rossa se scaduta e non completata), avatar, barra di avanzamento, badge "Bloccata". "+" in fondo a ogni colonna crea un'issue con il valore della colonna (e l'epic della lane). Colonne oltre le 100 card virtualizzate.
  - Clic o `Invio` aprono il pannello; il drag no. Tastiera: `Alt+←/→` sposta la card nella colonna accanto (il focus la segue, annuncio per screen reader), `Spazio` prende/rilascia per il drag da tastiera di dnd-kit. Annunci e istruzioni dnd-kit in italiano.
  - Aggiornamento ottimistico sincrono (`useMoveCard`): la card non torna indietro nemmeno per un frame; rollback + toast se il salvataggio fallisce.
  - Mobile: una colonna alla volta con swipe (scroll-snap) e tab delle colonne in alto; drag con pressione prolungata.
- **Calendario** (`src/features/calendar/`): mese e settimana (`?cal=week`), lunedì primo giorno, nomi in italiano, "oggi" evidenziato, issue sul giorno di `due_date` come chip (chiave, titolo, avatar, bordo colorato per rischio; le completate attenuate), "+N altre" con elenco, drag su un altro giorno per cambiare la scadenza, clic sul giorno vuoto (o sul "+") per creare un'issue con quella scadenza, navigazione precedente/successivo/Oggi e selettori mese/anno. Tastiera sul chip: `Invio` apre, `Alt+←/→` sposta di un giorno, `Alt+↑/↓` di una settimana. Il mese mostrato non fa parte della vista salvata (si apre sempre su oggi). Mobile: solo settimana, a lista.
- Entrambe usano la barra filtri condivisa e le viste salvate (`kind` `board` / `calendar`; raggruppamento, swimlane e modalità stanno in `config.query`).
- Tutti i tab del progetto sono abilitati (`?v=board|timeline|calendar`).
- E2E locali: `e2e/app/board.spec.ts` (To Do → In Progress con il mouse, `Alt+→`, stato e Attività nel pannello; raggruppamento per priorità), `e2e/app/calendar.spec.ts` (crea dal giorno, trascina, verifica la scadenza).
- Test a fine PR 2: 237 Vitest.

### Verifiche fatte e non fatte (PR 2)
- Fatte: `pnpm lint`, `pnpm typecheck`, `pnpm test`, `next build`. Prova manuale nell'anteprima locale con i dati DEMO: drag fra colonne con posizione di rilascio, `Alt+→` con focus e annuncio, swimlane + raggruppamento per assegnatario (card ripetuta per ogni assegnatario), calendario (navigazione, drag, creazione dal giorno, tastiera).
- **Non fatte**: E2E con sessione vera, prova su telefono (layout mobile di Kanban e Calendario non visto su schermo reale), prova in produzione.

## M1 — PR 1 (correzioni M0 e fondamenta dati)
- Migrazioni `drizzle/0002_schema_m1.sql` (generata: colonne `search_vector` tsvector generate + GIN su `issues` e `comments`, FK `issues.status_id` da RESTRICT a NO ACTION per permettere il delete a cascata di un progetto) e `drizzle/0003_m1_rls_and_functions.sql` (manuale).
- **Progetti privati** (ADR-004): admin/owner vedono progetto, stati e membri e gestiscono `project_members`; issue, commenti, allegati, attività solo ai membri. Sidebar filtrata ai progetti leggibili; `/p/[key]` non leggibile → 404.
- **Vincolo stati**: trigger `statuses_guard` (almeno uno stato per categoria; niente delete di stati con issue) + RPC `delete_status(id, target)` che sposta le issue e scrive l'attività.
- **Gerarchia**: trigger riscritto (subtask richiede un task padre, `project_id` immutabile, niente auto-riferimento; i cicli sono impossibili per costruzione).
- **Derivati**: campo calcolato PostgREST `computed_progress(issues)` (epic = media pesata per `planned_days`, fallback media semplice, 0 senza figli) e gemello TS `src/features/issues/progress.ts`.
- **RPC**: `create_issue` (numero + stato di default + attività `created` in una transazione), `search_issues` (key esatta, titolo, full-text italiano su descrizione e commenti), `merge_labels`, `label_usage`, `external_collaborator_names`.
- **Rank** (ADR-002): `src/lib/rank.ts` chiavi frazionarie base 36.
- **Layer applicativo**: server action con zod in `src/features/issues/actions.ts` (create/update/bulk/archive/restore/delete/link/unlink/reorder), `projects/actions.ts` (progetti, membri progetto, stati), `labels/actions.ts`, `members/actions.ts` (ruoli, allow-list, profilo). Ogni action controlla il ruolo lato server (`src/features/auth/permissions.ts`) oltre alla RLS; `activity_log` scritto campo per campo (`src/features/issues/activity.ts`).
- Test (a fine PR 1): 109 Vitest (14 nuovi test DB in `tests/db/m1.test.ts`, unit su rank, diff attività, progress, permessi, mapping errori, markdown → testo).

## Fatto (M0)
- Scaffold Next.js 15.5 (App Router, TS strict), pnpm 9, Tailwind 4, shadcn/ui (stile radix-nova, base neutral, dark mode via next-themes), ESLint + Prettier, Vitest, Playwright.
- `src/db/schema.ts`: tutte le 18 tabelle e gli 11 enum di CLAUDE.md §3; indici (issues `project_id+number` unique, `project_id+status_id`, `parent_id`, rank, due_date; full-text GIN `italian` su issues title+description_text e comments body_text; label unique case-insensitive); check constraint (key progetto, progress 0–100, date, epic senza parent, 25 MB allegati).
- Migrazioni: `drizzle/0000_init.sql` (generata) + `drizzle/0001_rls_and_functions.sql` (manuale, nel journal): RLS su tutte le tabelle con helper in schema `private`; `next_issue_number(project_id)`; `claim_signin()`; `hook_before_user_created(event)`; trigger stati di default, gerarchia epic→task→subtask, stato dello stesso progetto, archiviazione solo proprie per i member, `updated_at`.
- Auth Google: login, callback con allow-list (ADR-001), `/unauthorized`, logout, middleware che protegge le route.
- Seed idempotente `pnpm db:seed` da `migration/user_mapping.json`.
- Layout: sidebar progetti + "I miei task" (placeholder), topbar con ricerca placeholder, menu utente (ruolo, tema, logout), pagina `/p/[key]` con tab (solo Tabella attiva, placeholder M1). Responsive con sidebar a scomparsa su mobile.
- `src/i18n/it.ts`, `.env.example`, `README.md`, CI GitHub Actions (lint, format, typecheck, test, drizzle check, drift schema↔migrazioni, build).
- Test: 48 Vitest (di cui 16 di integrazione che applicano le migrazioni vere su PGlite con stub di `auth.*` e verificano RLS/funzioni/trigger) + 1 smoke Playwright. `pnpm lint && pnpm typecheck && pnpm test` verdi; `next build` senza warning anche a freddo (gli avvisi "Serializing big strings" della cache webpack sono silenziati in `next.config.ts` via `infrastructureLogging`: riguardano la cache di webpack, non il codice).

## M1 — PR 2 (issue: creazione, dettaglio, campi)
- **Creazione rapida**: tasto `C` (fuori dai campi di testo) o pulsante "Nuova" in topbar → dialog titolo/progetto (preselezionato dall'URL)/tipo/padre; Invio crea e apre il dettaglio.
- **Dettaglio**: route intercettata `/p/[key]/@modal/(.)issues/[issueKey]` → pannello laterale (560px, espandibile a tutta larghezza, a tutto schermo sotto 768px); `/p/[key]/issues/[KEY-n]` aperto direttamente → pagina intera con lo stesso componente `IssueDetail`.
- Campi inline con salvataggio immediato e update ottimistico (rollback + toast in caso di errore): stato, assegnatari, priorità, tipo (solo se la gerarchia resta valida), padre, label (creazione al volo solo admin/owner), inizio/scadenza (calendario, `gg/mm/aaaa`), giorni pianificati, avanzamento (slider + input; epic in sola lettura con il valore calcolato), rischio, collaboratori esterni (chip + autocomplete).
- Titolo inline; descrizione **Tiptap** con `@tiptap/markdown` (grassetto, corsivo, titolo, elenchi, codice, link), salvata in `description_md`, `description_text` derivato lato server.
- **Figli**: lista con stato/assegnatari/avanzamento, creazione inline, riordino drag (dnd-kit, anche da tastiera) → `reorderIssue`. **Collegamenti**: correlata / blocca / è bloccata da con ricerca per chiave o titolo; badge "Bloccata" se un'issue bloccante non è in categoria `done`.
- Menu `…`: copia link, archivia/ripristina (member solo le proprie), elimina definitivamente (admin/owner, digitando la chiave).
- Tab **Attività** in italiano con valori risolti (`src/features/issues/activity-format.ts`, testato).
- **Ricerca globale** `Ctrl/Cmd+K`: RPC `search_issues`, risultati raggruppati per progetto.
- La pagina progetto mostra per ora un elenco semplice di issue (sostituito dalla Tabella nella PR 3).
- E2E: `e2e/app/issue-flow.spec.ts`, `e2e/app/epic-progress.spec.ts` (richiedono `pnpm test:e2e:login`, vedi README).

## M1 — PR 3 (Tabella, viste salvate, Impostazioni)
- **Vista Tabella** (`src/features/issues/components/issue-table.tsx`): TanStack Table + `@tanstack/react-virtual` (righe virtualizzate, 500+ issue); colonne mostra/nascondi/riordina (menu Colonne) e ridimensiona (bordo intestazione); ordinamento multiplo (Maiusc+clic); editing in cella di stato, assegnatari, priorità, inizio, scadenza (rossa se scaduta e non completata), avanzamento; raggruppamento per epic con gruppi comprimibili e avanzamento dell'epic; selezione multipla con barra azioni (stato, ±assegnatario, ±etichetta, archivia); clic o Invio su una riga apre il pannello dettaglio sopra la tabella; ↑/↓ fra le righe, Spazio seleziona. Su mobile scorre in orizzontale (chiave, titolo, stato, assegnatari per primi).
- **Barra filtri** (`src/features/views/components/filter-bar.tsx`): testo, stato, tipo, assegnatario (io / nessuno / persone), etichetta, priorità, rischio, epic (o senza epic), intervalli inizio/scadenza, mostra archiviate; chip rimovibili; stato nell'URL (ADR-003).
- **Viste salvate**: salva/aggiorna/elimina dal menu Viste (personale o condivisa; condivise modificabili solo da autore e admin, controllato anche lato server); elenco in sidebar sotto il progetto attivo; `?view=<id>` carica filtri, ordinamento, colonne.
- **Impostazioni** `/settings` (solo admin/owner; per i member il link in sidebar è disabilitato): Membri (ruoli, owner protetto, rimozione, allow-list domini/email), Etichette (rinomina, colore, unisci in…, elimina con conteggio issue), Progetti (crea con chiave/colore/privato, modifica, archivia; per progetto: stati con riordino drag, rinomina, colore, categoria, elimina con stato di destinazione; membri per i progetti privati).
- **Profilo** `/settings/profile` (tutti, anche dal menu utente): nome visualizzato, avatar Google in sola lettura, segnaposto notifiche M3.
- Tab Kanban/Timeline/Calendario disabilitati con tooltip "Disponibile in M2".
- E2E: `e2e/app/saved-view.spec.ts`. ADR-003 (stato tabella e filtri).

## DoD M1 — checklist per Claudio
Prerequisiti: `pnpm db:migrate` sul DB reale (migrazioni `0002`, `0003`), merge delle PR 1→2→3, deploy Vercel.

- [ ] Login ok; la sidebar mostra NBI (e PN solo a chi ne è membro); il link Impostazioni è attivo per gli admin.
- [ ] Impostazioni → Etichette: creare `In linea` e `Obiettivo`.
- [ ] Ricreare a mano le 10 issue qui sotto con tutti i campi (tasto `C` o pulsante Nuova, poi pannello dettaglio).
- [ ] Le due epic mostrano l'avanzamento calcolato: **NBI-3 Firmware ≈ 57%**, **NBI-8 App ≈ 3%** (media pesata per giorni pianificati dei 4 task ricreati).
- [ ] Tab Attività di un task: compare "… ha cambiato Stato da … a …".
- [ ] Tabella: filtro Rischio = Alto + Stato = Done → resta solo "UI sulla doppia connession Bluetooth"; "Salva vista" (condivisa) → compare in sidebar; riaprirla da un'altra pagina ripristina i filtri.
- [ ] `Ctrl+K` "bluetooth" trova l'issue; `Ctrl+K` con la chiave esatta la mette in cima.
- [ ] Da telefono: il dettaglio si apre a tutto schermo.

### 10 issue del vecchio Jira da ricreare (da `migration/jira_export_nbi.json`)
Le chiavi in TASKME saranno nuove (l'import M4 conserverà le chiavi Jira). Inizio = data di creazione Jira (era 00:00, quindi data pianificata, §7). Gli "Assegnatari originali" non utenti vanno nei collaboratori esterni.
 

Note: Nicola Ferrante deve aver fatto almeno un accesso per comparire fra gli assegnatari. Priorità assente in Jira → Media (§7).

## Decisioni dalla review M0 (2026-11-01, Claudio)
1. **Progetti privati**: admin e owner devono vedere i progetti privati in Impostazioni → Progetti e gestirne i membri, ma leggono le issue solo se membri. Regola aggiunta a CLAUDE.md §2 e §4 (riga "Gestire membri di progetti privati"). **Da fare in M1**: correggere policy RLS (`projects_select` oggi usa `can_read_project`, che nasconde il progetto agli admin non membri; separare "vedere il progetto come configurazione" da "leggere le issue") e la UI Impostazioni. La sidebar resta filtrata ai progetti di cui si leggono le issue.
2. **"Almeno uno stato per categoria" a livello DB**: rinvio a M1 confermato.
3. **Playwright in CI**: da M2.
4. **Avvisi cache webpack silenziati** in `next.config.ts`: approvato.
5. **Q1 risolta**: dominio Workspace `ntrbiosensors.com`. Il seed lo mette in `allowed_signins` di default (`SEED_ALLOWED_DOMAINS` non impostata).
6. **Owner**: Claudio accede con `c.gabbiani@ntrbiosensors.com`; aggiornati `migration/user_mapping.json`, seed, CLAUDE.md §4. `clogabbiani@gmail.com` è volutamente fuori dall'allow-list (account "non autorizzato" per il test G.4; c'è un test che lo garantisce).
   6.2. Email di Edoardo: `e.salamone@ntrbiosensors.com` (in `user_mapping.json`): il seed ora lo aggiunge come admin e come membro di PN.
7. **Google OAuth Audience = Internal** (setup B.3): niente *Publish app* né test user. Guida aggiornata.
8. **Test G.4** (escalation chiusa): l'Audience resta *Internal*. Il blocco di Google su `clogabbiani@gmail.com` è un esito valido della DoD M0; il rifiuto lato TASKME è coperto da `tests/db/rls.test.ts`. Guida G.4 aggiornata.

## In corso
- (nulla)

## Bloccato / Escalation
- Nessun blocco aperto. Nessuna decisione [VINCOLANTE] modificata in autonomia.
- **Sospesa**: l'escalation "coda email ogni 2 minuti e Vercel Hobby" del 2026-12-01. Con le email rinviate alla Fase 2 non serve nessun job ogni 2 minuti. Si riapre quando si attivano le email: Supabase `pg_cron` (gratis) oppure Vercel Pro, vedi `docs/SETUP_M3.md` §6 e ADR-009.
- Due scostamenti dalla lettera del prompt M3, motivati nelle ADR: Realtime dei commenti su un canale per issue invece che sul canale di progetto (ADR-010); template email senza il pacchetto `@react-email/components`, dismesso su npm (ADR-009).
- **Disco C: quasi pieno** (2026-12-03: circa 0,25 GB liberi su 238). Finché non si libera spazio non si può avviare lo stack Supabase locale (E2E in locale) e i test PGlite cadono a piena parallelità. Da sistemare da Claudio.
- Il repository sta su un disco esterno (F:) che il 2026-12-01 si è scollegato per qualche secondo; nessun danno, ma conviene controllare cavo e risparmio energetico USB.

## Da fare a mano (Claudio)
- Passi A–G di `docs/SETUP_SUPABASE_VERCEL.md`: progetto Supabase, client OAuth Google, provider Google, `pnpm db:migrate` + `pnpm db:seed`, Vercel, redirect URL, verifica DoD.
- `gh` CLI non installato in questa macchina: la PR va aperta dal link stampato da `git push` (o installando `gh`).

## Note di implementazione (per M1+)
- `users.id` = `auth.users.id` dopo il primo login; gli utenti seminati hanno id provvisorio, riallineato da `claim_signin()` (FK `ON UPDATE CASCADE`).
- Progetti privati: allineati alla decisione 1 in M1 (ADR-004). Chi crea un progetto privato ne diventa membro.
- Vincolo "almeno uno stato per categoria" imposto a DB in M1 (`statuses_guard`).
- Letture lato client: TanStack Query con il client Supabase del browser (anon key + JWT dell'utente, quindi RLS); mutazioni solo via Server Actions. Le action sulle issue non chiamano `revalidatePath` (il client invalida le query), quelle di amministrazione sì.
- Hard delete di un task: elimina anche i suoi subtask (un subtask non può restare senza padre). Hard delete di un'epic: i task restano senza padre.
- `activity_log.field` usa nomi logici (`status`, `assignees`, `labels`, `parent`, `description`, `links`…); i valori sono id (stato, utenti, label) risolti in fase di visualizzazione.
- "member archivia solo le proprie issue" è imposto da trigger (`created_by = auth.uid()`); le chiamate senza JWT (script/service role) non sono limitate.
- Seed: i ruoli mappati vengono applicati solo se il membro ha ancora il ruolo `member` (non sovrascrive promozioni manuali).
- Playwright è in CI dal job `e2e` (ADR-007). In locale: `pnpm test:e2e` con sessione salvata (`pnpm test:e2e:login`) oppure stack locale + `E2E_AUTH_BYPASS=1`; si può puntare a una preview con `E2E_BASE_URL`.
- Stato delle viste: tutto nell'URL (`v`, filtri, `zoom`, `collapsed`, `by`, `lanes`, `cal`), scritto con `history.replaceState`. Le viste di progetto condividono `useProjectData` e la query delle issue: cambiare tab non ricarica i dati.
- Drag & drop: la cache TanStack viene aggiornata in modo sincrono prima della mutazione (`useMoveCard`, `useUpdateIssueNow`), altrimenti l'elemento tornerebbe al posto di partenza per un frame.
- Kanban con swimlane: trascinare una card in un'altra lane non cambia l'epic (cambia solo la colonna). Per spostare un task fra epic: raggruppamento "Per epic".
- Timeline: un'issue con una sola data è disegnata come barra di un giorno; trascinarla imposta entrambe le date.

## Domande aperte (vedi CLAUDE.md §10)
- ~~Q1 dominio Workspace~~ — **risolta**: `ntrbiosensors.com`.
- Q2 — parziale: Claudio e Edoardo risolti; mancano le email di Merk e Nicola (il seed li salta e lo segnala; con il dominio in allow-list potranno comunque entrare, ma come `member` finché non si rilancia il seed con le email o li si promuove); "Marco" = Merk ancora da confermare. In locale `migration/user_mapping.json` ha modifiche non committate di Claudio (Marco Brunengo, Nicola): non toccate.
- Q3 dominio app e mittente Resend — placeholder: URL Vercel di default, `onboarding@resend.dev`.
- Q4 progetti aggiuntivi al cutover — solo NBI e PN (PN non importato: Edoardo ricrea la sua issue).

## Idee (Fase 2+, non implementare)
> Riportate in CLAUDE.md §5.6 "Fase 2 — candidati" alla chiusura della Fase 1 (2026-12-03). Nuove idee: aggiungerle qui.
- Eliminazione definitiva di un progetto dalla UI (oggi solo da SQL Editor, `docs/CUTOVER.md` passo 9).
- Filtri della tabella lato server (PostgREST) se un progetto supera qualche migliaio di issue (ADR-003).
- Ribilanciamento dei rank con uno script se le chiavi diventassero lunghe (ADR-002).
- Backup: ripristino da un export (oggi il file si scarica dal dashboard e si usa a mano); copia dei file allegati oltre ai metadati.
- **Notifiche via email (Fase 2)**: codice pronto e spento da `EMAIL_ENABLED`. Per attivarle: Parte B di `docs/SETUP_M3.md` (Resend, dominio, `EMAIL_ENABLED=true`, coda ogni 2 minuti).
- Email: risposta via email che diventa commento (fuori Fase 1, §5.6); annullamento dell'iscrizione con un clic dal piede dell'email.
- Commenti: anteprima delle immagini direttamente nel testo (oggi sono link e chip).
- Timeline: auto-scroll orizzontale mentre si trascina una barra vicino al bordo (oggi l'intervallo ha un margine e si ricalcola dopo il salvataggio).
- Kanban: spostare una card fra swimlane per cambiarne l'epic.
- "I miei task": canale Realtime dedicato (oggi si aggiorna al focus della finestra e dopo ogni modifica).
- Calendario: mostrare anche l'intervallo inizio–scadenza come barra su più giorni.
- **Vercel Schedules** al posto dei due Cron Jobs (un solo job con fuso `Europe/Rome`): quando esce dalla beta. Vedi M4 PR 2.
- Banner di benvenuto ricordato sul server (oggi nel browser, per utente).
