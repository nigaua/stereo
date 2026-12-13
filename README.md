# SetRoute — NIBIRU Festival

**Real-Time Hybrid Spatio-Temporal Festival Routing, Bounded Augmenting-Chain Redistribution & Multi-Turn Gemini 3.8 Flash Agent**

SetRoute turns complex live festival capacity scheduling into an effortless mobile experience for **NIBIRU Festival** (`16:00 – 03:00`, 3 stages, 14 live venues on an interactive Three.js 3D coastal festival map). Fans simply state how many friends they are with and what they want to catch or grab between concerts — SetRoute verifies every walk time, queue wait, `T - 3m` check-in cutoff, and pre-concert arrival buffer in the background, hands them a ready-to-scan pass or route on the 3D map, and delivers zero-jargon 1-tap **Acceptă / Refuză** notifications whenever a better or freed-up slot opens.

---

## Architecture Overview

### 1. Hybrid 14-Venue Spatio-Temporal Constraint Verifier (`src/core/solver/feasibility.ts`)
- **Time-Slotted Experiences (`BATCH_SESSION`, 5 venues across 4 `equivalenceGroup` topologies)**:
  - Twin interchangeable **Music Video Booth West** & **Music Video Booth East** (`video-booth`, cap `4`), **VR Laser Arena** (`vr-arena`, cap `6`), **Nibiru Giant Wheel** (`giant-wheel`, cap `12`), and **Custom Sneaker Bar** (`sneaker-custom`, cap `4`).
  - Discrete session timetables across `16:00 – 03:00` with strict check-in cutoffs ($t_{\text{cutoff}} = t_{\text{start}} - 3\text{ min}$), Euclidean ground walk times (`getWalkMinutes`), effective departure tracking (`boundOriginSet` stage & live end time), and protected onward concert arrival buffers ($t_{\text{show}} - B_g$).
- **Continuous-Flow Queues (`PARALLEL_STATIONS`, 9 venues across Food, Drinks, Toilets & Merch)**:
  - Live physical + virtual queue telemetry (`Smash Burger Lab`, `Taco Cartel`, `Tokyo Street Ramen`, bars, toilets, official drop store).
  - Evaluates all ordered pre-session / post-session partitions $(F_{\text{pre}}, F_{\text{post}})$ around slotted reservations to maximize bottleneck slack $\min(\sigma_{\text{cutoff}}, \sigma_{\text{concert}})$, and generates minimal **counterfactual relaxations** (exact buffer adjustment, faster same-category venue substitution, or equivalence-group standby) whenever a window is tight.

### 2. Bounded Augmenting-Chain Redistribution Solver (`src/core/solver/redistribution.ts`)
- **Tier 0 — Walk-In Priority & Atomic Group Bin-Packing**:
  - Physical walk-ins at the booth door take priority (`walkInSpotsTaken`) and strictly record **`0` false redistribution recoveries**.
  - Remaining seats match waiting standby groups via an exact 0/1 knapsack that **never splits a friend group** (e.g., packing two 2-person crews into 4 seats while rejecting a 5-person crew cleanly with larger-venue alternatives).
- **Tier 1 — Cycle-Free `1..3`-Hop Relocation Graph Search**:
  - When direct standby crews cannot use a freed slot (e.g., an earlier `19:20` West Booth opens while a 4-person Side Stage crew finishes an artist at `19:30`), the solver searches cycle-free `1 <= k <= 3` hop augmenting chains across equivalent booths/slots where every relocating crew satisfies full spatio-temporal feasibility and gains strictly positive utility ($\Delta U > 0$: earlier entry or improved concert/walk margin).
- **Atomic Multi-Party Consent Escrow & Live Stage-Delay Reconciliation**:
  - Holds participating passes inside a `SwapEscrow` (`CONFIRMED` original pass stays valid and untouched until all parties accept) and re-verifies all constraints at commit time. Live stage delays or concert time shifts on `/staff` automatically withdraw endangered pending escrows without losing anyone's existing reservation, emitting an inspectable `SolverDecisionTrace`.

### 3. Stateful Multi-Turn Gemini 3.8 Flash Tool-Calling Agent (`src/core/agent/`)
- Powered by the official `@google/genai` SDK (`model: 'gemini-3.8-flash'`) via the **Interactions API** (`client.interactions.create`) with per-crew `previous_interaction_id` continuity, deduplicated multi-round `function_call` $\rightarrow$ `function_result` execution, and terminal `completed`-state interaction persistence.
- **7 Verified Server-Side Solver Tools** (the LLM never guesses walk times, queue waits, or open seats):
  `get_festival_context`, `update_crew_plan`, `evaluate_itinerary_and_slots`, `book_session_or_join_standby`, `create_queue_route`, `respond_to_swap_offer`, and `focus_map_route`.
