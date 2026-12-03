# Guida operativa M3 — job pianificati, backup e (in futuro) email

Per Claudio. Due parti:

- **Parte A — da fare ora** (10 minuti): due variabili su Vercel perché il job delle 07:30 generi le notifiche di scadenza, faccia il backup settimanale e tenga sveglio Supabase.
- **Parte B — solo quando si attivano le email**: Resend, mittente, coda ogni 2 minuti. **Le notifiche via email sono rinviate alla Fase 2** (decisione del 2026-12-02): oggi le notifiche sono solo in-app e questa parte non va fatta.

Finché la Parte A non è fatta l'app funziona lo stesso: commenti, allegati e campanella non dipendono da nulla di ciò che segue. Mancano solo le notifiche "scade entro 24 ore" e i backup automatici, e il progetto Supabase gratuito può andare in pausa dopo una settimana senza traffico.

Riferimenti: [ADR-009](decisions/ADR-009-email-queue-and-cron.md) (job ed email), [ADR-008](decisions/ADR-008-notification-generation.md) (chi riceve cosa).

---

# Parte A — da fare ora

## 1. Variabili su Vercel

**Vercel → progetto → Settings → Environment Variables**, ambiente **Production** (i cron girano solo in produzione).

| Variabile | Valore | Note |
|---|---|---|
| `CRON_SECRET` | una stringa casuale di almeno 32 caratteri | Genera con `openssl rand -hex 32`. Vercel Cron la invia da solo come `Authorization: Bearer …`. Con un valore più corto di 16 caratteri le route rispondono sempre 401. |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase → Project Settings → API Keys → `service_role` (o la *secret key*) | **Segreta**: scavalca la RLS. La usano solo le route `/api/cron/*`. Marca la variabile come *Sensitive*. Mai con prefisso `NEXT_PUBLIC_`. |

`EMAIL_ENABLED` **non va impostata** (oppure va messa a `false`): è il valore predefinito e tiene spente le email. Con le email spente:

- nessuna email parte e nessuna chiamata raggiunge Resend, anche se `RESEND_API_KEY` fosse impostata;
- in Impostazioni → Profilo gli interruttori email e il riepilogo sono nascosti, con la riga "Le notifiche email arriveranno in futuro";
- `RESEND_API_KEY`, `EMAIL_FROM` e `APP_URL` non servono.

### E `DATABASE_URL`?

**Su Vercel non serve.** I job parlano con Supabase attraverso l'API (PostgREST e Storage) con la service role, non con una connessione Postgres. `DATABASE_URL` resta una variabile del tuo computer, per `pnpm db:migrate` e i seed.

Se in futuro una funzione su Vercel dovesse aprire una connessione Postgres diretta, la stringa deve essere quella del **Transaction pooler** (Supabase → Connect → *Transaction pooler*, porta **6543**) e il client `postgres` va creato con `prepare: false`: le funzioni serverless aprono molte connessioni brevi e il pooler in modalità transazione non supporta i prepared statement. La stringa "Session pooler" (porta 5432) che usi in locale lì esaurirebbe le connessioni.

## 2. Redeploy e Cron Jobs

1. Dopo aver salvato le variabili fai un **Redeploy** della produzione: le variabili valgono solo per i deploy successivi.
2. **Vercel → progetto → Settings → Cron Jobs**. Devono comparire due righe, attive:

   | Path | Schedule (UTC) | Significato |
   |---|---|---|
   | `/api/cron/daily` | `30 5 * * *` | 07:30 a Roma con l'ora legale |
   | `/api/cron/daily/winter` | `30 6 * * *` | 07:30 a Roma con l'ora solare |

   Sono lo stesso job: Vercel pianifica in UTC e non conosce l'ora legale, quindi viene chiamato due volte e lavora solo quando a Roma sono le 7. L'altra chiamata risponde `{"skipped": "it is 6 in Rome…"}` ed è normale.

   Sul piano **Hobby** Vercel non garantisce il minuto: il job parte in un momento qualsiasi dell'ora indicata (fra le 07:00 e le 07:59 di Roma).

3. Con le email spente il job giornaliero fa:
   - le **notifiche di scadenza in-app** ("DEMO-12 scade entro 24 ore") agli assegnatari delle issue aperte con scadenza oggi o domani;
   - il **backup settimanale** il lunedì;
   - una interrogazione al database ogni giorno: **il progetto Supabase gratuito non va più in pausa** per inattività.

   Non invia riepiloghi né email di scadenza.

## 3. Prova

