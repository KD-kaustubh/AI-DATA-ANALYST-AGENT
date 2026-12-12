# Web UI for AI Data Analyst — design

Date: 2026-12-11. Status: draft for approval.

## Intent

The project works, but its only face is a default Streamlit page. The owner
wants a frontend that looks like a current AI data-analyst product (Julius,
Hex, Databricks Genie, ChatGPT data analysis), so that anyone opening the
live app or the repo is impressed, and so the project's real strength — every
number is computed by pandas and checked — is visible on screen instead of
buried in an expander.

Audience: recruiters and interviewers clicking the live link, and the owner
demoing it. They arrive with no dataset, so the first screen must work with
one click.

## Goals

1. A React frontend in `web/` that talks to the existing FastAPI backend.
2. All five ideas from the UI research:
   1. **Data panel from the profile**: one row per column with type, a
      missing-values bar and unique count, plus preview rows. Suggested
      questions written from the real column names.
   2. **Live steps that collapse when done**: each tool call appears while
      the agent works, then folds into "How I got this · N steps"; opening a
      step shows its arguments and result rows.
   3. **Figures traced to their source**: each verified figure in the answer
      links to the step whose result contains it.
   4. **Grounding as a visible verdict**: a "Figures verified" or
      "N figures not found" pill; flagged numbers marked in the text.
   5. **Chart card**: PNG chart with "View as table", enlarge and download;
      2–3 follow-up chips under each answer.
3. Light and dark themes, works at 375 px, WCAG AA, keyboard usable.
4. End-to-end tests (Playwright) against a mocked API and one live run
   against the real backend with AI Pipe.
5. Deployable on Render as a static site next to the existing services.

## Non-goals

- Replacing Streamlit. It stays as-is and keeps working (fallback/demo).
- Accounts, saved history across reloads, database persistence. The backend
  store is in-memory; the frontend keeps state in memory for the tab only.
- Editing data, joins, multiple datasets in one question.
- Any new LLM call (e.g. LLM-written follow-up suggestions) — it would cost
  tokens and invite 429s.

## Anti-goals (failure even if it works)

- Looks like a template: centred hero prompt with a sparkle icon, generic
  "Summarize the data" chips, identical soft-shadow cards everywhere.
- Fake progress: animated "thinking" steps that are not real tool calls.
- A UI that hides when a figure could not be verified.

## Constraints

- Backend: FastAPI, sync agent loop (`answer_question`), in-memory store,
  CORS already configured via `CORS_ORIGINS`.
- Existing API contract must not break: Streamlit (`api_client.py`) and the
  412 tests keep passing. New behaviour is additive.
- Secrets never reach the browser; the frontend only knows the API URL.
- Owner's UI rules: Lucide icons, `motion` package, no emoji icons,
  reduced-motion respected, 44 px targets, one bold element per screen.

## Approaches

| | Approach | Trade-off |
| --- | --- | --- |
| **A (picked)** | New React + Vite + TypeScript app in `web/`, calling the existing API | Full control of layout and the five ideas; costs more code and a third Render service (free static site) |
| B | Restyle Streamlit with a theme file and CSS | Cheap, no deploy change; still looks like Streamlit, steps/figure marks only approximated |

The owner picked A.

## Backend changes (additive)

