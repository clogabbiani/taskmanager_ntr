# Cutover da Jira a TASKME — runbook

Per: Claudio. Da eseguire in sequenza, una volta sola. Tempo: circa un'ora per i passi 0–7, poi due controlli a 7 e a 30 giorni.

App: `https://taskmanager-ntr.vercel.app` (indicata sotto come `<APP_URL>`).
I comandi si lanciano dalla cartella del repository, in PowerShell o Git Bash, con `.env` che punta al database di produzione (`DATABASE_URL`).

Se un passo non dà il risultato scritto, fermati: la sezione [Se qualcosa va storto](#se-qualcosa-va-storto) dice cosa fare. Fino al passo 2 compreso si può tornare indietro senza conseguenze.

---

## 0. Prima di cominciare

- [ ] Le tre PR di M4 (`feat/m4-import`, `feat/m4-polish`, `feat/m4-cutover`) sono mergiate su `main`, con CI verde (job `verify` ed `e2e`), e il deploy di produzione su Vercel è terminato.
- [ ] Repository aggiornato sul tuo computer:
  ```bash
  git checkout main
  git pull
  pnpm install
  ```
- [ ] `migration/user_mapping.json`: le email di Marco Brunengo e Nicola Ferrante sono quelle giuste, e "Marco" negli "Assegnatari originali" di Jira è davvero Marco Brunengo ("Merk"). Se un'email è sbagliata correggila ora: dopo l'import le assegnazioni sono già scritte.
- [ ] **Eliminare la issue di prova rimasta in NBI.** Il progetto NBI contiene una issue archiviata, `NBI-1` "Compressione dati pre trasmissione" (prova di novembre). L'import si rifiuta di partire finché c'è.
  1. Apri `<APP_URL>/p/NBI`.
  2. Nella barra dei filtri attiva **Mostra archiviate**.
  3. Clic sulla riga `NBI-1` → nel pannello, menu **…** (Altre azioni) → **Elimina definitivamente** → digita `NBI-1` → conferma.
  4. La tabella di NBI è vuota.
- [ ] Copia di sicurezza prima di toccare i dati: `<APP_URL>/settings` → **Dati** → **Esporta tutto (JSON)**. Conserva il file.

## 1. Avvisare il team

- [ ] Messaggio a Edoardo, Marco e Nicola con data e ora del cutover. Testo proposto:

  > Il giorno ____ alle ____ passiamo da Jira a TASKME. Da quel momento **non si scrive più su Jira**: quello che modificate lì dopo quell'ora non verrà portato di qua. Le chiavi restano le stesse (NBI-41 resta NBI-41). Vi scrivo quando è pronto: `<APP_URL>`.

- [ ] All'ora fissata, controlla in Jira che nessuno abbia modificato issue di NBI dopo il 29 ottobre 2026, data dell'export usato per l'import (`migration/jira_export_nbi.json`): filtro `project = NBI AND updated >= "2026-10-29" ORDER BY updated DESC`. Se ci sono issue, annotale: andranno riportate a mano in TASKME dopo l'import (l'import non rilegge Jira). Controllo fatto il 3 dicembre 2026: in Jira NBI ha 77 issue, nessuna creata o modificata dopo il 29 ottobre. Va rifatto all'ora del cutover.

## 2. Import

### 2.1 Prova senza scrivere (dry-run)

```bash
pnpm import:jira --project NBI
```

Il report compare a terminale e in `migration/reports/import-<data>.md`. Controlla, in quest'ordine:

- [ ] "Progetto di destinazione": **0 issue presenti**. Se ne elenca qualcuna, torna al passo 0.
- [ ] "Issue per tipo e stato": epic 12, task 65, totale 77.
- [ ] "Persone": i quattro nomi del team diventano "utente …" con l'email giusta; fornitori e consulenti diventano "collaboratore esterno".
- [ ] "Utenti del mapping": per ciascuno lo stato (attivo / in attesa del primo accesso). Chi è "in attesa" riceve comunque le sue issue: le troverà al primo accesso.
- [ ] "Stati del progetto senza issue dopo l'import": Review. È previsto.
- [ ] "Avvisi": nessuno. "Descrizioni residue": nessuna.

Nota sul report: tre epic (NBI-3, NBI-4, NBI-11) restano senza date perché uno dei loro task non ha data di inizio. Nella Timeline compaiono comunque, con la barra di riepilogo dei task.

### 2.2 Import vero

```bash
pnpm import:jira --project NBI --apply
```

- [ ] Riga "Risultato: **77 issue create, 0 aggiornate**".
- [ ] Tabella "Verifica a campione": **Campione: 10 su 10 ✓** e ultima riga "Import completato e campione verificato."

Il comando scrive tutto in una sola transazione: se si interrompe, nel database non resta niente a metà. Non invia notifiche a nessuno.

Per rifare solo la verifica a campione in un secondo momento: `pnpm import:jira --project NBI --check`.

## 3. Verifica a mano in produzione

- [ ] Apri le 10 issue del campione e confronta con la tabella. Sono le stesse controllate dal comando: qui guardi che anche l'interfaccia le mostri bene.

| Issue | Titolo | Stato | Assegnatari | Inizio | Scadenza | Giorni | Avanz. | Rischio | Altro |
|---|---|---|---|---|---|---|---|---|---|
| [NBI-3](https://taskmanager-ntr.vercel.app/p/NBI/issues/NBI-3) | Firmware (epic) | To Do | Edoardo | — | — | — | 57% calcolato | — | |
| [NBI-26](https://taskmanager-ntr.vercel.app/p/NBI/issues/NBI-26) | Compressione dati pre trasmissione | To Do | Edoardo, Nicola | 01/01/2026 | 02/03/2026 | 60 | 90% | Basso | |
| [NBI-40](https://taskmanager-ntr.vercel.app/p/NBI/issues/NBI-40) | Preprocessing dati post conversione | To Do | Claudio | 01/01/2026 | 24/06/2026 | 30 | 80% | — | etichetta Obiettivo; esterno Guillaume; priorità Alta |
| [NBI-28](https://taskmanager-ntr.vercel.app/p/NBI/issues/NBI-28) | Passaggio a ESP-IDF e versioning GitHub | Done | Nicola | 24/02/2026 | 06/03/2026 | 10 | 75% | — | etichetta In linea |
| [NBI-27](https://taskmanager-ntr.vercel.app/p/NBI/issues/NBI-27) | Batching dei dati (doppia trasmissione) | In Progress | Edoardo, Nicola | 02/03/2026 | 02/03/2026 | 60 | 10% | Basso | |
| [NBI-8](https://taskmanager-ntr.vercel.app/p/NBI/issues/NBI-8) | App (epic) | In Progress | Claudio | 04/11/2025 | 24/06/2026 | — | 18% calcolato | — | |
| [NBI-49](https://taskmanager-ntr.vercel.app/p/NBI/issues/NBI-49) | UI sulla doppia connession Bluetooth | Done | Claudio | 24/02/2026 | 24/06/2026 | 30 | 10% | Alto | esterno Indiani dev |
| [NBI-51](https://taskmanager-ntr.vercel.app/p/NBI/issues/NBI-51) | Collegamento app con NAS via HTTPS quickconnect | In Progress | Claudio | 26/03/2026 | 24/06/2026 | 20 | 0% | Medio | esterno Indiani dev |
| [NBI-50](https://taskmanager-ntr.vercel.app/p/NBI/issues/NBI-50) | UI sullo history degli alarm | In Progress | Claudio | 26/03/2026 | 24/06/2026 | 30 | 0% | Medio | esterno Indiani dev |
| [NBI-53](https://taskmanager-ntr.vercel.app/p/NBI/issues/NBI-53) | PULSANTE SILENZIOSO/VIBRAZIONE/VOLUME DELL'APP | To Do | Claudio | 26/03/2026 | 24/06/2026 | 7 | 0% | Basso | esterno Indiani dev |

Questi valori sono quelli di Jira, anche dove sembrano strani (NBI-49 è Done con avanzamento 10%; NBI-27 dura 60 giorni ma inizia e scade lo stesso giorno): l'import non corregge i dati, li porta.

- [ ] `<APP_URL>/p/NBI?v=timeline`: 12 epic come gruppi, barre colorate per rischio, linea "oggi", sezione "Non pianificate" in fondo con le poche issue senza date. Trascinare una barra e rimetterla a posto funziona.
- [ ] `<APP_URL>/p/NBI?v=board`: quattro colonne in ordine To Do, In Progress, Review, Done; **Review vuota ma presente**.
- [ ] Tab **Attività** di una issue qualsiasi: una sola riga di creazione, con la data di Jira.
- [ ] Campanella: nessuna notifica nuova dovuta all'import.

### 3.1 Tempi di caricamento (5 minuti, una volta)

Per ciascuno dei quattro indirizzi: aprilo, premi `F12` → **Console**, incolla la riga qui sotto, poi ricarica la pagina con `Ctrl+R` e incolla di nuovo. Annota il secondo numero (pagina ricaricata, rete inclusa).

```js
new PerformanceObserver((l) => console.log("LCP ms", Math.round(l.getEntries().at(-1).startTime))).observe({ type: "largest-contentful-paint", buffered: true });
```

| Vista | Indirizzo | LCP (ms) |
|---|---|---|
| Tabella | `<APP_URL>/p/NBI` | |
| Kanban | `<APP_URL>/p/NBI?v=board` | |
| Timeline | `<APP_URL>/p/NBI?v=timeline` | |
| Calendario | `<APP_URL>/p/NBI?v=calendar` | |

- [ ] Riporta i quattro numeri in `STATUS.md`, nella tabella "Prestazioni sul DB reale". L'obiettivo di CLAUDE.md §6.1 è restare sotto 1000 ms.

## 4. Archiviare DEMO e TST

- [ ] `<APP_URL>/settings` → **Progetti** → seleziona `DEMO` → **Archivia progetto**. Ripeti per `TST`.
- [ ] I due progetti spariscono dalla barra laterale; in Impostazioni → Progetti restano con la dicitura "Archiviato" (da lì si possono ripristinare).
- [ ] "I miei task" non mostra più issue di DEMO.

Non si cancellano ora: l'eliminazione definitiva è al passo 9.

## 5. Jira in sola lettura

Su `https://claudiogabbiani.atlassian.net`, progetto NBI:

- [ ] **Impostazioni progetto → Accesso** (progetto gestito dal team) oppure **Impostazioni progetto → Permessi** (progetto gestito dall'azienda): porta Edoardo, Marco e Nicola al ruolo che non può creare né modificare issue (di solito **Visualizzatore** / *Viewer*). Resta amministratore solo Claudio.
  - Non ho potuto verificare che il piano gratuito di Jira permetta di cambiare questi ruoli. **Se la voce è bloccata dal piano**: lascia i ruoli come sono, completa il punto successivo (nome e descrizione) e conta sull'avviso del passo 1; in alternativa, da `admin.atlassian.com` → **Utenti**, togli l'accesso al prodotto Jira ai tre colleghi (non potranno più né scrivere né leggere: la consultazione resta a te).
- [ ] **Impostazioni progetto → Dettagli**: nome `NBI — ARCHIVIATO`, descrizione:

  > ARCHIVIATO — dal ____ il team usa TASKME: https://taskmanager-ntr.vercel.app

- [ ] Stessa descrizione sul progetto `PN`, dopo il passo 6.
- [ ] **Non cancellare il site Atlassian per 90 giorni** dalla data del cutover (fino al ____). Metti un promemoria in calendario.

## 6. Edoardo ricrea la sua issue in PN

PN non viene importato: è una issue sola.

- [ ] Edoardo apre `<APP_URL>/p/PN`, preme `C`, ricrea la sua issue copiando titolo e descrizione da Jira. In TASKME avrà chiave `PN-1`.
- [ ] Claudio **non** vede PN nella barra laterale (è privato): è corretto.

## 7. Primo accesso di tutti

Messaggio al team: "TASKME è pronto: `<APP_URL>`. Entrate con l'account Google aziendale."

Ognuno dei quattro:

- [ ] Entra con Google (`@ntrbiosensors.com`).
- [ ] Vede il banner "Benvenuto in TASKME. Leggi la guida rapida" e legge `<APP_URL>/help`.
- [ ] Apre **I miei task**: ci sono le sue issue di NBI non completate, divise per scadenza.
- [ ] Controlla nel menu dell'account (in alto a destra) di avere il ruolo **Amministratore** (Claudio: Proprietario). Se Marco o Nicola risultano "Membro", Claudio li promuove da Impostazioni → Membri.

Poi, Claudio ed Edoardo insieme: la **checklist finale di accettazione** in cima a `STATUS.md`.

## 8. Dopo 7 giorni (data: ____)

- [ ] **Vercel → progetto → Settings → Cron Jobs → View Logs**: una esecuzione al giorno per ciascuno dei due job; ogni giorno una delle due risponde con il report e l'altra con `skipped`.
- [ ] **Supabase → Storage → `backups` → `ntr-biosensors/`**: c'è il file `<data del lunedì>.json`. In `backups/runs/` il file `daily-<data del lunedì>.json` contiene `"backup": { "ok": true, "ran": true …` e `"cleanup": { "ok": true, "ran": true …`.
- [ ] **Supabase → dashboard del progetto**: stato "Active", nessun avviso di pausa per inattività.
- [ ] Qualcuno ha ricevuto in campanella una notifica "scade entro 24 ore" (se c'erano issue in scadenza).

## 9. Dopo 30 giorni (data: ____)

- [ ] **Eliminazione definitiva di DEMO e TST.** L'app non ha un pulsante per eliminare un progetto: si fa da **Supabase → SQL Editor**. Prima guarda cosa stai per cancellare:
  ```sql
  select p.key, p.name, p.archived_at, count(i.id) as issue
  from projects p left join issues i on i.project_id = p.id
  where p.key in ('DEMO', 'TST')
  group by p.id;
  ```
  Devono comparire solo DEMO e TST, entrambi con `archived_at` valorizzato. Poi:
  ```sql
  delete from projects where key in ('DEMO', 'TST') and archived_at is not null;
  ```
  Cancella anche issue, commenti, attività e righe degli allegati dei due progetti. **Non si può annullare.** I file caricati su quelle issue vengono tolti da Storage dalla pulizia del lunedì successivo.
- [ ] Decidere se attivare le notifiche via email: Parte B di `docs/SETUP_M3.md`.
- [ ] Raccogliere le osservazioni del team delle prime quattro settimane e scegliere cosa fare in Fase 2 (CLAUDE.md §5.6, "Fase 2 — candidati").

---

## Se qualcosa va storto

| Cosa succede | Cosa fare |
|---|---|
| `IMPORT RIFIUTATO: Il progetto NBI contiene già N issue` | Nulla è stato scritto. Il dry-run elenca le issue presenti: se sono prove, eliminale definitivamente dalla UI (passo 0) e rilancia. Non usare `--force` per aggirare il controllo: sovrascrive le issue con lo stesso numero. |
| `IMPORT RIFIUTATO: DATABASE_URL non impostata` | Manca `DATABASE_URL` nel file `.env` (vedi `.env.example` e `docs/SETUP_SUPABASE_VERCEL.md`). |
| `IMPORT RIFIUTATO: Progetto NBI non trovato` | `.env` punta a un database diverso da quello di produzione, oppure il seed non è mai stato eseguito lì. |
| Il comando si interrompe con un errore durante `--apply` | La transazione è annullata: il database è com'era. Copia il messaggio di errore e fermati. |
| `VERIFICA A CAMPIONE FALLITA` (una o più ✗) | I dati sono stati scritti ma almeno un valore non è quello atteso. Non proseguire. La tabella dice quale campo di quale issue. Dopo la correzione (del mapping o del codice) si rilancia con `pnpm import:jira --project NBI --apply --force`, che aggiorna le 77 issue senza crearne di nuove. |
| L'import è riuscito ma vuoi rifarlo da zero | Solo se nessuno ha ancora lavorato su NBI in TASKME. In Supabase → SQL Editor: `delete from issues where project_id = (select id from projects where key = 'NBI'); update projects set issue_counter = 0 where key = 'NBI';` poi di nuovo dal passo 2. Cancella tutte le issue di NBI: **non si può annullare**. |
| Un collega non riesce a entrare ("Accesso non autorizzato") | Sta usando un account Google diverso da `@ntrbiosensors.com`. Se l'email è giusta ma non è nel dominio: Impostazioni → Membri → accessi consentiti → aggiungi l'email. |
| Un collega entra ma "I miei task" è vuoto | La sua email in `migration/user_mapping.json` era diversa da quella con cui è entrato. Le issue sono assegnate alla riga con l'altra email. Non riassegnare a mano 20 issue: va unita la riga (lavoro da fare in una sessione di sviluppo, annotalo in `STATUS.md`). |
