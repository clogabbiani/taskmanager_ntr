# Guida operativa M3 — email, job pianificati, backup

Per Claudio. Cosa configurare una volta sola perché le notifiche via email, il job delle 07:30 e i backup settimanali funzionino in produzione. Tempo: circa 30 minuti, più l'attesa della verifica DNS se si usa il dominio aziendale.

Finché questi passi non sono fatti l'app funziona lo stesso: commenti, allegati, campanella e preferenze non dipendono da nulla di ciò che segue. Semplicemente non partono email e non girano i job.

Riferimenti: [ADR-009](decisions/ADR-009-email-queue-and-cron.md) (come funziona e perché), [ADR-008](decisions/ADR-008-notification-generation.md) (chi riceve cosa).

---

## 0. In breve

| # | Cosa | Dove |
|---|---|---|
| 1 | Account Resend e API key | resend.com |
| 2 | Mittente: dominio `ntrbiosensors.com` verificato (oppure restare su `resend.dev`, che **non basta per il team**) | Resend + DNS del dominio |
| 3 | Cinque variabili su Vercel | Vercel → Settings → Environment Variables |
| 4 | Redeploy e controllo dei Cron Jobs | Vercel |
| 5 | **Scegliere chi chiama la coda email ogni 2 minuti** (Supabase `pg_cron` oppure Vercel Pro) | Supabase SQL Editor oppure `vercel.json` |
| 6 | Prova: un'email vera, il job giornaliero, un backup | terminale |

---

## 1. Resend: account e API key

1. Crea l'account su <https://resend.com> con l'indirizzo aziendale. Il piano gratuito ha un tetto giornaliero e mensile di email (controlla i numeri aggiornati nella pagina dei prezzi di Resend): per quattro persone è ampio.
2. **API Keys → Create API Key**. Nome `taskme-production`, permesso **Sending access**. Copia la chiave (inizia con `re_`): viene mostrata una volta sola. Va solo su Vercel (punto 3), mai nel repo.

## 2. Mittente

### Opzione consigliata: verificare `ntrbiosensors.com`

Senza un dominio verificato Resend consegna **solo all'indirizzo del titolare dell'account Resend**. Con `onboarding@resend.dev` quindi le email arriverebbero a te e a nessun altro: va bene per provare, non per il team.

1. In Resend: **Domains → Add Domain**. Conviene un sottodominio dedicato, per esempio `taskme.ntrbiosensors.com`: tiene separata la reputazione delle email automatiche da quella della posta delle persone. Scegli la regione europea se proposta.
2. Resend mostra l'elenco dei record DNS da creare, con i valori esatti. **Copiali da lì e passali a chi amministra il DNS** (l'admin di Google Workspace o chi gestisce il dominio). Sono di tre tipi:
   - **SPF**: un record `TXT` (e un `MX` per i ritorni) su un sottodominio di servizio, tipicamente `send.<dominio>`. Dichiara che Resend può inviare per quel dominio.
   - **DKIM**: un record `TXT` (o `CNAME`) con nome simile a `resend._domainkey.<dominio>`. È la firma che i destinatari verificano.
   - **DMARC** (facoltativo ma raccomandato): un record `TXT` su `_dmarc.<dominio>`. Se il dominio ha già una policy DMARC non va duplicata: basta quella esistente. Se non c'è, si può partire da `v=DMARC1; p=none;` e irrigidirla più avanti.
3. Torna in Resend e premi **Verify**. La propagazione DNS va da pochi minuti a qualche ora. Lo stato deve diventare **Verified** per tutti i record.
4. Il mittente sarà, per esempio: `TASKME NTR <notifiche@taskme.ntrbiosensors.com>`. L'indirizzo prima della `@` è libero; non serve che esista una casella.

Nota per l'admin DNS: i record SPF di Resend stanno su un sottodominio (`send.…`), quindi **non toccano** l'SPF principale di Google Workspace. Non va modificato il record SPF esistente della posta.

### Opzione provvisoria: restare su `resend.dev`

Non impostare `EMAIL_FROM`: l'app usa `TASKME NTR <onboarding@resend.dev>`. Riceve le email solo l'indirizzo con cui hai creato l'account Resend. Utile per la verifica del punto 6, da sostituire prima di dirlo al team.

## 3. Variabili su Vercel

**Vercel → progetto → Settings → Environment Variables**, ambiente **Production** (per Preview non servono: i cron girano solo in produzione).