1. **Preview rows (owner's decision)** — only the upload response
   (`POST /api/datasets`) carries `preview: list[dict]`, the first 10 rows,
   JSON-safe via existing `to_python`, via a new `UploadResponse`
   (`DatasetSummary` + `preview`). `GET /api/datasets/{id}` stays row-free;
   `test_the_upload_response_carries_no_rows` is narrowed to assert that
   for the GET route, and a new test asserts the upload preview is capped
   at 10 rows.
2. **Rows per step** — `StepInfo.rows: list[dict]` (already capped by
   `MAX_EVIDENCE_ROWS = 50`), so a step can be opened and a chart can be
   shown as a table.
3. **Figure sources** — `GroundingInfo.sources: dict[str, list[int]]`,
   mapping each verified figure (as written) to the step numbers whose
   results contain it. Computed in `grounding.py` with the same number
   matching it already uses.
4. **Streaming endpoint** — `POST /api/sessions/{id}/questions/stream` (next to the existing `/questions` route) returning
   `text/event-stream`:
   - `event: step` — `StepInfo` JSON, sent as each tool call finishes;
   - `event: answer` — the full `AnswerResponse`;
   - `event: error` — `ErrorResponse`.
   Implemented by adding an optional `on_step` callback to
   `answer_question` / `Conversation.ask`, running the sync loop in a
   worker thread and relaying through a queue. The existing non-streaming
   route stays.
5. CORS default origins gain `http://localhost:5173` (Vite dev); local `.env` does not set `CORS_ORIGINS`, so the default applies. Column kinds shown are the backend's `numeric`, `categorical`, `date`.

## Frontend

Stack: React 19, Vite, TypeScript, Tailwind CSS v4, `lucide-react`,
`motion`. No component kit; at most one copied Magic UI piece (number
ticker for the row count after upload). Fonts self-hosted via
`@fontsource`.

### Screens and layout

```text
desktop ≥1100px
┌────────┬──────────────────────────────────┬─────────────────────┐
│ rail   │ sales.csv · 1,200 rows · 9 cols  │ Data  Preview  Chart│
│ + New  │                                  │ ─────────────────── │
│ files  │  You: average revenue by region? │ region   categ ▮▯ 0 │
│  sales │                                  │ revenue  num   ▮▮ 3 │
│  hr    │  The West region leads with      │ date     date  ▮▮ 0 │
│        │  [48,210] average revenue…       │ …                   │
│ theme  │  (✓ 4 figures verified)          │                     │
│        │  ┌ chart card ───────────────┐   │                     │
│        │  └ View as table · Enlarge ──┘   │                     │
│        │  ▸ How I got this · 2 steps      │                     │
│        │  [Chart this] [Lowest region?]   │                     │
│        │ ┌──────────────────────────────┐ │                     │
│        │ │ Ask about sales.csv…      ⏎  │ │                     │
└────────┴──────────────────────────────────┴─────────────────────┘
mobile 375px: rail → top bar with dataset switcher; data panel → bottom
sheet opened from a "Data" button.
```

- **No dataset yet**: upload drop zone (CSV/XLSX, 10 MB) and "Use sample
  sales data" button that uploads a bundled synthetic CSV
  (`web/public/sample-sales.csv`, ~1,000 rows with date, region, product,
  units, revenue, discount). The current 6-row `data/test_data.csv` is too
  small to demo charts.
- **Dataset loaded, no questions**: header with name and counts (row count
  ticks up once), data panel open, 4 suggested questions built from column
  types (e.g. "Average {numeric} by {categorical}", "Plot {numeric} over
  {datetime}", "Distribution of {numeric}", "Which {categorical} has the
  most rows?").
- **Asking**: user bubble, then a live step list ("Running group_aggregate
  · revenue by region") from stream events, then the answer replaces it.
- **Answer block**: text with figure marks; verdict pill; chart card if
  any; collapsed "How I got this"; follow-up chips (templates not yet asked,
  plus "Chart this" when the last answer had a table but no chart).
- **Rail**: datasets uploaded in this tab; switching one switches its
  conversation. "New" opens upload. Theme toggle (system/light/dark).
- **Cold start and lost state (owner's decision)**: on load the app pings
  `/api/health`; while it waits it shows "Waking the analyst — the free
  server sleeps when idle, this can take up to a minute", with upload
  disabled. The tab keeps each uploaded `File` in memory. If a question or
  session call returns 404 with code `not_found` (server
  restarted), the app re-uploads the kept file, opens a new session, tells
  the user "The server restarted, so I reloaded your file. Earlier chat
  context was reset.", and retries the question once.
- **Errors**: inline, in plain words with what to do (e.g. 429 → "The model
  provider is rate-limiting. Wait a minute and ask again.").

### Design plan

Subject: an analyst whose numbers are audited. Vernacular borrowed from
auditing: ink, tick marks, a highlighter over checked figures, a red mark on
the ones that don't reconcile.

Palette (light / dark):

| Name | Light | Dark | Role |
| --- | --- | --- | --- |
| Paper | `#F3F5F4` | `#0F141B` | page |
| Sheet | `#FFFFFF` | `#161D27` | panels, answer surface |
| Ink | `#16223A` | `#E4E9F1` | text, primary button |
| Graphite | `#5A6473` | `#9AA5B5` | secondary text |
| Rule | `#DDE2E0` | `#263041` | borders |
| Tick green | `#0A7257` | `#45C99B` | verified |
| Highlighter | `#D8F2E6` | `#1C3B31` | verified figure background |
| Correction | `#B4321F` | `#FF8B73` | flagged figures, errors |

Contrast of every text pair to be checked to ≥4.5:1 in both themes.

Type: **Instrument Sans** for all UI and body text (tabular figures on for
numbers); **IBM Plex Mono** only for real code: tool names and arguments in
steps. Scale 13 / 15 / 17 / 22 / 30, body 15 px desktop, 16 px mobile.

The one memorable element: **audited figures**. Every verified number in
an answer sits on a highlighter swipe in tick green and, on hover/focus,
shows "From step 2 · group_aggregate" and highlights that step. Flagged
numbers get a red wavy underline and the pill says how many. Everything
else is quiet: flat surfaces, one radius per level (panels 10 px, chips
full), borders over shadows.

Motion: steps slide in as they arrive (transform/opacity, 180 ms); "How I
got this" opens with a height-free scale/opacity reveal; row-count ticker
on upload. Nothing else animates. `prefers-reduced-motion` shows final
states instantly.

Rejected suggestions from the design tool: navy + bright blue + green SaaS
palette and Outfit/Work Sans (generic SaaS default, says nothing about
auditing); "hero + features + CTA" pattern (that is a landing page, this is
an app).

## Testing

- **Backend (pytest)**: preview rows, step rows, figure sources, the
  `on_step` callback order, and the SSE route (event sequence, error event,
  unknown session) with a fake LLM client.
- **Frontend unit (Vitest)**: SSE parser, figure marking of answer text,
  suggestion templates, API error mapping.
- **E2E (Playwright, Chromium)**:
  - mocked API: upload sample, suggested question, live steps, verified
    pill, flagged figure, chart card + view as table, follow-up chip, theme
    toggle, 375 px layout, keyboard-only path;
  - live: real backend + AI Pipe, sample data, three questions including a
    chart and a follow-up (run locally, not in the default test command).
- Screenshots in light, dark and mobile, reviewed before calling it done;
  `/impeccable audit` on the result.

## Deployment

`render.yaml` gains a static site `ai-data-analyst-web`
(`cd web && npm ci && npm run build`, publish `web/dist`) with
`VITE_API_URL`. The API's `CORS_ORIGINS` must include the static site URL
(owner sets it in the dashboard). Streamlit service unchanged.

## Phase 2 — presentation pass (after the UI is approved)

README hero screenshot and short demo GIF of the new UI, an architecture
diagram (diagram-design), updated test counts, and the handoff doc addendum.

## Left to the builder

Component structure, state management (plain React state/context is
enough), exact copy, sample-data generator, chip templates' wording.
