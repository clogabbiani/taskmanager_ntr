# ADR-005 — Implementazione della Timeline (Gantt)

Data: 2026-11-30 · Stato: accettata · Milestone: M2 (PR 1)

## Contesto

La Timeline è il requisito primario del team (CLAUDE.md §5.2) e il rischio tecnico maggiore della Fase 1 (§9).
Requisiti da soddisfare (§5.2, §6.3, `docs/PROMPT_M2.md` PR 1):

1. righe raggruppate per epic, gruppi espandibili;
2. barra da `start_date` a `due_date`, riempimento proporzionale a `progress`, colore per `risk`;
3. drag per spostare, resize per cambiare le date;
4. zoom giorno / settimana / mese / trimestre, linea "oggi";
5. sezione "Non pianificate" in coda, con issue trascinabili sulla timeline;
6. 200+ righe senza scatti;
7. frecce per i link `blocks`;
8. licenza compatibile, niente librerie commerciali (§1);
9. integrazione con il resto dell'app: barra filtri di M1, update ottimistico TanStack Query con rollback, pannello dettaglio, stringhe in `it.ts`, tema chiaro/scuro shadcn.

## Opzioni valutate (dati npm al 2026-11-30)

| | `frappe-gantt` 1.2.2 | `gantt-task-react` 0.3.9 | `@svar-ui/react-gantt` 2.8.3 | SVG + React in casa |
|---|---|---|---|---|
| Licenza | MIT | MIT | MIT (core); funzioni PRO a pagamento | — |
| Manutenzione | attiva (feb 2026) | ferma dal luglio 2022, peer `react ^18` | attiva (nov 2026), React 19 | nostra |
| Gruppi per epic espandibili | no | sì (`project`) | gerarchia sì; *task grouping* è PRO | sì |
| Barra, progress, drag, resize | sì | sì | sì | sì |
| Colore per rischio | classe CSS per task | colori per task | template/CSS | sì |
| Zoom giorno/settimana/mese/trimestre | viste custom | manca il trimestre | scale configurabili | sì |
| Linea "oggi" | sì | sì | *vertical markers* è PRO | sì |
| "Non pianificate" trascinabili | no | no | *unscheduled tasks* è PRO | sì |
| 200+ righe | nessuna virtualizzazione | nessuna virtualizzazione | virtualizzata | virtualizzata (`@tanstack/react-virtual`, già in uso) |
| Frecce `blocks` | sì | sì | sì | sì |
| Integrazione (§9 sopra) | vanilla JS, DOM proprio, stato proprio | stato controllato, ma CSS proprio | store proprio, UI kit proprio (17 dipendenze `@svar-ui/*`, ~1,2 MB) | nativa |

- **frappe-gantt**: non è React, non raggruppa e non virtualizza; andrebbe avvolto e gli mancherebbero i requisiti 1, 5 e 6.
- **gantt-task-react**: abbandonata, non dichiara React 19, senza virtualizzazione e senza trimestre.
- **SVAR React Gantt**: l'unica che regge prestazioni e interazioni, ma l'edizione libera non copre la linea "oggi" né le issue non pianificate (PRO, commerciale: escluso da §1) e porta un secondo UI kit con tema e store propri, in contrasto con "nessuna altra component library" e con il flusso ottimistico di M1.

## Decisione

**Timeline costruita in casa, SVG + React**, senza nuove dipendenze:

- `src/features/timeline/geometry.ts`: funzioni pure (giorno ↔ x, snap al giorno, intervallo visibile, intestazioni, drag/resize). Le date sono numeri di giorno UTC, quindi niente errori di fuso o ora legale.
- `src/features/timeline/rows.ts`: funzione pura che trasforma le issue filtrate in righe (gruppi epic, issue, sezione "Non pianificate").
- `timeline-view.tsx`: un solo contenitore con scroll; colonna dei titoli a sinistra `sticky`, a destra un `<svg>` con griglia, barre, linea "oggi" e frecce `blocks`. Virtualizzazione verticale con `@tanstack/react-virtual`: si disegnano solo le righe visibili (più overscan) e solo le tacche dell'intervallo orizzontale visibile.
- Drag e resize con pointer events e `setPointerCapture`; durante il gesto cambia solo lo stato di anteprima della barra trascinata. Al rilascio: `useUpdateIssue` di M1 (update ottimistico, rollback e toast in caso di errore).
- Lo zoom ricalcola le x dalla scala (px per giorno) invece di applicare un `transform: scale()` all'SVG: con la scala CSS testo, raggi e maniglie si deformerebbero. Le righe usano `transform: translate()` per la posizione.

## Conseguenze

- Le frecce `blocks` entrano già in M2 (erano "se la libreria lo permette").
- Tutto il codice è nostro: ~700 righe fra geometria, righe e vista, coperte da test unitari sulla parte pura.
- Non c'è auto-scheduling, percorso critico o baseline: fuori scopo in Fase 1.
- Su mobile (< 768px) la Timeline è in sola lettura con zoom bloccato a settimana (§6.2).
- Limite noto: durante il drag non c'è auto-scroll ai bordi; l'intervallo ha un margine prima e dopo le date estreme e si ricalcola dopo ogni salvataggio. Annotato in STATUS.md → Idee.

Se in futuro servissero auto-scheduling o risorse, la scelta da rivalutare è SVAR PRO (commerciale): richiederebbe una nuova ADR e una deroga a §1.