| Variabile | Valore | Note |
|---|---|---|
| `RESEND_API_KEY` | la chiave del punto 1 | Senza, la coda risponde `disabled` e non invia nulla. |
| `EMAIL_FROM` | `TASKME NTR <notifiche@taskme.ntrbiosensors.com>` | Solo dopo la verifica del dominio. Non impostarla per restare su `resend.dev`. |
| `CRON_SECRET` | una stringa casuale di almeno 32 caratteri | Genera con `openssl rand -hex 32`. Vercel Cron la invia da solo come `Authorization: Bearer …`. Con un valore più corto di 16 caratteri le route rispondono sempre 401. |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase → Project Settings → API Keys → `service_role` (o la *secret key*) | **Segreta**: scavalca la RLS. La usano solo le route `/api/cron/*`. Marca la variabile come *Sensitive*. Mai con prefisso `NEXT_PUBLIC_`. |
| `APP_URL` | l'indirizzo pubblico dell'app, es. `https://taskme.ntrbiosensors.com` | Per i link nelle email. Se manca, l'app usa il dominio di produzione che Vercel le comunica. |

### E `DATABASE_URL`?

**Su Vercel non serve.** I job parlano con Supabase attraverso l'API (PostgREST e Storage) con la service role, non con una connessione Postgres. `DATABASE_URL` resta una variabile del tuo computer, per `pnpm db:migrate` e i seed.

Se in futuro una funzione su Vercel dovesse aprire una connessione Postgres diretta, la stringa deve essere quella del **Transaction pooler** (Supabase → Connect → *Transaction pooler*, porta **6543**) e il client `postgres` va creato con `prepare: false`: le funzioni serverless aprono molte connessioni brevi e il pooler in modalità transazione non supporta i prepared statement. La stringa "Session pooler" (porta 5432) che usi in locale lì esaurirebbe le connessioni.

## 4. Redeploy e Cron Jobs

1. Dopo aver salvato le variabili fai un **Redeploy** della produzione: le variabili valgono solo per i deploy successivi.
2. **Vercel → progetto → Settings → Cron Jobs**. Devono comparire due righe, attive:

   | Path | Schedule (UTC) | Significato |
   |---|---|---|
   | `/api/cron/daily` | `30 5 * * *` | 07:30 a Roma con l'ora legale |
   | `/api/cron/daily/winter` | `30 6 * * *` | 07:30 a Roma con l'ora solare |

   Sono lo stesso job: Vercel pianifica in UTC e non conosce l'ora legale, quindi viene chiamato due volte e lavora solo quando a Roma sono le 7. L'altra chiamata risponde `{"skipped": "it is 6 in Rome…"}` ed è normale.

   Sul piano **Hobby** Vercel non garantisce il minuto: il job parte in un momento qualsiasi dell'ora indicata (fra le 07:00 e le 07:59 di Roma).

3. Il job giornaliero fa: notifiche di scadenza (issue aperte con scadenza oggi o domani), riepiloghi giornalieri a chi li ha scelti, **backup settimanale il lunedì**, un passaggio della coda email. Interroga il database ogni giorno: **il progetto Supabase gratuito non va più in pausa** per inattività.

## 5. La coda email ogni 2 minuti — da decidere

Le email singole (menzione, assegnazione, commento, cambio di stato) partono 2 minuti dopo la notifica, e solo se nel frattempo non è stata letta. Serve quindi qualcosa che chiami `/api/cron/email` ogni 2 minuti.

**Sul piano Hobby di Vercel i cron possono girare al massimo una volta al giorno, e un'espressione più frequente in `vercel.json` fa fallire il deploy.** Per questo `vercel.json` contiene solo il job giornaliero, e la chiamata ogni 2 minuti si attiva con una delle due strade qui sotto. Finché non ne scegli una, le email partono comunque **una volta al giorno**, con il job delle 07:30 (le notifiche di scadenza subito, le altre se ancora non lette).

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

Questa configurazione vive nel database, non nelle migrazioni del repo: contiene un indirizzo e un segreto che cambiano fra ambienti.

### Strada B — Vercel Pro

Se il progetto è (o passa) al piano Pro, aggiungi una riga a `vercel.json` e fai deploy:

```json
{ "path": "/api/cron/email", "schedule": "*/2 * * * *" }
```

Su Hobby questa riga **blocca il deploy** con l'errore "Hobby accounts are limited to daily cron jobs": non aggiungerla senza aver verificato il piano.

