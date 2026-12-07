# UI design: AI Research Assistant

## 1. Who opens this and what they need

| Visitor | How they arrive | Time they'll give it | What they must see |
|---|---|---|---|
| **Recruiter / hiring manager** | Link on a resume or LinkedIn, often on a phone | 30–90 seconds | What the project is, that it really works, and which skills it shows. A one-click demo with no signup. |
| **Engineer reviewing the project** | GitHub README → live demo | 3–10 minutes | How it's built: agent steps, retrieval scores, SQL, latency. Links to the code and API docs. |
| **Actual user** | Comes back to the app | Open-ended | Upload files, ask questions, trust the answers through citations, manage chats. |

### Problems with the current UI, seen from those visitors
1. **Sign-in comes first.** A recruiter's first screen is a login card that doesn't explain what the project is.
2. **A sleeping server looks broken.** The free Hugging Face Space takes about a minute to wake up, and during that time the app just shows errors.
3. **There are six tabs of equal weight** (Documents, Search, Research Assistant, SQL, Analytics, Compare). Nothing says where to start, and "Compare" duplicates chat.
4. **The interesting engineering is hidden.** Agent traces, scores and timings are inside collapsed `<details>` blocks under each answer.
5. **The app opens on the Documents tab.** Guests already have sample data, but their first screen is an upload form.
6. **Limits aren't explained.** A 429 shows as a red error, not as "you've used your 25 questions; add your own key".
7. **Code structure:** `App.jsx` holds all state and passes it down through props. Components mix data loading with display. There are no shared UI primitives such as buttons, toasts and skeletons, so each component styles its own.

## 2. Information architecture

```
/                 Landing (public). Explains the project. "Try live demo" button.
/#/app/chat       Research chat (default after sign-in)   ← main experience
/#/app/knowledge  Documents and datasets: upload, preview, delete
/#/app/explore    Search | SQL, as two sub-tabs of one tool area
/#/app/insights   Your usage: latency, agent breakdown, recent queries
/#/about          How it's built: architecture, metrics, stack, links (public)
```

- The six tabs become **four sections**. Compare becomes a **mode toggle in chat** ("Compare documents"), because it's the same pipeline. Search and SQL go together under **Explore**, since both query data directly without the LLM.
- **Hash routing**, so the back button and deep links work on Cloudflare Pages with no server rewrites. No new dependency is needed; it's a small `useHashRoute` hook.

## 3. Key screens

### 3.1 Landing (`/`): what a recruiter sees first
```
┌────────────────────────────────────────────────────────────────────┐
│  ◆ AI Research Assistant                     GitHub  API docs  About│
├────────────────────────────────────────────────────────────────────┤
│   Ask questions across your documents and data.                     │
│   Multi-agent RAG with cited answers, SQL over your datasets,       │
│   and answers that stream as they're generated.                     │
│                                                                    │
│   [ ▶ Try the live demo ]   no signup · sample data included        │
│   Sign in · Create account                                          │
│                                                                    │
│   ┌──────── animated preview (static loop, no API calls) ────────┐ │
│   │ Q: Compare pgvector and ChromaDB                              │ │
│   │ ● Planner 12ms → ● Retriever 61ms → ● Synthesizer → ✓ Verified│ │
│   │ A: | | pgvector | ChromaDB | … [Source: vector_databases.txt] │ │
│   └───────────────────────────────────────────────────────────────┘ │
├────────────────────────────────────────────────────────────────────┤
│  How it works:  Planner → Retriever / SQL / Web → Synthesizer → Verifier │
├────────────────────────────────────────────────────────────────────┤
│  1.00 Hit@1        71 tests        50 users, 0 errors   ₹0 hosting   │
│  hybrid retrieval  CI on every PR  Locust load test     HF + Neon + CF│
├────────────────────────────────────────────────────────────────────┤
│  FastAPI · LangGraph · Postgres/pgvector · React · Gemini · Docker  │
└────────────────────────────────────────────────────────────────────┘
```
- **One main action.** "Try the live demo" calls the guest endpoint and lands in chat with a suggested question ready.
- The metric numbers come from one file (`src/content/projectFacts.js`), so they stay honest and easy to update. Each metric shows its source, such as "24 labelled questions", on hover.
- The page loads without the API, so it's instant even while the server sleeps. In the background it **pings `/api/health` to start waking the Space**, so by the time someone clicks, it's often ready.

### 3.2 Waking-up state (cold start)
```
        ◐  Waking up the demo server…   0:23
        Free hosting sleeps when idle. This takes up to a minute.
        ▓▓▓▓▓▓▓▓▓░░░░░░░  (indeterminate)
        Meanwhile: read how it's built →
```
- It polls `/api/ready` every 3 seconds and continues on its own once the server is ready.
- After 120 seconds it shows a retry button and a link to the GitHub README.