Sostituisci `<app>` con l'indirizzo dell'app e `<segreto>` con `CRON_SECRET`.

**Job giornaliero**, senza aspettare le 07:30, con backup incluso:

```bash
curl -s -H "Authorization: Bearer <segreto>" "https://<app>/api/cron/daily?force=1&backup=1"
# con anche la pulizia settimanale degli upload mai confermati (di norma il lunedì):
curl -s -H "Authorization: Bearer <segreto>" "https://<app>/api/cron/daily?force=1&cleanup=1"
```

Risposta attesa (con le email spente):

```json
{
  "date": "2026-12-02",
  "dueSoon": { "ok": true, "issues": 1, "notifications": 1 },
  "digest": { "ok": true, "recipients": 0, "sent": 0, "skipped": "email_disabled" },
  "backup": { "ok": true, "ran": true, "files": ["ntr-biosensors/2026-12-02.json"], "pruned": [] },
  "cleanup": { "ok": true, "ran": false, "checked": 0, "removed": [] },
  "emailQueue": { "ok": true, "report": { "status": "disabled", "reason": "email_disabled" } }
}
```

| Risposta | Significato |
|---|---|
| `401 unauthorized` | Segreto sbagliato, mancante su Vercel, o più corto di 16 caratteri. Dopo averlo impostato serve un redeploy. |
| `500` con `Missing environment variable SUPABASE_SERVICE_ROLE_KEY` | Manca la variabile, o manca il redeploy. |
| `{"skipped":"it is … in Rome"}` | Chiamata senza `force=1` fuori dall'ora del job: normale. |
| `{"skipped":"already run on …"}` | Il job di oggi è già girato; `force=1` lo ripete. |
| `500` con un passo `"ok": false` | Quel passo è fallito (il campo `error` dice perché); gli altri sono stati eseguiti lo stesso. |

**Notifica di scadenza.** Metti la scadenza di una tua issue aperta a domani, lancia il comando qui sopra: in campanella compare "… scade entro 24 ore".

**Backup.** Supabase → **Storage → bucket `backups`** (privato): `ntr-biosensors/<data>.json`. Il lunedì se ne aggiunge uno, si conservano gli ultimi 8. Per ripristinare un dato si scarica il file dal dashboard: l'app non offre (ancora) un ripristino automatico. Gli allegati non sono dentro il file, restano nel bucket `attachments`.

**Coda email** (facoltativo, per conferma che è spenta):

```bash
curl -s -H "Authorization: Bearer <segreto>" https://<app>/api/cron/email
```

Risponde `200` con `{"status":"disabled","reason":"email_disabled",…}` e non tocca il database.

## 4. Leggere i log di una corsa

- **Vercel → progetto → Logs**, filtra per percorso `/api/cron`. Ogni corsa è una richiesta `GET` con user agent `vercel-cron/1.0`; lo stato HTTP dice subito com'è andata (200 riuscita o saltata, 401 segreto, 500 almeno un passo fallito). Le route scrivono nel log solo in caso di errore, con il prefisso `[cron/daily]` o `[cron/email]` e il report completo.
- **Vercel → Settings → Cron Jobs → View Logs** accanto a ciascun job mostra le sue ultime esecuzioni.
- **Report del job giornaliero**: Supabase → Storage → `backups` → `runs/daily-<data>.json`. Contiene il risultato dell'ultima corsa di quel giorno, passo per passo. Lo stesso file è il segnaposto che impedisce una seconda corsa nella stessa giornata.

---

# Parte B — solo quando si attivano le email (Fase 2)

Niente di questa parte va fatto oggi. Quando si deciderà di attivare le notifiche via email, i passi sono questi, nell'ordine. L'interruttore è `EMAIL_ENABLED=true` (punto 5.4): finché non lo imposti, tutto il resto può essere preparato senza che parta nulla.

## 5. Attivare le email

### 5.1 Resend: account e API key

1. Crea l'account su <https://resend.com> con l'indirizzo aziendale. Il piano gratuito ha un tetto giornaliero e mensile di email (controlla i numeri aggiornati nella pagina dei prezzi di Resend): per quattro persone è ampio.
2. **API Keys → Create API Key**. Nome `taskme-production`, permesso **Sending access**. Copia la chiave (inizia con `re_`): viene mostrata una volta sola. Va solo su Vercel, mai nel repo.

### 5.2 Mittente: verificare `ntrbiosensors.com`

Senza un dominio verificato Resend consegna **solo all'indirizzo del titolare dell'account Resend**. Con `onboarding@resend.dev` quindi le email arriverebbero a te e a nessun altro: va bene per provare, non per il team.

