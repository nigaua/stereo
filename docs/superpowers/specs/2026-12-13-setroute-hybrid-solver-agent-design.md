# SetRoute Hybrid Spatio-Temporal Solver & Multi-Turn Gemini Agent — Design Specification

- **Date:** 2026-12-13
- **Project:** SetRoute — NIBIRU Festival (`stereo-hackstage`)
- **Status:** Draft for User Review

---

## 1. Executive Summary & Design Goals

SetRoute is a real-time festival routing, capacity scheduling, and multi-party dynamic redistribution platform built on the existing NIBIRU Festival codebase (`16:00 – 03:00`, 3 stages, 3D Three.js festival grounds, Road-Sticker design system, Vite + Vercel + Upstash Redis).

Rather than treating festival venues as isolated static counters or hardcoding single-scenario demo transitions, this architecture upgrades SetRoute into a **production-grade hybrid spatio-temporal constraint & redistribution engine** paired with a **stateful multi-turn tool-calling Gemini 3.8 agent**:

1. **Hybrid Venue Taxonomy**:
   - **Time-Slotted Experiences (`BATCH_SESSION`)** — discrete session timetables across `16:00 – 03:00`, per-slot capacity $C$, check-in cutoffs ($t_{\text{start}} - 3\text{ min}$), `equivalenceGroup` topologies (e.g., twin **Music Video Booth West** and **Music Video Booth East**), walk-in intake, group reservations, standby waitlists, and dynamic redistribution.
   - **Continuous-Flow Queues (`PARALLEL_STATIONS`)** — live physical + virtual queue telemetry across Food, Bars, Toilets, and Merch, chained automatically as elastic pre-session and post-session stops around pinned reservations and concert deadlines.
2. **Bounded Augmenting-Chain Redistribution Solver (`1 <= k <= 3` hops)**:
   - Prioritizes physical walk-ins and group-preserving 0/1 knapsack bin-packing of direct standby crews (`never splitting a friend group`), then searches cycle-free `1..3`-hop relocation chains across equivalent slots/venues where every moving crew satisfies strict spatio-temporal constraints and achieves non-negative utility ($\Delta U_i \ge 0$).
   - Protects existing passes inside an **atomic multi-party consent escrow** with commit-time constraint re-verification and emits an inspectable `SolverDecisionTrace` for every evaluation.
3. **Multi-Turn Tool-Calling Gemini Agent (`gemini-3.8-flash`)**:
   - Uses `@google/genai` (`>= 2.3.0`) Interactions API with server-executed deterministic solver tools. The LLM never guesses walking times, queue waits, or cutoffs; it mutates and queries shared state through verified solver primitives and drives the 3D map and timeline live.
4. **Transactional Optimistic CAS Persistence**:
   - One pure TypeScript state-transition core (`src/core/`) executed identically via atomic Lua Compare-And-Swap (`redis.eval`) on Upstash Redis (Vercel production) and an SSE-broadcasting transactional store in Vite Connect middleware (local dev/preview).

---

## 2. Domain Model & Unified State Graph (`src/core/domain/`)

All festival state is encapsulated in a single versioned document `FestivalStateSnapshot`:

```typescript
export interface FestivalStateSnapshot {
  version: number;
  serverNowMs: number;
  clock: FestivalClockState;
  opsConfig: FestivalOpsConfig;
  stageOverrides: Record<string, StageSetOverride>; // keyed by ArtistSet.id or FestivalStage
  venues: LiveVenue[];                              // 14 venues (including West & East Video Booths)
  sessions: Record<string, SessionSlot>;            // keyed by sessionId
  crews: Record<string, CrewProfile>;               // keyed by crewId
  bookings: Record<string, BookingPass>;            // keyed by bookingId
  standbyRequests: Record<string, StandbyRequest>;  // keyed by requestId
  swapEscrows: Record<string, SwapEscrow>;          // keyed by escrowId
  checkIns: Record<string, VerifiedCheckIn>;        // keyed by checkInId
  solverTraces: SolverDecisionTrace[];              // bounded ring buffer (latest 40 traces)
}
```

