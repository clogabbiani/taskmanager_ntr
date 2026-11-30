# Prompt di avvio — Claude Code, milestone M3 "Collaborazione"

Da incollare in Claude Code dentro il repo, su `main` aggiornato (`git checkout main && git pull`).

---

Leggi `CLAUDE.md` e `STATUS.md` per intero prima di fare qualsiasi cosa. M2 è mergiata e verificata a mano in produzione sul progetto DEMO (Kanban in due browser, drag sul Gantt, calendario, I miei task). Sei l'implementatore di TASKME NTR; le decisioni [VINCOLANTE] non si discutono. Se qualcosa è impraticabile, scrivi in `STATUS.md` → Escalation e fermati.

Obiettivo di questa sessione: **milestone M3 Collaborazione**, Definition of Done di CLAUDE.md §9: "Menziono un collega: lui vede la campanella e riceve l'email; carico un PDF e lo apro in anteprima; la tab Attività mostra il cambio di stato."

Lavora in **tre PR** verso `main`, nell'ordine sotto, ognuna con CI verde (incluso il job `e2e`, ora sistemato) e `STATUS.md` aggiornato. Branch figli come in M2.

Il progetto Supabase è sul free tier e va in pausa dopo 7 giorni senza traffico: il cron giornaliero della PR 3 risolve il problema per sempre. Fino ad allora, se `DATABASE_URL` non risponde, scrivi in STATUS.md che va riattivato e non insistere.

## PR 1 — Commenti e allegati

1. **Commenti** (`src/features/comments/`): sotto la descrizione nel pannello dettaglio, lista cronologica (più vecchi in alto, scroll automatico all'ultimo all'apertura), avatar, nome, data relativa con tooltip assoluta, "modificato" se `edited_at`. Editor Tiptap con la stessa configurazione della descrizione **più l'estensione Mention**: `@` apre un popover con i membri del workspace che possono leggere il progetto (ricerca per nome), serializzata in Markdown come `@[Nome Cognome](user:<uuid>)` (CLAUDE.md §3.3) e renderizzata come chip. `Ctrl/Cmd+Invio` invia. Modifica ed eliminazione (soft, `archived_at`) dei propri commenti; admin/owner di tutti. Nessun thread annidato. Attiva la Mention anche nella descrizione dell'issue.
2. **Allegati** (`src/features/attachments/`): bucket privato `attachments` creato via migrazione (`storage.buckets` + policy su `storage.objects` che replicano `can_read_project` / membro del progetto; service role non necessaria). Flusso: il client chiede alla server action una **signed upload URL** dopo controllo permessi e limite **25 MB**, carica direttamente su Storage, poi conferma con una seconda action che scrive la riga `attachments`. Percorso `workspace/<ws>/issue/<issue_id>/<uuid>-<filename>`. Drop zone sull'intero pannello dettaglio e sull'editor commenti (gli allegati caricati da un commento hanno `comment_id`); incolla immagine dagli appunti nell'editor → upload automatico e inserimento del link. Lista allegati nel pannello con icona per tipo, nome, dimensione, autore, data; **anteprima inline** per immagini (lightbox) e PDF (iframe con signed URL a 1 ora); download via signed URL; eliminazione (autore o admin) che rimuove anche l'oggetto da Storage.
3. **Activity log**: righe `commented`, `attached`, più `archived` per l'eliminazione di commento/allegato; formattazione in italiano nella tab Attività ("Claudio ha commentato", "Edoardo ha allegato report.pdf").
4. **Realtime** sui commenti: aggiungi `comments` e `attachments` alla publication (migrazione) e al canale per progetto di M2, così un commento nuovo compare senza ricaricare.
5. Test: unit sulla serializzazione/parsing delle mention, sul limite dimensione e sulla sanitizzazione del nome file; test DB sulle policy Storage e sulle RLS di `comments`/`attachments` (membro vs non membro di progetto privato); E2E: scrivi un commento con una mention e verifica il chip; carica un file di test (png) e verifica che compaia nella lista con anteprima.

## PR 2 — Notifiche in-app e follower

