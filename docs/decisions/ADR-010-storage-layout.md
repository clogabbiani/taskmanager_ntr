# ADR-010 — Allegati: bucket, percorsi, policy e flusso di upload

Data: 2026-12-01 · Stato: accettata · Milestone: M3 (PR 1)

## Contesto

CLAUDE.md §3.5 fissa i vincoli: bucket privato `attachments`, upload con signed upload URL generata lato server dopo il controllo dei permessi, download con signed URL a un'ora, service role key mai nel codice servito al browser. §5.3 aggiunge il limite di 25 MB per file e l'anteprima di immagini e PDF. `docs/PROMPT_M3.md` §2 chiede il percorso `workspace/<ws>/issue/<issue_id>/<uuid>-<filename>` e policy su `storage.objects` equivalenti a quelle delle issue.

## Decisioni

### 1. Un bucket privato, creato dalla migrazione

`drizzle/0005_m3_comments_attachments.sql` inserisce in `storage.buckets` il bucket `attachments` (`public = false`, `file_size_limit = 26214400`). Il limite è quindi applicato tre volte: dal bucket (Storage rifiuta il file), dal `CHECK` della tabella `attachments` e dalle server action. La parte Storage della migrazione è saltata se lo schema `storage` non esiste (Postgres senza Supabase); altrove è idempotente.

### 2. Il percorso dice a quale issue appartiene il file

```
workspace/<workspace_id>/issue/<issue_id>/<uuid>-<nome file>
```

- `<uuid>` è generato dal server a ogni upload: due file con lo stesso nome non si sovrascrivono e il percorso non è indovinabile.
- `<nome file>` è la versione "sicura" del nome originale (`storageFileName` in `src/features/attachments/files.ts`): solo lettere ASCII, cifre, punto, trattino e underscore, niente punto iniziale, al massimo 100 caratteri. Storage rifiuta molti caratteri nelle chiavi, accenti inclusi. Il nome vero, quello mostrato alle persone, sta in `attachments.file_name`.
- Il percorso lo costruisce solo il server (`requestUpload`); il client non lo sceglie mai.

### 3. Le policy leggono l'issue dal percorso

Tre policy su `storage.objects`, tutte limitate a `bucket_id = 'attachments'` e al ruolo `authenticated`:

| Operazione | Regola |
|---|---|
| `SELECT` | `can_read_issue(<issue del percorso>)` |
| `INSERT` | `can_write_issue(<issue del percorso>)` |
| `DELETE` | può scrivere sull'issue **e** ha caricato il file, oppure è admin del progetto |

`private.attachment_path_issue(name)` estrae l'issue solo se il percorso ha esattamente la forma sopra e se il workspace scritto nel percorso è quello dell'issue; altrimenti restituisce `NULL` e la policy nega. Un progetto privato protegge quindi i suoi file con la stessa regola delle sue issue (`project_members`), senza duplicarla. Non c'è policy di `UPDATE`: un file non si sovrascrive.

Nessuna di queste operazioni richiede la service role key: signed upload URL, signed URL di download e cancellazione sono chieste con la sessione dell'utente, e Storage le concede solo se la policy lo permette.

### 4. Upload in tre passi

1. `requestUpload` (server action): ruolo, issue leggibile e non archiviata, dimensione dichiarata entro il limite; costruisce il percorso e chiede a Storage una **signed upload URL**.
2. Il browser invia il file direttamente a Storage con quella URL (il file non passa da Vercel, che ha un limite di 4,5 MB sul corpo delle richieste).
3. `confirmUpload` (server action): rilegge da Storage dimensione e tipo reali (non si fida del browser), controlla che il percorso sia dell'issue e del workspace dell'utente, scrive la riga `attachments` e l'attività `attached`. Se qualcosa non torna, rimuove l'oggetto.

Un upload interrotto fra il passo 2 e il 3 lascia un oggetto senza riga: non è visibile nell'app, chi l'ha caricato può rimuoverlo e non occupa quota in modo significativo. Dal 2026-12-03 (M4) il job del lunedì rimuove gli oggetti senza riga più vecchi di 24 ore (`src/features/cron/orphan-uploads.ts`).

### 5. Allegati dei commenti

I file trascinati o incollati nell'editor di un commento vengono caricati subito, prima che il commento esista. All'invio, `attach_to_comment(comment_id, attachment_ids)` (funzione `SECURITY DEFINER`) imposta `comment_id` solo sui file dell'autore, della stessa issue e non ancora collegati. Così non serve una policy di `UPDATE` su `attachments`.

Un'immagine incollata dagli appunti lascia nel testo un link Markdown all'indirizzo stabile dell'allegato (punto 6), non a una signed URL che scadrebbe dopo un'ora.

### 6. Indirizzo stabile: `/api/attachments/<id>`

Route Handler che legge la riga `attachments` con la sessione dell'utente (RLS), chiede una signed URL a un'ora e risponde con un redirect; `?download=1` fa scaricare il file con il suo nome originale. È l'unico Route Handler aggiunto e rientra nel caso "upload" ammesso da CLAUDE.md §1. L'anteprima nell'app usa invece la signed URL chiesta direttamente dal browser.

### 7. Anteprima

Lightbox per le immagini che un browser sa mostrare (PNG, JPEG, GIF, WebP, AVIF, BMP), `<iframe>` per i PDF. SVG e HEIC non hanno anteprima: si aprono o si scaricano. Su molti telefoni il PDF nell'iframe non è navigabile: nell'anteprima c'è sempre anche "Apri", che lo apre nel visualizzatore del sistema.

### 8. Eliminazione

`deleteAttachment` rimuove prima l'oggetto da Storage e poi la riga; chi può farlo è lo stesso di §4 di CLAUDE.md (autore o admin). Eliminare un commento (soft delete) non elimina i suoi file: restano allegati all'issue.

## Conseguenze

- Spostare un'issue in un altro progetto non richiede di spostare i file: il percorso dipende dall'issue, non dal progetto.
- L'hard delete di un'issue rimuove da Storage i file suoi e delle sue sottoattività prima di cancellare le righe (`deleteIssue`): le righe `attachments` se ne andrebbero comunque per cascade, gli oggetti no.
- Il job `e2e` avvia anche Storage nello stack locale (`[storage] enabled = true` in `supabase/config.toml`).
- Realtime: `comments` e `attachments` entrano nella publication. L'ascolto avviene su un canale per issue aperta (`use-issue-realtime.ts`) con filtro lato server su `issue_id`, non sul canale di progetto di M2: quelle tabelle non hanno una colonna di progetto su cui filtrare, e il canale di progetto riceverebbe i commenti di tutto il workspace.