1. In Resend: **Domains → Add Domain**. Conviene un sottodominio dedicato, per esempio `taskme.ntrbiosensors.com`: tiene separata la reputazione delle email automatiche da quella della posta delle persone. Scegli la regione europea se proposta.
2. Resend mostra l'elenco dei record DNS da creare, con i valori esatti. **Copiali da lì e passali a chi amministra il DNS** (l'admin di Google Workspace o chi gestisce il dominio). Sono di tre tipi:
   - **SPF**: un record `TXT` (e un `MX` per i ritorni) su un sottodominio di servizio, tipicamente `send.<dominio>`. Dichiara che Resend può inviare per quel dominio.
   - **DKIM**: un record `TXT` (o `CNAME`) con nome simile a `resend._domainkey.<dominio>`. È la firma che i destinatari verificano.
   - **DMARC** (facoltativo ma raccomandato): un record `TXT` su `_dmarc.<dominio>`. Se il dominio ha già una policy DMARC non va duplicata: basta quella esistente. Se non c'è, si può partire da `v=DMARC1; p=none;` e irrigidirla più avanti.
3. Torna in Resend e premi **Verify**. La propagazione DNS va da pochi minuti a qualche ora. Lo stato deve diventare **Verified** per tutti i record.
4. Il mittente sarà, per esempio: `TASKME NTR <notifiche@taskme.ntrbiosensors.com>`. L'indirizzo prima della `@` è libero; non serve che esista una casella.

Nota per l'admin DNS: i record SPF di Resend stanno su un sottodominio (`send.…`), quindi **non toccano** l'SPF principale di Google Workspace. Non va modificato il record SPF esistente della posta.

Per una prima prova si può restare su `resend.dev` non impostando `EMAIL_FROM`: riceve le email solo l'indirizzo con cui è stato creato l'account Resend.

### 5.3 Variabili su Vercel (solo con le email)

| Variabile | Valore | Note |
|---|---|---|
| `RESEND_API_KEY` | la chiave del punto 5.1 | Senza, la coda risponde `disabled` (`no_api_key`) e non invia nulla. |
| `EMAIL_FROM` | `TASKME NTR <notifiche@taskme.ntrbiosensors.com>` | Solo dopo la verifica del dominio. Non impostarla per restare su `resend.dev`. |
| `APP_URL` | l'indirizzo pubblico dell'app, es. `https://taskme.ntrbiosensors.com` | Per i link nelle email. Se manca, l'app usa il dominio di produzione che Vercel le comunica. |

### 5.4 L'interruttore

Imposta **`EMAIL_ENABLED=true`** su Vercel (Production) e fai un redeploy. Solo `true` o `1` accendono le email: qualunque altro valore, o la variabile assente, le lascia spente.

Da quel momento:

- in Impostazioni → Profilo compaiono i tre interruttori (menzioni; assegnazioni e scadenze; attività sulle issue che seguo) e il riepilogo giornaliero;
- la coda invia le email delle notifiche non lette, secondo le preferenze di ciascuno;
- il job giornaliero invia anche i riepiloghi a chi li ha scelti.

Le notifiche nate mentre le email erano spente e ancora non lette generano un'email al primo passaggio della coda se hanno meno di 48 ore; le più vecchie no.

Per spegnerle di nuovo: `EMAIL_ENABLED=false` e redeploy.

## 6. La coda email ogni 2 minuti (solo con le email)

Le email singole (menzione, assegnazione, commento, cambio di stato) partono 2 minuti dopo la notifica, e solo se nel frattempo non è stata letta. Serve quindi qualcosa che chiami `/api/cron/email` ogni 2 minuti.

**Sul piano Hobby di Vercel i cron possono girare al massimo una volta al giorno, e un'espressione più frequente in `vercel.json` fa fallire il deploy.** Per questo `vercel.json` contiene solo il job giornaliero, e la chiamata ogni 2 minuti si attiva con una delle due strade qui sotto. Senza nessuna delle due le email partono comunque **una volta al giorno**, con il job delle 07:30 (le notifiche di scadenza subito, le altre se ancora non lette).

### Strada A — Supabase `pg_cron` (gratis; consigliata se il progetto Vercel è su Hobby)

Il database chiama la route ogni 2 minuti. Provata sullo stack Supabase locale.