### 3.3 Chat (`/#/app/chat`): the core screen
```
┌──────────┬─────────────────────────────────────────┬──────────────────────┐
│ ◆ ARA    │  Research chat         [Compare docs ○] │  INSPECTOR           │
│          │                        [Web search  ○]  │  for selected answer │
│ Chat   ● │  ┌───────────────────────────────────┐  │                      │
│ Knowledge│  │ You: Compare pgvector and Chroma  │  │ Pipeline   1.24 s    │
│ Explore  │  └───────────────────────────────────┘  │ Planner    ▇ 12ms    │
│ Insights │  ┌───────────────────────────────────┐  │ Retriever  ▇▇ 61ms   │
│          │  │ ● Planner ✓ ● Retriever ✓ ● Synth…│  │ Synthesizer▇▇▇▇ 1.1s │
│ CHATS    │  │ | Aspect | pgvector | ChromaDB |  │  │ Verifier   ▏ 1ms     │
│ + New    │  │ …answer streams here… [1] [2]     │  │                      │
│ ▸ pgvec… │  │ 👍 copy · Inspect →               │  │ Sources (5)          │
│ ▸ SQL …  │  └───────────────────────────────────┘  │ [1] vector_db… 87%   │
│          │                                         │     "pgvector is a…" │
│ ──────── │  Try: ▸ What is HNSW?  ▸ Top 3 models…  │ [2] rag_overv… 71%   │
│ Guest ·  │  ┌───────────────────────────────────┐  │                      │
│ 7/25 today  │ Ask about your documents…     ➤   │  │ Query rewrite        │
│ Save →   │  └───────────────────────────────────┘  │ SQL (if any)         │
└──────────┴─────────────────────────────────────────┴──────────────────────┘
```
- **Inspector panel (right).** This is where the engineering shows. For the selected answer it displays:
  - An **agent timeline** with a bar per step, sized by milliseconds.
  - **Sources** with similarity and rerank scores.
  - The rewritten standalone query, the intent, and the generated SQL with its result table.

  During streaming it fills in live. On screens under 1200 px it becomes a slide-over opened with "Inspect →".
- **Numbered citations.** `[Source: x.txt (Chunk 3)]` is rendered as a small `[1]` chip. Clicking it highlights that source in the inspector.
- **Live step chips** ("● Planner ✓ ● Retriever ✓ ● Synthesizing…") replace the generic spinner, so the multi-agent behaviour is visible even before the answer text arrives.
- **Suggested questions** are generated from the user's real document and dataset names. Clicking one sends it at once instead of only filling the input.
- **Mode toggles** sit in the chat header and replace the Compare tab. A rarely used "Single-pass RAG" option goes into a small settings popover.
- **The quota meter** lives in the sidebar footer ("7/25 today"). When it reaches the limit, the input is replaced by a card: "Daily demo limit reached. Add your own free Gemini key (30 s) or come back tomorrow."

### 3.4 Knowledge (`/#/app/knowledge`)
- One drop zone accepts PDF, DOCX, TXT, CSV and SQLite, and states the limits: "5 MB per file · 10 documents".
- Files are previewed before indexing (this already exists), with a per-file status: indexed, replaced, duplicate, or error.
- The library shows a **Documents** list (name, type, chunk count, size, date) and a **Datasets** list (table name, rows, columns). Each row has a "Ask about this" shortcut into chat and an "Open in SQL" shortcut into Explore.
- Sample files carry a "Sample" badge, so users know they can delete them.

### 3.5 Explore (`/#/app/explore`)
- The **Search** sub-tab keeps today's features:
  - Hybrid, semantic and keyword modes, with a short "what is this?" hint for each.
  - Document filter, similarity threshold, and highlighted matched terms.

  New: each result shows a score breakdown bar (semantic vs keyword).
- The **SQL** sub-tab keeps the schema browser on the left, with an editor and a natural-language input on the right, and the results table with CSV export. New: clicking a table inserts `SELECT * FROM … LIMIT 20`, and a read-only badge explains the sandbox.

### 3.6 Insights (`/#/app/insights`)
- KPI cards for questions asked, average latency and p95 latency, for this workspace.
- A per-agent latency bar chart (SVG, no chart library) and a recent-queries table that links back to each chat.
- A footer link: "How these are measured → About".