### Non servono entrambe

Se per errore fossero attive tutte e due non succede nulla di male: la coda ha un lock nel database e una notifica non viene mai inviata due volte.

## 6. Prova

Sostituisci `<app>` con l'indirizzo dell'app e `<segreto>` con `CRON_SECRET`.

**Coda email.** Fatti menzionare da un collega in un commento, **non aprire la campanella**, aspetta 2 minuti, poi:

```bash
curl -s -H "Authorization: Bearer <segreto>" https://<app>/api/cron/email
```

Risposta attesa: `{"status":"ok","candidates":1,"due":1,"claimed":1,"sent":1,"failed":0,"errors":[]}` e l'email in arrivo. Una seconda chiamata risponde con tutti zeri: l'email non riparte.

| Risposta | Significato |
|---|---|
| `401 unauthorized` | Segreto sbagliato, mancante su Vercel, o più corto di 16 caratteri. Dopo averlo impostato serve un redeploy. |
| `"status":"disabled","reason":"no_api_key"` | Manca `RESEND_API_KEY` (o manca il redeploy). |
| `candidates` > 0 ma `due` = 0 | Il destinatario ha spento quel tipo di email nelle preferenze. |
| `candidates` = 0 | La notifica è stata letta, ha meno di 2 minuti o più di 48 ore. |
| `failed` > 0 con un messaggio in `errors` | Resend ha rifiutato: di solito mittente non verificato, o destinatario non ammesso con `resend.dev`. |
| `500` con `Missing environment variable SUPABASE_SERVICE_ROLE_KEY` | Manca la variabile, o manca il redeploy. |

**Job giornaliero**, senza aspettare le 07:30, con backup incluso:

```bash
curl -s -H "Authorization: Bearer <segreto>" "https://<app>/api/cron/daily?force=1&backup=1"
```

Risposta attesa: un oggetto con `dueSoon`, `digest`, `backup`, `emailQueue`, tutti con `"ok":true`. In `backup.files` c'è il file appena scritto. `force=1` è per le prove: rimanda anche i riepiloghi a chi li ha attivi.

**Backup.** Supabase → **Storage → bucket `backups`** (privato): `ntr-biosensors/<data>.json`. Il lunedì se ne aggiunge uno, si conservano gli ultimi 8. Per ripristinare un dato si scarica il file dal dashboard: l'app non offre (ancora) un ripristino automatico. Gli allegati non sono dentro il file, restano nel bucket `attachments`.

**Riepilogo giornaliero.** Impostazioni → Profilo → Notifiche → "Riepilogo giornaliero: Ogni giorno alle 07:30". Lascia qualche notifica non letta e lancia il job con `force=1`: arriva un'email con l'elenco. Senza notifiche non lette non arriva niente.

## 7. Leggere i log di una corsa

- **Vercel → progetto → Logs**, filtra per percorso `/api/cron`. Ogni corsa è una richiesta `GET` con user agent `vercel-cron/1.0`; lo stato HTTP dice subito com'è andata (200 riuscita o saltata, 401 segreto, 500 almeno un passo fallito). Le route scrivono nel log solo in caso di errore, con il prefisso `[cron/email]` o `[cron/daily]` e il report completo.
- **Vercel → Settings → Cron Jobs → View Logs** accanto a ciascun job mostra le sue ultime esecuzioni.
- **Report del job giornaliero**: Supabase → Storage → `backups` → `runs/daily-<data>.json`. Contiene il risultato dell'ultima corsa di quel giorno, passo per passo. Lo stesso file è il segnaposto che impedisce una seconda corsa nella stessa giornata.
- **Chiamate da `pg_cron`** (strada A): la tabella `net._http_response` (query al punto 5) e `cron.job_run_details`.
- **Resend → Emails**: ogni email inviata, con lo stato di consegna (delivered, bounced) e il contenuto.

## 8. Limiti da conoscere

- Senza la strada A o B del punto 5 le email arrivano una volta al giorno.
- Un'email che Resend rifiuta per un singolo destinatario non viene ritentata; se fallisce l'intera chiamata (rete, limite di frequenza) viene ritentata al passaggio successivo.
- Dopo 48 ore in coda una notifica non genera più email (resta in campanella).
- Il job giornaliero su Hobby parte fra le 07:00 e le 07:59, non alle 07:30 esatte.
- Le preferenze riguardano solo le email: in campanella le notifiche arrivano sempre.