### 2.1 Live Festival Clock & Stage Delay Propagation
- `FestivalClockState`:
  - `mode: 'FESTIVAL_ANCHOR' | 'WALL_CLOCK'`
  - `anchorFestivalMinutes: number` (chronological festival minutes where `16:00 = 960`, `19:05 = 1145`, `00:00 = 1440`, `03:00 = 1620`)
  - `anchorWallMs: number`
- At any instant `nowMs`, current festival time is computed monotonically:
  - In `WALL_CLOCK` mode: Bucharest (`Europe/Bucharest`) wall-clock converted via `toFestivalMinutes`, provided current Bucharest time falls inside `16:00 – 03:00`.
  - Outside `16:00 – 03:00` (e.g., daytime jury evaluation), initial boot defaults to `FESTIVAL_ANCHOR` anchored at `19:05` (`1145 min`) ticking 1:1 with real elapsed seconds (`anchorFestivalMinutes + (nowMs - anchorWallMs) / 60_000`).
  - `/staff` operators can jump time (`+5m`, `+15m`), reset to `19:05`, or switch to `WALL_CLOCK`.
- `StageSetOverride`:
  - Allows shifting an entire stage by `delayMinutes` (e.g., `Side Stage +15 min`) or overriding a specific `ArtistSet` `startMinutes` / `endMinutes` (e.g., moving `TRAVIS WAVE` on `Main Stage` from `20:30` to `20:15`).
  - Effective lineup times are derived dynamically from `MOCK_LINEUP + stageOverrides`. Any mutation to `stageOverrides` immediately triggers `reconcileActiveBookingsAndEscrows()` so endangered bookings surface warnings and invalidated pending `SwapEscrow` offers withdraw safely.

### 2.2 Venue Topology & Equivalence Groups
We extend `LiveVenue` (keeping 100% backward compatibility with existing 3D map & `/api/venues` fields):
- `equivalenceGroup?: string` — groups interchangeable reservable experiences:
  - `video-booth`:
    - `music-video-booth-west` (**Music Video Booth West**, `coords: { x: 10, y: 84 }`, `passPrefix: 'MVBW'`, `BATCH_SESSION`, `batchCapacity: 4`, `serviceMinutes: 10`, discrete `10`-min sessions every `15` min across `16:05 – 02:50` including `19:20 – 19:30`).
    - `music-video-booth-east` (**Music Video Booth East**, `coords: { x: 28, y: 58 }`, `passPrefix: 'MVBE'`, `BATCH_SESSION`, `batchCapacity: 4`, `serviceMinutes: 10`, discrete `10`-min sessions every `15` min across `16:05 – 02:50` including `19:50 – 20:00`).
    - Under the existing Euclidean `getWalkMinutes` formula in `src/utils/routeCalculator.ts` (`Math.round(hypot(dx, dy) / 9)` clamped to `[2, 11]`), these coordinates yield exact spatial walk times with zero hardcoded overrides:
      - `Side Stage (16, 16) -> Video Booth East (28, 58)` = `5 min`
      - `Video Booth East (28, 58) -> Main Stage (82, 13)` = `8 min`
      - `Side Stage (16, 16) -> Video Booth West (10, 84)` = `8 min`
      - `Plaza Central (50, 48) -> Video Booth West (10, 84)` = `6 min`
  - `vr-arena`: `vr-laser-arena` (`BATCH_SESSION`, `batchCapacity: 6`, `serviceMinutes: 15`)
  - `giant-wheel`: `nibiru-giant-wheel` (`BATCH_SESSION`, `batchCapacity: 12`, `serviceMinutes: 12`)
  - `sneaker-custom`: `custom-sneaker-bar` (upgraded to `BATCH_SESSION`, `batchCapacity: 4`, `serviceMinutes: 15`)
- Remaining 9 venues (`smash-burger-lab`, `taco-cartel`, `tokyo-street-ramen`, `toalete-nord-main`, `toalete-plaza-central`, `toalete-faleza-sud`, `neon-cocktail-bar`, `sunset-oasis-lounge`, `nibiru-official-drop-store`) operate as `PARALLEL_STATIONS` flow stops.
- **Anchor Points**: Add `PLAZA_ANCHOR` (`id: 'PLAZA_CENTRAL'`, `coords: { x: 50, y: 48 }`) alongside `ENTRY_QR` and the 3 stage anchors so crews can originate from any stage, the main gate, or Central Plaza.