1. Supabase → **Database → Extensions**: abilita `pg_cron` e `pg_net`.
2. Supabase → **SQL Editor**, esegui (sostituendo i due valori fra `<>`):

   ```sql
   -- Il segreto sta nel Vault di Supabase, cifrato: non nel repo, non in chiaro nel job.
   select vault.create_secret('<il valore di CRON_SECRET>', 'taskme_cron_secret');

   select cron.schedule(
     'taskme-email-queue',
     '*/2 * * * *',
     $$
     select net.http_get(
       url := 'https://<dominio dell'app>/api/cron/email',
       headers := jsonb_build_object(
         'Authorization',
         'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'taskme_cron_secret')
       ),
       timeout_milliseconds := 30000
     );
     $$
   );
   ```

3. Controllo, dopo qualche minuto:

   ```sql
   -- Il job esiste ed è attivo
   select jobname, schedule, active from cron.job;
   -- Le ultime risposte della route: status_code deve essere 200
   select id, status_code, left(content::text, 120) as body, error_msg, created
   from net._http_response order by id desc limit 5;
   ```

Per fermarlo: `select cron.unschedule('taskme-email-queue');`. Per cambiare il segreto: aggiorna `CRON_SECRET` su Vercel, fai redeploy, poi `select vault.update_secret((select id from vault.secrets where name = 'taskme_cron_secret'), '<nuovo valore>');`.

Questa configurazione vive nel database, non nelle migrazioni del repo: contiene un indirizzo e un segreto che cambiano fra ambienti. Non attivarla finché `EMAIL_ENABLED` è spenta: non farebbe danni (la route risponderebbe `disabled`), ma sarebbero chiamate inutili ogni 2 minuti.

### Strada B — Vercel Pro

Se il progetto è (o passa) al piano Pro, aggiungi una riga a `vercel.json` e fai deploy:

```json
{ "path": "/api/cron/email", "schedule": "*/2 * * * *" }
```

Su Hobby questa riga **blocca il deploy** con l'errore "Hobby accounts are limited to daily cron jobs": non aggiungerla senza aver verificato il piano.

### Non servono entrambe

Se per errore fossero attive tutte e due non succede nulla di male: la coda ha un lock nel database e una notifica non viene mai inviata due volte.

## 7. Prova delle email (solo con le email)

**Coda email.** Fatti menzionare da un collega in un commento, **non aprire la campanella**, aspetta 2 minuti, poi:

```bash
curl -s -H "Authorization: Bearer <segreto>" https://<app>/api/cron/email
```

Risposta attesa: `{"status":"ok","candidates":1,"due":1,"claimed":1,"sent":1,"failed":0,"errors":[]}` e l'email in arrivo. Una seconda chiamata risponde con tutti zeri: l'email non riparte.

| Risposta | Significato |
|---|---|
| `"status":"disabled","reason":"email_disabled"` | `EMAIL_ENABLED` non è `true` (o manca il redeploy). |
| `"status":"disabled","reason":"no_api_key"` | Manca `RESEND_API_KEY` (o manca il redeploy). |
| `candidates` > 0 ma `due` = 0 | Il destinatario ha spento quel tipo di email nelle preferenze. |
| `candidates` = 0 | La notifica è stata letta, ha meno di 2 minuti o più di 48 ore. |
| `failed` > 0 con un messaggio in `errors` | Resend ha rifiutato: di solito mittente non verificato, o destinatario non ammesso con `resend.dev`. |

**Riepilogo giornaliero.** Impostazioni → Profilo → Notifiche → "Riepilogo giornaliero: Ogni giorno alle 07:30". Lascia qualche notifica non letta e lancia il job giornaliero con `force=1` (punto 3): arriva un'email con l'elenco. Senza notifiche non lette non arriva niente. `force=1` rimanda i riepiloghi a chi li ha attivi: è per le prove.

**Log in più con le email**: Resend → Emails (ogni email inviata, con lo stato di consegna); per la strada A la tabella `net._http_response` e `cron.job_run_details`.

## 8. Limiti da conoscere

Validi sempre:

- Il job giornaliero su Hobby parte fra le 07:00 e le 07:59, non alle 07:30 esatte.
- Il backup contiene i dati e i metadati degli allegati, non i file.

Validi con le email attive:

- Senza la strada A o B del punto 6 le email arrivano una volta al giorno.
- Un'email che Resend rifiuta per un singolo destinatario non viene ritentata; se fallisce l'intera chiamata (rete, limite di frequenza) viene ritentata al passaggio successivo.
- Dopo 48 ore in coda una notifica non genera più email (resta in campanella).
- Le preferenze riguardano solo le email: in campanella le notifiche arrivano sempre.