- **Resilient Pre-Key / Offline Deterministic Fallback**:
  - If `GEMINI_API_KEY` is not yet set or an upstream network error occurs, `runDeterministicFallbackPlanner` parses Romanian & English natural-language intents and executes the **exact same solver tool functions** so demos and automated tests run without interruption.

### 4. Atomic Optimistic CAS Persistence & Real-Time Sync (`src/core/repository/`, `api/`)
- Single pure reducer (`applyFestivalCommand`) shared across environments:
  - **Production (Vercel Serverless `fra1` + Upstash Redis)**: Atomic `MGET` + Lua `EVAL` Compare-And-Swap (`setroute:festival:v2` & monotonic `:ver` key) with automatic version-contention retries and adaptive 2s client polling.
  - **Local Dev / Preview (`viteLiveVenuesPlugin.ts`)**: Serialized transactional store with debounced `.cache/festival-state.json` persistence and instant Server-Sent Events (`GET /api/festival/stream`) + `BroadcastChannel` tab sync.

---

## Application Surfaces

| Route | Audience | Highlights |
|---|---|---|
| `/` · `/app` | **Festivalgoers (Mobile PWA)** | Live festival clock, shareable `NIB-XX` crew code switcher, unlocked `Lineup · Program · Hartă 3D` navigation, interactive Three.js 3D grounds with 14 venues & route tubes, conversational **Planificator Rapid** sheet with 1-tap map/ticket actions, QR pass drawer, and 1-tap **Acceptă / Refuză** slot & queue notifications. |
| `/staff` | **Festival & Venue Ops Console** | Annotated with **`Pentru demo:`** guidance under every manual demo control: festival clock jumps (`+5m`, `+15m`, `19:05`, `Wall-Clock`), live stage delays & concert shifts, `BATCH_SESSION` booking release / walk-in intake / QR pass check-in verifier (tracking booked size vs. actual verified headcount & blocking duplicate scans), `PARALLEL_STATIONS` queue steppers, `Re-Seed Live (19:05)` / `Cold Start (0 live)`, and live **Solver Decision Trace & Sponsor Attribution KPIs**. |
| `/qr` | **Entrance Projector / Demo Board** | Dual scannable QR codes for `/app` (Fan) and `/staff` (Ops Console) with editable LAN / tunnel base URL. |

---

## Setup & Environment Variables

1. Install dependencies:
   ```bash
   npm install
   ```
2. Create a local `.env.local` file in the project root (already protected by `.gitignore` — **never committed**):
   ```dotenv
   # Required for live Gemini 3.8 Flash Interactions API tool-calling
   # (Hot-detected automatically on the next /api/agent request — no dev server restart needed)
   GEMINI_API_KEY=your_gemini_api_key_here

   # Optional (Vercel / cross-instance Upstash Redis persistence; omit locally to use built-in SSE CAS store)
   UPSTASH_REDIS_REST_URL=
   UPSTASH_REDIS_REST_TOKEN=
   ```

---

## Commands

```bash
npm run dev        # Starts Vite + live /api/festival & /api/agent REST/SSE server on http://0.0.0.0:3000
npm test           # Runs Vitest suite (feasibility, 1..3-hop redistribution, check-in idempotency, Upstash CAS, Gemini agent & HTTP/SSE)
npm run typecheck  # Runs strict TypeScript project-reference checks (tsc -b --noEmit)
npm run build      # Typechecks and builds production bundle into dist/
npm run preview    # Serves production dist/ with live REST & SSE middleware
```

---

## Libraries, Datasets & AI Disclosure

- **Core Frameworks & Libraries**: React 19, TypeScript 5.8, Vite 6, Tailwind CSS v4, Three.js (`three` for procedural 3D festival grounds & route visualization), Motion (`motion`), `@google/genai` (`gemini-3.8-flash` Interactions API), `@upstash/redis` (Lua Compare-And-Swap persistence), `qrcode.react`, `lucide-react`, self-hosted `@fontsource` typography (`Bagel Fat One`, `Overpass`, `Overpass Mono`), and Vitest.
- **Datasets & Assets**: All NIBIRU Festival artist sets (`src/data/mockLineup.ts`), 14 venue coordinates/capacities/timetables (`src/data/mockVenues.ts`, `src/core/domain/seed.ts`), and 3D procedural stage/booth geometries are synthetic first-party festival data created specifically for SetRoute, paired with the project's custom SetRoute Road-Sticker brand mark (`public/brand/`).
- **Runtime & Development AI Usage**: Runtime natural-language itinerary planning uses Google `gemini-3.8-flash` strictly as a tool-orchestrating interface over deterministic TypeScript constraint-verification and redistribution solvers; AI coding assistance was used during software engineering, testing, and documentation.
