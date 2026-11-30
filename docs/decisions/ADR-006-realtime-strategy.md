# ADR-006 — Strategia Realtime

Data: 2026-11-30 · Stato: accettata · Milestone: M2 (PR 3)

## Contesto

CLAUDE.md §1 prevede Supabase Realtime da M2. La Definition of Done di M2 chiede: "sposto una card su Kanban e la vedo muoversi in un secondo browser". Vincoli:

- le letture passano già da TanStack Query con il client Supabase del browser (JWT dell'utente, RLS); le mutazioni da Server Actions con update ottimistico (ADR-003);
- i progetti privati non devono trapelare: un utente non deve ricevere eventi su issue che non può leggere;
- niente flicker quando è l'utente stesso a modificare.

Opzioni valutate:

1. **Applicare gli eventi alla cache** (inserire/aggiornare/togliere la riga ricevuta). Meno richieste, ma l'evento porta la riga grezza di `issues`: mancano assegnatari, etichette e `computed_progress` (campo calcolato che cambia anche sull'epic padre), e l'ordine degli eventi andrebbe riconciliato con gli update ottimistici.
2. **Broadcast applicativo** dalle Server Actions. Richiede la service role o un canale autorizzato a parte e duplica i permessi che la RLS già garantisce.
3. **`postgres_changes` come segnale di invalidazione**: l'evento dice solo "qualcosa è cambiato", le query TanStack interessate vengono rilette.

## Decisione

**Opzione 3**, in `src/features/realtime/`.

- **Publication via migrazione** (`drizzle/0004_realtime_publication.sql`): `issues`, `issue_assignees`, `issue_labels`, `statuses` aggiunte a `supabase_realtime`, in modo idempotente. Nessuna configurazione dal dashboard. `comments` arriverà con M3.
- **Un canale per progetto aperto** (`useProjectRealtime`, montato da `ProjectViews`, quindi attivo su Tabella, Kanban, Timeline e Calendario):
  - `issues` INSERT/UPDATE e `statuses` filtrati con `project_id=eq.<id>`;
  - `issue_assignees` e `issue_labels` non hanno `project_id`: si ascoltano senza filtro e si tiene l'evento solo se `issue_id` è fra le issue caricate del progetto;
  - `issues` DELETE non è filtrabile lato server e porta solo la chiave: stessa regola, per `id`.
- **RLS**: Realtime verifica i permessi di `SELECT` per ogni sottoscrittore con il suo JWT, quindi valgono le stesse policy delle query (progetti privati compresi). Nessuna `REPLICA IDENTITY FULL`: non servono i valori precedenti.
- **Debounce** (`createRefreshScheduler`, puro e testato): al massimo un refetch ogni 500 ms; una raffica di eventi (bulk update, drag ripetuti) diventa una o due riletture.
- **Niente flicker sulle proprie modifiche**: mentre una mutazione locale è in corso (`queryClient.isMutating() > 0`) gli eventi vengono ignorati, perché la mutazione stessa rilegge i dati al termine (`invalidateIssues`). Gli eventi che arrivano dopo producono una rilettura che restituisce gli stessi dati: lo structural sharing di TanStack Query non cambia i riferimenti e React non ridisegna.
- **Riconnessione**: `supabase-js` si riconnette da solo; al ritorno a `SUBSCRIBED` dopo un errore o una chiusura si fa una rilettura, perché gli eventi persi non vengono ritrasmessi. In più resta il `refetchOnWindowFocus` già attivo.

## Conseguenze

- Un cambiamento fatto da un collega compare entro circa mezzo secondo più il tempo di una query; costa una richiesta per evento-raffica, accettabile a 4 utenti e qualche centinaio di issue.
- Gli eventi su `issue_assignees` / `issue_labels` di altri progetti arrivano al client (solo le chiavi, e solo per righe che la RLS gli lascia leggere) e vengono scartati.
- "I miei task" (`/me`) non ha un canale dedicato: si aggiorna al focus della finestra e dopo ogni modifica locale. Se servirà, basta un secondo canale filtrato per utente.
- Se in futuro le liste diventassero grandi, l'opzione 1 può essere introdotta per i soli UPDATE di `issues` senza cambiare la migrazione.
- **Da verificare in produzione** (non provato in questa sessione, vedi STATUS.md): che Realtime sia abilitato sul progetto Supabase e che la migrazione 0004 sia applicata.