### 3.7 About (`/#/about`): for the engineer
- The architecture diagram as static SVG, made from the mermaid source in `docs/ARCHITECTURE.md`.
- The decisions list: why pgvector, the SQL sandbox, token rotation and limits stored in Postgres, each in one line with a link to the doc.
- An evaluation table and load-test summary, with honest numbers and their caveats.
- Links to the GitHub repo, the API docs (`/api/docs`) and the deployment guide.

## 4. Cross-cutting UX states

| State | Treatment |
|---|---|
| Loading lists | Skeleton rows, not spinners |
| Empty workspace | Card with "Load sample documents" (re-seed) and the upload button |
| Errors | Toasts at the bottom right that include the `X-Request-ID` (copyable), not raw red banners |
| 401 after refresh fails | Back to the landing page with "Session expired" |
| 429 quota | The quota card described in 3.3 |
| Guest expiry | Thin banner when under 12 h remain: "Guest workspace expires in 9 h · Save it" |
| Mobile (<768 px) | Sidebar becomes a bottom nav with 4 icons. The inspector becomes a full-screen sheet. |
| Accessibility | Focus rings, `aria-live="polite"` on streaming text, keyboard shortcuts (`/` focuses the input, `Esc` closes panels), WCAG AA contrast in both themes |

## 5. Visual language
- Keep the current dark and light tokens in `theme.css`. They already work.
- Add a spacing scale (4/8/12/16/24/32), a type scale (12/13/14/16/20/28/40) and one radius (10 px).
- **One accent colour (indigo) for actions.** Status colours are used only for status: green done, amber running or guest, red error.
- Monospace (JetBrains Mono) for SQL, scores and milliseconds, which makes the engineering details read as data.
- Motion stays small: 150 ms fades, and step chips pulse while running. All of it is off under `prefers-reduced-motion`.

## 6. Frontend architecture

```
frontend/src/
  main.jsx
  app/
    App.jsx               route switch + providers
    routes.js             useHashRoute()
    AppShell.jsx          sidebar/bottom-nav + header + outlet
  api/
    client.js             (existing) fetch, auth refresh, SSE
  state/
    AuthContext.jsx       user, tokens, sign-in/out, guest
    WorkspaceContext.jsx  documents, datasets, sessions, quota (useReducer)
    ToastContext.jsx
  hooks/
    useServerStatus.js    health/ready polling, cold-start detection
    useChat.js            session messages, streaming state machine
    useAsync.js           loading/error wrapper for one-off calls
  features/
    landing/  LandingPage, HeroPreview, MetricsStrip, WakeUpScreen
    auth/     AuthDialog (sign-in / register), AccountMenu
    chat/     ChatPage, MessageList, Message, Composer, Suggestions,
              Inspector, AgentTimeline, CitationChip, QuotaCard
    knowledge/ KnowledgePage, Dropzone, DocumentTable, DatasetTable
    explore/  ExplorePage, SearchPanel, SqlPanel, SchemaTree
    insights/ InsightsPage, LatencyBars
    about/    AboutPage, ArchitectureDiagram
  ui/                     Button, Card, Badge, Tabs, Toggle, Skeleton,
                          EmptyState, Dialog, Sheet, Toast, Icon
  content/
    projectFacts.js       metrics, stack, links (single source of truth)
  styles/
    theme.css  tokens.css  base.css  (component CSS next to components)
```

### Design rules
- **State has an owner.** Auth and workspace data live in contexts. Page-specific state (search form, SQL editor) stays local to that page. `App.jsx` no longer passes state down through props.
- **Chat streaming is a small state machine** in `useChat`: `idle → planning → retrieving → generating → done | error`, driven by SSE `step`, `token` and `final` events. The UI reads `status` and `steps` instead of guessing.
- **Optimistic updates** for deleting sessions and documents, with a rollback toast if the request fails.
- **Code-split pages.** Landing and About load without the chat and markdown bundle (`React.lazy`), which keeps the first screen fast on phones.
- **Dependencies:** no new runtime libraries. React 19, lucide-react and react-markdown are enough. Routing, charts and the diagram are small hand-written pieces.
- **Backend:** no API changes. Everything the new screens show is already returned by the API.

## 7. Delivery order
1. The `ui/` primitives, tokens, routing, contexts and app shell, with existing pages moved into it unchanged.
2. Landing, wake-up screen and About.
3. Chat redesign: inspector, timeline, citation chips, suggestions, quota card.
4. Knowledge and Explore, merged and cleaned up.
5. Insights, mobile layout, accessibility pass, empty and error states.

## Open questions
- Which GitHub URL, and your name or LinkedIn link, should appear on the landing page and About? The links are hidden until these are set.
- Should the landing page include a short "Built by …" line with your name?
