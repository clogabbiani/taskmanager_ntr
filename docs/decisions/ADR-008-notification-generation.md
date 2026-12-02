# ADR-008 — Chi segue un'issue e come nascono le notifiche

Data: 2026-12-01 · Stato: accettata · Milestone: M3 (PR 2)

## Contesto

CLAUDE.md §5.4: notifiche in-app per menzione, assegnazione, commento su issue che segui (creatore, assegnatari, chi ha commentato), cambio di stato su issue che segui, scadenza entro 24 ore. `docs/PROMPT_M3.md` §6–§7 aggiunge la tabella `issue_followers` con il flag `muted`, le regole "mai notificare l'attore" e "una notifica non letta non si ricrea", e chiede di scegliere fra generazione nelle server action e trigger sul DB, con una preferenza: funzione DB chiamata dalle action, così il futuro import non genera notifiche.

## Decisioni

### 1. Due meccanismi distinti: i follower li tiene il DB, le notifiche le chiede l'app

**Follower: trigger.** Chi segue un'issue è uno stato dei dati, non un evento: deve essere vero comunque l'issue venga creata o modificata (UI, azioni in blocco, seed, import). Tre trigger `AFTER INSERT` aggiungono la riga in `issue_followers`:

| Tabella | Chi inizia a seguire |
|---|---|
| `issues` | il creatore (`created_by`) |
| `issue_assignees` | l'assegnatario aggiunto |
| `comments` | l'autore del commento |

Chi viene menzionato inizia a seguire quando parte la notifica di menzione (punto 2). La migrazione riempie la tabella per le issue già esistenti.

**Notifiche: funzione `notify_issue_event`, chiamata dalle server action.** Una notifica è la conseguenza di un'azione di una persona nell'app. Se la generasse un trigger, anche l'import da Jira di M4 (77 issue con assegnatari) e ogni script di manutenzione riempirebbero le campanelle. Le action chiamano la funzione dopo che la modifica è riuscita; import e seed non la chiamano e quindi non notificano nessuno.

### 2. `notify_issue_event(issue, kind, comment, recipients)`

Funzione `SECURITY DEFINER` in `drizzle/0007_m3_notifications.sql`. L'app dice **cosa è successo**; chi riceve lo decide la funzione, in un'unica istruzione SQL:

| Tipo | Destinatari |
|---|---|
| `mention` | le persone in `recipients` (estratte dal Markdown); iniziano a seguire l'issue |
| `assigned` | le persone in `recipients` (i nuovi assegnatari) |
| `comment` | i follower non silenziati, tranne chi è menzionato in quello stesso commento (riceve la menzione, non due notifiche) |
| `status_changed` | i follower non silenziati |
| `due_soon` | gli assegnatari; ammessa solo **senza** sessione utente (il job giornaliero della PR 3) |

Regole comuni:

- **Mai l'attore** (`auth.uid()`).
- **Solo chi può leggere l'issue**: membro del workspace e, se il progetto è privato, membro del progetto. Una menzione a qualcuno fuori da un progetto privato non rivela nemmeno che l'issue esiste.
- **De-duplica**: se esiste già una notifica **non letta** con lo stesso (utente, tipo, issue, commento), non se ne crea un'altra. Tre cambi di stato di fila danno una notifica; dopo che è stata letta, il cambio successivo notifica di nuovo. Ogni commento è un evento a sé.
- Può chiamarla solo chi può scrivere sull'issue (`can_write_issue`): un viewer no.
- Una menzione raggiunge anche chi ha silenziato l'issue: è rivolta a lui. Resta silenziato per il resto.

Dove viene chiamata: `createComment` (menzioni, poi commento), `updateComment` (solo le persone menzionate in più rispetto a prima), `updateIssue` (nuovi assegnatari, cambio di stato, nuove menzioni nella descrizione). Le azioni in blocco della Tabella passano da `updateIssue`. Un errore della funzione non fa fallire l'azione: le notifiche sono un di più.

### 3. Niente più `INSERT` diretti su `notifications`

La policy `notifications_insert` di M0 permetteva a un membro di scrivere una notifica per un collega. Ora l'unica strada è la funzione, quindi la policy è stata rimossa: un client non può inventare notifiche. Restano `SELECT`, `UPDATE` (segnare come letta) e `DELETE` sulle proprie righe.

### 4. Segui / Non seguire più

Menu `…` dell'issue. Ognuno gestisce solo la propria riga di `issue_followers` (RLS). "Non seguire più" non cancella la riga: imposta `muted = true`. È quella riga a impedire che i trigger del punto 1 lo riaggiungano al prossimo commento o alla prossima assegnazione.

### 5. Campanella e Realtime

`notifications` entra nella publication `supabase_realtime`. La campanella apre un canale filtrato su `user_id` (la RLS mostra comunque a ognuno solo le proprie righe) e aggiorna contatore ed elenco senza ricaricare; segue anche le notifiche lette da un'altra scheda o dal telefono.

### 6. Preferenze email

`notification_prefs` ha tre interruttori (schema [VINCOLANTE] di CLAUDE.md §3.4) per cinque tipi di notifica. Corrispondenza (`PREF_OF_KIND` in `src/features/notifications/model.ts`), usata dalle email della PR 3:

| Interruttore | Tipi |
|---|---|
| `email_on_mention` | `mention` |
| `email_on_assign` | `assigned`, `due_soon` |
| `email_on_comment` | `comment`, `status_changed` |

Il prompt parla di "quattro toggle": i tre interruttori più la scelta del riepilogo giornaliero (`email_digest`). Le preferenze riguardano solo le email: in campanella le notifiche arrivano sempre.

## Alternative scartate

- **Tutto a trigger**: import e script genererebbero notifiche; e un trigger non sa distinguere "Edoardo ha cambiato lo stato" da "lo stato è stato cambiato dalla cancellazione di una colonna".
- **Destinatari calcolati in TypeScript nelle action**: servirebbero più query per azione (follower, permessi sul progetto privato, non lette esistenti) e la regola sarebbe aggirabile da un client con la vecchia policy di insert. In SQL è una sola istruzione, atomica, e la verifica dei permessi sta accanto ai dati.

## Test

`tests/db/notifications.test.ts` (PGlite, migrazioni vere): follower automatici e silenziati, destinatari per ogni tipo, esclusione dell'attore, progetto privato, de-duplica, RLS di `notifications` e `issue_followers`. Il prompt li chiama "unit": la risoluzione dei destinatari vive nel DB, quindi è lì che viene provata. `src/features/notifications/format.test.ts` copre i testi. E2E `e2e/app/notifications.spec.ts`: A menziona B, B vede il contatore a 1 e la notifica apre l'issue.
