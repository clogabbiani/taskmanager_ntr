# ADR-011 — Import definitivo da Jira: utenti in attesa, date delle epic, niente notifiche

Data: 2026-12-03 · Stato: accettata · Milestone: M4 (PR 1)

## Contesto

CLAUDE.md §7 fissa il mapping Jira → TASKME ed è già implementato dal parser puro `src/features/import/jira-parser.ts` e da `applyImport` (`scripts/lib/import-apply.ts`), usati da M2 per il progetto DEMO. M4 aggiunge il comando definitivo `pnpm import:jira` e tre scelte che il mapping non copre. Decisioni di governance del 2026-12-03: PN non si importa; se NBI contiene già issue l'import si ferma.

## Decisioni

### 1. Struttura: logica in `scripts/lib/jira-import.ts`, il comando fa solo I/O

`runJiraImport(exec, opzioni)` riceve una funzione `exec(sql, parametri)`: lo stesso codice gira con postgres.js (comando) e con PGlite (test con le migrazioni vere e l'export reale). Il comando `scripts/import-jira.ts` legge i file, apre la connessione, stampa e salva il report.

- **Dry-run** (default): transazione `READ ONLY` sul database; nessuna scrittura possibile nemmeno per errore. Senza `DATABASE_URL` il report viene dai soli file.
- **`--apply`**: una sola transazione; o tutto l'import o niente.
- **`--check`**: rilegge solo il campione (utile dopo il cutover).
- Il progetto di destinazione deve esistere e non essere archiviato: l'import non crea progetti.

### 2. Progetto non vuoto: l'import si rifiuta

Con `--apply`, se il progetto contiene anche una sola issue (archiviate comprese) il comando esce con codice 2 senza scrivere nulla. Il dry-run elenca le issue presenti e dice quali verrebbero sovrascritte. `--force` procede con l'upsert per numero: serve per rilanciare l'import dopo una correzione al mapping, non per fondere dati.

Motivo: le chiavi Jira sono conservate ([VINCOLANTE]), quindi una issue NBI-1 creata a mano in TASKME verrebbe sovrascritta dall'epic NBI-1 di Jira, conservando però commenti, allegati e attività della vecchia: un ibrido. Meglio fermarsi e far decidere a una persona (eliminare definitivamente la issue di prova dalla UI, poi importare).

### 3. Utenti "in attesa"

Gli utenti di `migration/user_mapping.json` con email ma senza riga in `users` (mai entrati) vengono creati dall'import come fa il seed: riga in `users` con id provvisorio, `workspace_members` con il ruolo del mapping, `notification_prefs`, email in `allowed_signins`. Al primo accesso `claim_signin()` sostituisce l'id con quello di Supabase Auth e le FK seguono (`ON UPDATE CASCADE`, ADR-001). Così le assegnazioni non finiscono fra i collaboratori esterni.

Il report distingue tre stati: attivo (ha una riga in `auth.users`), in attesa (riga provvisoria), mai entrato e senza riga (la crea l'import). Dove `auth.users` non è leggibile gli utenti esistenti risultano attivi e il report lo dice.

Alternativa scartata: lasciare i nomi fra i collaboratori esterni e riassegnare a mano dopo il primo accesso. In Jira il solo Marco Brunengo ("Merk") è assegnatario di 9 issue e compare fra gli "Assegnatari originali" di altre.

### 4. Date delle epic

Nell'export le 12 epic non hanno date. Solo durante l'import: se **tutti** i figli di un'epic hanno sia inizio sia scadenza, l'epic riceve `start_date` = inizio minimo e `due_date` = scadenza massima. Se anche un solo figlio non ha entrambe le date l'epic resta senza (la Timeline disegna comunque la barra di riepilogo sui figli). Con l'export attuale: 9 epic con date, 3 senza (NBI-3, NBI-4, NBI-11). Dopo l'import le date delle epic sono campi liberi come tutti gli altri: non vengono ricalcolate.

L'avanzamento delle epic resta calcolato (§3.3): la colonna vale 0.

### 5. Nessuna notifica

L'import scrive le righe direttamente e non chiama `notify_issue_event`, l'unica via per cui nascono le notifiche (ADR-008). Un test controlla che `notifications` resti vuota dopo l'import e che nessun file del percorso di import nomini la funzione. I trigger dei follower invece scattano: creatore e assegnatari seguono le issue importate, quindi ricevono le notifiche dei commenti futuri.

L'attività `created` di ogni issue ha `new_value = {source: 'jira', key: 'NBI-41'}` e la data di creazione di Jira.

### 6. Verifica a campione

`migration/sample_check.json` contiene i valori attesi di 10 issue, scritti a mano dall'export applicando §7 (non generati dal parser: altrimenti la verifica confronterebbe il codice con sé stesso). Dopo `--apply` il comando rilegge quelle issue dal database, a transazione chiusa, e stampa atteso/trovato per titolo, stato, assegnatari, inizio, scadenza, giorni pianificati, avanzamento (per le epic quello calcolato da `computed_progress`), rischio, etichette, collaboratori esterni. Un solo valore diverso → codice di uscita 1.

## Conseguenze

- `migration/reports/` è ignorata da git: i report sono output, contengono indirizzi email.
- Le variabili `JIRA_*` spariscono da `.env.example`: nessun import interroga Jira.
- Il secondo `--apply --force` aggiorna 77 issue e non ne crea: `updated_at` diventa il momento del rilancio, le attività non si duplicano.