### 2.3 Sessions, Crews, Bookings, Standby, Escrows & Check-Ins
- **`SessionSlot`**:
  - `id`, `venueId`, `equivalenceGroup`, `startMin`, `endMin`, `checkInCutoffMin` (`startMin - 3`), `capacity`, `walkInSpotsTaken`, `status: 'OPEN' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED'`.
  - Remaining capacity is derived strictly from `capacity - walkInSpotsTaken - sum(activeBookings.partySize)` so double-counting is impossible.
- **`CrewProfile`**:
  - `id`, `joinCode` (unique `NIB-XX`), `name`, `groupSize` (`1..8`), `originAnchorId`, `boundOriginSetId: string | null` (if staying until a specific artist set finishes, `departureMin` tracks that set's live `endMin`), `manualAvailableFromMin: number | null`, `mustSeeSetIds: string[]`, `targetNextSetId: string | null`, `bufferMinutes` (`5..30`), `flexibility: 'EARLIER_PREFERRED' | 'ANY_SAFE_SLOT' | 'STRICT'`, `chainedFlowVenueIds: string[]`, `controlMode: 'HUMAN_CLAIMED' | 'AMBIENT_SIMULATED'`, `lastHeartbeatMs: number`, `geminiInteractionId: string | null`.
  - Any crew created via `/app`, joined via `joinCode`, or opened in the Crew Switcher transitions permanently (until festival reset) to `HUMAN_CLAIMED`.
- **`BookingPass`**:
  - `id`, `passCode` (unique e.g. `SR-MVBE-4821`), `sessionId`, `venueId`, `crewId`, `partySize`, `status: 'CONFIRMED' | 'CHECKED_IN' | 'CANCELLED' | 'SUPERSEDED_BY_SWAP'`, `source: 'DIRECT_BOOKING' | 'DIRECT_STANDBY' | 'DYNAMIC_SWAP' | 'SEEDED'`, `createdAtMin`, `escrowLockId: string | null`.
- **`StandbyRequest`**:
  - `id`, `crewId`, `partySize`, `equivalenceGroup`, `acceptableVenueIds: string[]`, `earliestStartMin`, `latestEndMin`, `status: 'WAITING' | 'OFFER_PENDING' | 'FULFILLED' | 'EXPIRED' | 'CANCELLED'`, `createdAtMs`, `lastDiagnosticReason: string`.
- **`SwapEscrow`**:
  - `id`, `status: 'PENDING' | 'COMMITTED' | 'DECLINED' | 'EXPIRED' | 'INVALIDATED_BY_SCHEDULE'`, `createdAtMs`, `expiresAtMs` (`90s` real TTL), `hops: SwapHop[]`, `standbyRequestId`, `recoveredSeats: number`, `traceId: string`.
  - Each `SwapHop` specifies `{ crewId, role: 'RELOCATING_BOOKING' | 'STANDBY_INCOMING', fromBookingId: string | null, fromSessionId: string | null, toSessionId: string, partySize: number, utilityDeltaScore: number, walkMinutesToVenue: number, arrivalMinAtVenue: number, cutoffMarginMin: number, arrivalMinAtNextStage: number | null, concertMarginMin: number | null, consent: 'PENDING' | 'ACCEPTED' | 'DECLINED', respondedAtMs: number | null }`.
- **`VerifiedCheckIn`**:
  - `id`, `bookingId`, `passCode`, `sessionId`, `venueId`, `crewId`, `bookedPartySize`, `verifiedArrivedCount` (`1..bookedPartySize`), `checkedInAtMin`, `checkedInAtMs`, `source` (copied from `BookingPass.source` for attribution).

---

## 3. Core Brain: Spatio-Temporal Verifier & Augmenting-Chain Solver (`src/core/solver/`)

### 3.1 Spatio-Temporal & Hybrid Chain Feasibility (`feasibility.ts`)
Given a `CrewProfile` $g$, effective festival clock $t_{\text{now}}$, effective lineup (with `stageOverrides`), optional chained `PARALLEL_STATIONS` venues $F = [f_1, \dots, f_m]$, and a candidate `SessionSlot` $s$ at venue $v$:

1. **Effective Departure & Deadline**:
   - $t_{\text{depart}}(g) = \max\big(t_{\text{now}}, \text{boundOriginSet.endMin}, \text{manualAvailableFromMin}\big)$.
   - Next commitment $(S_{\text{next}}, t_{\text{show}})$ is the earliest selected `mustSeeSet` starting after $t_{\text{depart}}(g)$ (or explicit `targetNextSetId`). Hard arrival target: $t_{\text{target}} = t_{\text{show}} - B_g$.
2. **Capacity Invariant**:
   - Available seats in $s$ (accounting for `walkInSpotsTaken` and non-vacating bookings) must satisfy $\text{avail}(s) \ge g.\text{groupSize}$. Groups are atomic and never split.
3. **Optimal Hybrid Flow Partitioning**:
   - When $F$ is empty:
     - $t_{\text{arrive}}(v) = t_{\text{depart}}(g) + \text{walk}(\text{origin}_g, v)$
     - Cutoff slack: $\sigma_{\text{cutoff}} = s.\text{checkInCutoffMin} - t_{\text{arrive}}(v) \ge 0$
     - Stage arrival: $t_{\text{stage}} = s.\text{endMin} + \text{walk}(v, S_{\text{next}})$
     - Concert slack: $\sigma_{\text{concert}} = t_{\text{target}} - t_{\text{stage}} \ge 0$
   - When $F$ is non-empty ($1 \le m \le 3$), the solver evaluates all valid ordered partitions $(F_{\text{pre}}, F_{\text{post}})$ of $F$ around $s$ using `computeVenueTiming(f_j, g.groupSize)` and selects the partition maximizing $\min(\sigma_{\text{cutoff}}, \sigma_{\text{concert}})$ with tie-breaker on lowest total walking minutes.
4. **Counterfactual Relaxation Generator**:
   - Whenever $\sigma_{\text{cutoff}} < 0$, $\sigma_{\text{concert}} < 0$, or $\text{avail}(s) < g.\text{groupSize}$, the verifier computes structured diagnostics and ranked 1-step relaxations:
     - *Buffer relaxation*: minimal $B' \in [5, B_g - 1]$ that yields $\sigma_{\text{concert}} \ge 0$.
     - *Flow-stop substitution or removal*: replacing a high-stay flow venue (e.g., Ramen `19m`) with a fast flow venue in the same category (e.g., Taco Cartel `10m`) or dropping an optional stop.
     - *Equivalence-group swap eligibility*: identifies full slots where $\sigma_{\text{cutoff}} \ge 0 \land \sigma_{\text{concert}} \ge 0$ so the crew can enroll in `StandbyRequest` for dynamic redistribution.

### 3.2 Bounded Augmenting-Chain Redistribution Solver (`redistribution.ts`)
Invoked deterministically on: `(a)` booking cancellation / no-show cutoff release, `(b)` new `StandbyRequest`, `(c)` session capacity increase, `(d)` escrow decline/expiry, or `(e)` stage override shift.

#### Step 1 — Walk-In & Direct Standby Group-Preserving Bin-Packing (Tier 0)
- For any open session $s_0$ with free capacity $C_{\text{free}} > 0$ and $t_{\text{now}} \le s_0.\text{checkInCutoffMin}$:
  - Physical walk-ins queued at $s_0$ consume seats first (`walkInSpotsTaken`). Notice: if walk-ins consume all $C_{\text{free}}$ seats, solver records `netRecoveredByRedistribution = 0` and terminates cleanly without unnecessary swaps.
  - Remaining seats $C_{\text{rem}}$ are matched against `WAITING` standby requests in $s_0$'s `equivalenceGroup` that do not already have an active `OFFER_PENDING` escrow and satisfy `verifySlotFeasibility(crew, s_0)`.
  - Solves an exact small-capacity 0/1 knapsack over feasible standby crews maximizing `(seatsFilled, -sum(requestAgeRank))`: e.g., two 2-person standby crews pack cleanly into 4 seats, while a 5-person crew is never split and receives an explicit capacity-limit diagnostic.

#### Step 2 — Bounded Augmenting Relocation Graph Search (`1 <= k <= 3` Hops)
- If $C_{\text{rem}} > 0$ remains unused by direct standby crews, the solver constructs an exchange search rooted at $s_0$:
  - Candidate relocating bookings $B_{\text{cand}}$ are `CONFIRMED` bookings in the same `equivalenceGroup` with `escrowLockId === null`, holding a session $s_1 \ne s_0$ whose crew $g_1$ has `flexibility !== 'STRICT'`.
  - An edge $s_{\text{target}} \leftarrow b_i$ (moving crew $g_i$ from $s_i$ into $s_{\text{target}}$) is valid iff:
    1. `verifySlotFeasibility(g_i, s_target)` passes with $C_{\text{avail}}(s_{\text{target}}) \ge g_i.\text{groupSize}$,
    2. Moving $g_i$ yields strictly positive utility $\Delta U(g_i, s_i \to s_{\text{target}}) > 0$, where:
       $$\Delta U = 1.5 \cdot \max(0, t_{\text{start}}(s_i) - t_{\text{start}}(s_{\text{target}})) + 1.0 \cdot (\sigma_{\text{concert}}^{\text{new}} - \sigma_{\text{concert}}^{\text{old}}) - 1.2 \cdot \max(0, T_{\text{walk}}^{\text{new}} - T_{\text{walk}}^{\text{old}})$$
       (requiring earlier entry or improved concert/walk margin so booked crews are only invited to moves that genuinely improve their evening).
  - Bounded DFS (`maxHops = 3`, cycle-free over both `sessionId` and `crewId`) terminates whenever vacating $s_k$ enables one or more feasible `WAITING` standby crews $W \subseteq \text{Standby}$ (packed up to $s_k$'s vacated + existing free seats) to enter $s_k$.
  - Candidate augmenting chains are ranked lexicographically by:
    1. **Net additional seats recovered** ($\sum_{w \in W} w.\text{partySize}$) descending,
    2. **Hop count $k$** ascending (preferring 1-hop 2-party swaps over 2- or 3-hop chains when recovered seats tie),
    3. **Aggregate crew utility $\sum \Delta U$** descending,
    4. **Oldest standby timestamp** ascending.

#### Step 3 — Multi-Party Consent Escrow, Ambient Lifecycle & Commit Re-Verification
- Winning chain creates a `SwapEscrow` (`status: 'PENDING'`, `expiresAtMs = nowMs + 90_000`), marks each participating `BookingPass.escrowLockId = escrow.id` (keeping `BookingPass.status === 'CONFIRMED'`), and sets `StandbyRequest.status = 'OFFER_PENDING'`.
- **Ambient vs. Human Control**:
  - When `opsConfig.ambientAutoResponse === true`, any hop whose crew has `controlMode === 'AMBIENT_SIMULATED'` records an `ambientRespondAfterMs = nowMs + 4500` timestamp. State ticks/reads or background timers process due ambient responses deterministically (`ACCEPTED` when $\Delta U \ge 0$).
  - Any crew with `controlMode === 'HUMAN_CLAIMED'` never auto-responds; the user must approve via the `/app` Offer Card, Gemini Agent (`respond_to_swap_offer`), or `/staff` manual override.
- **Atomic Commit / Rollback**:
  - Once all hops have `consent === 'ACCEPTED'`, `commitSwapEscrow()` re-runs `verifySlotFeasibility` for **every hop** against current clock, `walkInSpotsTaken`, and `stageOverrides`:
    - **Pass**: Marks relocated old bookings `SUPERSEDED_BY_SWAP`, creates new `CONFIRMED` `BookingPass` records with fresh `passCode`s (`source: 'DYNAMIC_SWAP'` for incoming standby crew, preserving original or upgraded pass metadata for relocating crews), marks `StandbyRequest` `FULFILLED`, and marks `SwapEscrow` `COMMITTED`.
    - **Fail** (or if any party taps `Refuză`, TTL expires, or a stage delay invalidates any hop mid-escrow): Releases `escrowLockId` on all original bookings (keeping every original pass valid and untouched!), returns `StandbyRequest` to `WAITING` with the exact failure explanation, marks `SwapEscrow` `DECLINED | EXPIRED | INVALIDATED_BY_SCHEDULE`, and triggers a fresh solver pass for alternative chains.
- **Solver Decision Trace**:
  - Every run appends a `SolverDecisionTrace` containing `trigger`, `festivalTimeHHMM`, `openSessionId`, `tier0DirectMatches`, `evaluatedEdgesCount`, `prunedCandidates[]` (each with `crewName`, `targetSessionLabel`, `failureCode: 'CUTOFF_MISSED' | 'CONCERT_CONFLICT' | 'CAPACITY' | 'NEGATIVE_UTILITY'`, and exact minute deficit), `selectedChain`, and `netSeatsRecovered`.

---

## 4. Multi-Turn Tool-Calling Gemini Agent (`src/core/agent/` & `api/agent.ts`)

### 4.1 SDK & Interaction Loop
- Uses official `@google/genai` (`>= 2.3.0`) with `model: 'gemini-3.8-flash'` and `client.interactions.create(...)`.
- Maintains stateful multi-turn context per crew via `previous_interaction_id` stored on `CrewProfile.geminiInteractionId` (re-specifying `system_instruction` and `tools` each turn as required by the Interactions API).
- Server-side agent loop (`maxToolRounds = 5`):
  1. Sends user prompt + compact live context header (current festival time, crew ID/size/location, pending swap offers).
  2. When `interaction.status === 'requires_action'`, iterates `function_call` steps, executes each tool against the transactional `FestivalRepository` (using CAS retries for mutating tools), collects structured `function_result` payloads + UI directives, and submits them back to `client.interactions.create({ model: 'gemini-3.8-flash', previous_interaction_id, input: toolResults, tools, system_instruction })`.
  3. Returns `{ replyText, interactionId, toolCallsExecuted, uiDirectives, snapshot, fallbackUsed }` to the client.
- **Resilient Offline / No-Key Fallback**:
  - If `GEMINI_API_KEY` is unset or an upstream API call fails, `runDeterministicFallbackPlanner()` parses Romanian/English crew size, stage/artist names, buffer minutes, venue categories, and accept/decline intents, invokes the **exact same solver tool functions**, and returns a grounded Romanian/English response so local tests and network hiccups never fail.

### 4.2 Agent Tool Specifications
1. `get_festival_context({ categoryFilter?, includeTimetableForVenueId? })` — reads live clock, effective lineup (with delays), crew state, active bookings/standby/escrows, and live venue metrics.
2. `update_crew_plan({ crewName?, groupSize?, originAnchorId?, stayUntilArtistQuery?, mustSeeArtistQueries?, bufferMinutes?, flexibility?, chainedFlowVenueIds? })` — fuzzy-matches artist/stage queries against effective lineup, updates `CrewProfile`, and recalculates active windows.
3. `evaluate_itinerary_and_slots({ experienceQueryOrEquivalenceGroup?, flowVenueIds?, windowFromArtistQuery?, windowToArtistQuery? })` — runs `feasibility.ts` across all matching `BATCH_SESSION` slots and `PARALLEL_STATIONS` flow chains; returns feasible options with exact walk/wait/cutoff/concert margins, plus infeasible reasons and minimal counterfactual relaxations.
4. `book_session_or_join_standby({ sessionId?, equivalenceGroup?, acceptableVenueIds?, joinStandbyIfFull? })` — atomically books a feasible open slot or creates a `StandbyRequest` and immediately triggers `runRedistributionSolver()`.
5. `respond_to_swap_offer({ escrowId?, decision: 'ACCEPT' | 'DECLINE' })` — submits crew consent on a pending `SwapEscrow`, executing atomic commit or safe rollback.
6. `focus_map_route({ activeTab?, venueIds?, highlightSessionId? })` — emits UI directives so `/app` navigates/flies the 3D map camera and renders route tubes across the discussed stops.

---

## 5. Transactional API & Concurrency Architecture

### 5.1 Endpoints (`api/festival.ts`, `api/agent.ts`, `viteLiveVenuesPlugin.ts`, `vercel.json`)
- `GET /api/festival` — returns current `FestivalStateSnapshot` (also advances due `AMBIENT_SIMULATED` escrow responses and expires past-TTL escrows on read/tick).
- `GET /api/festival/stream` — SSE stream (`event: festival_state`) in Vite local/preview; returns `204` with `X-SetRoute-Realtime: poll` on serverless Vercel (matching existing `useLiveVenues` adaptive SSE-to-poll transport).
- `POST /api/festival/command` — executes typed domain commands atomically:
  - Fan commands: `UPSERT_CREW`, `JOIN_CREW_BY_CODE`, `HEARTBEAT_CREW`, `BOOK_SESSION`, `CANCEL_BOOKING`, `CREATE_STANDBY`, `CANCEL_STANDBY`, `RESPOND_ESCROW`, `SET_CHAINED_FLOW_STOPS`.
  - Ops commands (`/staff`): `PATCH_VENUE`, `ADD_WALK_INS`, `VERIFY_CHECK_IN`, `SET_CLOCK`, `SET_STAGE_OVERRIDE`, `SET_AMBIENT_AUTO_RESPONSE`, `RESET_LIVE_FESTIVAL`, `RESET_COLD_START`.
- `POST /api/agent` — executes a multi-turn Gemini 3.8 agent turn for `{ crewId, message }`.
- Existing `/api/venues*` endpoints remain wired as projections over `FestivalStateSnapshot.venues` so existing tests and components never break during migration.

### 5.2 Atomic Compare-And-Swap (CAS)
- **Upstash Redis (`api/festival.ts`)**: Stores serialized state under `setroute:festival:v2` with a monotonic integer `setroute:festival:v2:ver`. Mutations read `(ver, state)`, run the pure reducer `applyFestivalCommand(state, cmd, nowMs)`, and commit via `redis.eval` Lua CAS:
  ```lua
  local cur = redis.call('GET', KEYS[1])
  if (not cur and ARGV[1] == '0') or (cur == ARGV[1]) then
    redis.call('SET', KEYS[1], ARGV[2])
    redis.call('SET', KEYS[2], ARGV[3])
    return 1
  end
  return 0
  ```
  On version mismatch (`0`), retries up to 5 times with fresh state before returning HTTP `409`.
- **Vite Dev/Preview (`viteLiveVenuesPlugin.ts`)**: Executes the identical pure reducer serialized in-process, persists snapshots debounced to `.cache/festival-state.json`, and pushes SSE frames to all connected clients.

---

## 6. Default Live Seed State & Surfaces (`DESIGN.md` Road-Sticker System)

### 6.1 Default Boot State (`createDefaultLiveFestivalState`)
Boots ready for immediate multi-user or solo-judge testing at `19:05` (`FESTIVAL_ANCHOR` outside evening hours, `WALL_CLOCK` inside `16:00 – 03:00`):
- All 14 venues start `isLive: true` with realistic physical/virtual queues on flow venues (`Smash Burger Lab`, `Taco Cartel`, `Tokyo Street Ramen`, Bars, Toilets, Merch).
- Full discrete session timetables generated for `music-video-booth-west`, `music-video-booth-east`, `vr-laser-arena`, `nibiru-giant-wheel`, and `custom-sneaker-bar`.
- Realistic `AMBIENT_SIMULATED` crews pre-populate peak sessions (including a 4-person crew at `West 19:20 – 19:30` and a flexible 4-person crew stationed at `Plaza Central` booked into `East 19:50 – 20:00` heading to a `21:00` Pulse Stage set, plus bookings across `VR Laser Arena` and `Giant Wheel` enabling both 1-hop and 2-hop augmenting chains).
- `/staff` provides 1-click **Re-Seed Live Festival** and **Cold Start (`0 live`)** buttons.

### 6.2 Fan Surface (`/` & `/app`)
- **Top Road Header**: `BrandLogo`, live ticking `FestivalClock` pill (with caution badge when any stage has an active delay), and **Crew Switcher Pill** (`NIB-XX` code, group size, buffer, join existing crew code, create new crew, or inspect/claim any crew).
- **Freely Navigable Tabs** (`Lineup` · `Program` · `Hartă 3D`) — removes the locked wizard gate so users can jump straight to the map or chat while keeping the `RoadProgress` visual identity.
- **3D Map & Hybrid Slot Cards**:
  - Renders both `Music Video Booth West` and `Music Video Booth East` on the 3D grounds alongside the other 12 venues.
  - Selecting a `BATCH_SESSION` venue shows its upcoming session chips (open seats, `T - 3m` check-in cutoff, exact walk + onward concert margin, 1-tap **Rezervă Tură** or **Intră pe Standby ( Grup complet )** across equivalent booths, plus counterfactual hints when infeasible).
  - Selecting `PARALLEL_STATIONS` stops chains them seamlessly before/after the active reservation on the 3D route tubes.
- **Persistent Bottom/Side Dock**:
  - **Active Pass & Escrow Banner**: Displays confirmed `BookingPass` QR + `passCode` (`SR-MVBE-XXXX`), active standby badge, and high-visibility **Swap Offer Card** when a `SwapEscrow` involves the crew (showing current vs. proposed slot, walk & concert margin delta, per-party consent indicators, live TTL countdown, and `Acceptă` / `Refuză`).
  - **Collapsible Gemini 3.8 Planner Sheet**: Multi-turn bilingual chat (RO/EN), live executed-tool badges (`evaluate_itinerary_and_slots`, `book_session_or_join_standby`, etc.), editable constraint chips, and 1-tap suggested prompts.

### 6.3 Festival & Venue Ops Console (`/staff`)
- **Global Ops Strip**: Live clock display + `+5m` / `+15m` / `19:05` / `Wall-Clock` controls, **Stage Delays & Set Time Shifts** drawer (shift any stage or set and watch affected bookings/escrows re-validate instantly), **Ambient Auto-Response** toggle, **Re-Seed Live**, and **Cold Start**.
- **Venue Management**:
  - `BATCH_SESSION` view: interactive session timetable, active booking cards (with `Anulează / Eliberează` button that triggers the redistribution solver), walk-in counter (`+1..+4 Walk-in`), waiting standby queue with live block diagnostics, and **Pass Check-In Verifier** (scan/enter/tap `passCode`, select actual arrived count `1..bookedSize`, reject duplicate/expired scans).
  - `PARALLEL_STATIONS` view: existing physical/virtual queue, active stations, and service/dwell steppers.
- **Solver Decision Trace & Sponsor Attribution Panel**:
  - Live KPI strip: `Locuri Rezervate`, `Prezență Verificată (Cod)`, `Walk-In / Direct`, and `Recuperate prin Redistribuire Dinamică` (strictly `0` when walk-ins fill openings directly).
  - Expandable `SolverDecisionTrace` cards showing the augmenting path graph (`k = 1..3`), utility scores, and pruned branches with exact minute deficits.

---

## 7. Automated Verification Matrix (`vitest`)

1. **Spatial & Hybrid Feasibility (`feasibility.test.ts`)**:
   - Geometric walk times (`5m`, `8m`, `6m`), `T - 3m` check-in cutoff enforcement, concert buffer enforcement, hybrid pre/post flow-stop partitioning, and counterfactual relaxation generation.
2. **Redistribution & Augmenting-Chain Solver (`redistribution.test.ts`)**:
   - *Group atomicity*: 5-person crew rejected cleanly from 4-seat booth without splitting.
   - *Bin-packing*: two 2-person standby crews packed into 4 open seats ahead of churn swaps.
   - *Walk-in priority*: 4 walk-ins filling an open West session yield `0` swap offers and `0` claimed redistribution visits.
   - *1-hop & 2-hop augmenting chains*: end-to-end relocation across `video-booth` West/East and multi-slot chains when intermediate crews gain positive utility; negative-utility moves pruned.
   - *Escrow safety & schedule invalidation*: original pass stays `CONFIRMED` while pending; moving concert 15 min earlier or adding `+15m` stage delay mid-escrow withdraws the unsafe offer and preserves the relocating crew's original booking untouched.
3. **Check-In Verification & Idempotency (`checkin.test.ts`)**:
   - Partial arrival (`3 of 4` present) keeps `bookedPartySize = 4` and `verifiedArrivedCount = 3` separate; repeat scan of the same `passCode` is rejected idempotently without inflating attendance.
4. **CAS Concurrency & Agent Tool Loop (`repository-and-agent.test.ts`)**:
   - Simulated concurrent command execution under optimistic version CAS + deterministic execution of all 6 agent tools and offline fallback orchestration.