6. **Chi segue un'issue**: tabella `issue_followers (issue_id, user_id, PK)` popolata automaticamente: creatore, ogni assegnatario aggiunto, chiunque commenti, chiunque sia menzionato. Toggle "Segui / Non seguire più" nel menu `…` del pannello (riga esplicita in `issue_followers` con flag `muted bool` per chi si disiscrive: non va ri-aggiunto automaticamente).
7. **Generazione notifiche** (`src/features/notifications/`), lato server nelle action o via trigger DB (scegli e documenta in ADR-008; preferenza: funzione DB `notify_issue_event` chiamata dalle action, così il futuro import non genera notifiche). Tipi di CLAUDE.md §3.4: `mention` (al menzionato), `assigned` (al nuovo assegnatario), `comment` (ai follower, escluso l'autore), `status_changed` (ai follower, escluso chi ha cambiato), `due_soon` (agli assegnatari di issue con `due_date` entro 24 h e non done; generata dal cron della PR 3). Mai notificare l'attore della propria azione. De-duplica: una notifica per (user, kind, issue, comment) non letta non si ricrea.
8. **Campanella** in topbar con contatore delle non lette (Realtime su `notifications` filtrato per `user_id`), popover con lista (icona per tipo, testo in italiano "Edoardo ti ha menzionato in DEMO-12", data relativa), click apre l'issue e segna come letta, "Segna tutte come lette", link a pagina `/notifications` con lista completa paginata e filtro lette/non lette.
9. **Preferenze** `/settings/profile` → sezione Notifiche (sostituisce il placeholder M1): i quattro toggle di `notification_prefs` e il digest (off / giornaliero). Riga creata con i default al primo accesso.
10. Test: unit sulla risoluzione dei destinatari per ogni tipo (esclusioni dell'attore, muted, de-dup); test DB su RLS di `notifications` (vedo solo le mie) e `issue_followers`; E2E: utente A menziona B, B vede il contatore a 1 e la notifica apre l'issue.

## PR 3 — Email, cron, operatività

11. **Resend** (`src/features/email/`): template con React Email in italiano, uno per tipo (mention, assigned, comment, status_changed, due_soon) più il digest; ogni email ha oggetto `[TASKME] DEMO-12: titolo`, corpo con contesto (estratto del commento, chi, link diretto all'issue), footer con link alle preferenze. Mittente da env `EMAIL_FROM` (default `TASKME NTR <onboarding@resend.dev>` finché il dominio non è verificato; vedi §Q3). Rispetta `notification_prefs`.
12. **Coda con ritardo** (CLAUDE.md §5.4): le notifiche nascono con `emailed_at = null`; un job ogni 2 minuti invia le email delle notifiche create da più di 2 minuti, non lette (`read_at is null`) e non ancora inviate, in batch, segnando `emailed_at`; le lette nel frattempo non vengono inviate. Implementa con **Vercel Cron** (`vercel.json`) che chiama `app/api/cron/email/route.ts` protetta da `CRON_SECRET` (header `Authorization: Bearer`). Idempotente e con lock ottimistico (`update … where emailed_at is null returning`) per evitare doppi invii se due run si sovrappongono.
13. **Cron giornaliero** 07:30 Europe/Rome (`app/api/cron/daily/route.ts`, stesso secret): genera le `due_soon`, invia i digest giornalieri a chi li ha attivi (solo se c'è qualcosa da dire), ed esegue l'**export settimanale** JSON di tutto il workspace su Storage bucket `backups` (privato, solo service role) ogni lunedì, tenendo le ultime 8 copie (CLAUDE.md §6.5). Questo cron è anche ciò che tiene sveglio il progetto Supabase.
14. **Accesso DB dai cron**: le route cron usano `SUPABASE_SERVICE_ROLE_KEY` via client server-side dedicato (`src/lib/supabase/admin.ts`), mai importato da codice client; aggiungi un test che verifica che nessun file sotto `src/app/(app)` o `src/components` importi quel modulo. Se usi anche `DATABASE_URL` da serverless, deve essere il **Transaction pooler** (porta 6543) con `prepare: false` in postgres.js: documentalo in `.env.example` e nella guida.
15. **Export manuale** da Impostazioni → Dati: pulsante "Esporta tutto (JSON)" e "Esporta issue (CSV)" per progetto, generati lato server con i permessi dell'utente.
16. **Guida operativa** `docs/SETUP_M3.md` per Claudio: creare account Resend, API key, verificare il dominio `ntrbiosensors.com` (record DNS da dare all'admin Workspace: SPF, DKIM, DMARC) oppure restare su `resend.dev` (invia solo all'email del titolare dell'account Resend: non basta per il team); impostare su Vercel `RESEND_API_KEY`, `EMAIL_FROM`, `CRON_SECRET`, `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL` (transaction pooler); verificare in Vercel → Cron Jobs che i due job siano attivi; come leggere i log di un run.
17. Test: unit sui template (snapshot del testo), sulla selezione delle notifiche da inviare (finestra 2 minuti, lette escluse, prefs), sul lock; E2E non richiesto per le email (Resend non va chiamato in test: client mockato, con un test che verifica che in `NODE_ENV=test` non parta nessuna richiesta HTTP).

## Trasversali

- Stringhe UI e testi email solo in `src/i18n/it.ts` (sezione `email`).
- Mobile: lista commenti e drop zone usabili da telefono; upload da fotocamera/galleria con `<input capture>`.
- ADR: `ADR-008-notification-generation.md`, `ADR-009-email-queue-and-cron.md`, `ADR-010-storage-layout.md`.
- Niente scope creep verso M4 (import definitivo, cutover, GitHub, PWA, push). Idee in `STATUS.md` → Idee.
- Prima di dichiarare ogni PR pronta: `pnpm lint && pnpm typecheck && pnpm test` verdi, job `e2e` verde in CI, `next build` senza warning, migrazioni provate con `pnpm db:migrate` sul DB reale se raggiungibile (altrimenti su PGlite, e scrivilo in STATUS.md).

Alla fine di ogni PR riassumimi in 10 righe: cosa è pronto, cosa devo fare o verificare io (in particolare le variabili Vercel e il dominio Resend), cosa è rimasto aperto. Alla fine di M3 aggiorna `STATUS.md` con la checklist della DoD e 6 verifiche manuali da fare in due (Claudio + Edoardo): menzione, commento, allegato PDF, notifica in-app, email ricevuta, digest.
