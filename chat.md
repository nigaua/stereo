# SetRoute — Chat History & Engineering Log

- **Date:** 2026-12-13
- **Project:** SetRoute — NIBIRU Festival (`stereo-hackstage`)
- **Repository:** `https://github.com/nigaua/stereo.git`
- **Production URL:** `https://stereo-hackstage.vercel.app`

---

## 1. Initial Brief & Gap Analysis (04:33)

**User:** Shared the 4-page PDF brief (`STEREO / SETROUTE — HACKSTAGE / 04 LIVE & FESTIVALS`) and asked to read it.

**Assistant:** Summarized the core SetRoute specification (two interchangeable video booths, 4-person atomic groups, 3-minute check-in cutoffs, Romanian NL input, dual-consent voluntary swap, staff code check-in separating booked vs. verified attendance, walk-in priority, and judge break-tests) and highlighted the gap against the existing 13-venue 3D NIBIRU codebase.

---

## 2. Requirements & Architecture Interview (`/grill-me`, 04:36 – 05:01)

**User:**
> `/grill-me` listen here, what i want is the functional app, not a dumbass demo for the pitch. the jury is made up of founders and AI experts, which are looking to see ready to use, complex thinking code. I want you to look at that demo and just think about it as an example of how the core brain of the smart routing and organization of data should work

**Key Design Decisions Locked In:**
1. **Hybrid Venue Engine:** Keep the NIBIRU `16:00–03:00` lineup, 3D map, Road-Sticker UI (`DESIGN.md`), and 14-venue topology. Upgrade `BATCH_SESSION` venues (twin **Music Video Booth West** & **East**, **VR Laser Arena**, **Nibiru Giant Wheel**, **Custom Sneaker Bar**) to discrete time-slotted reservations + waitlists + dynamic redistribution, while `PARALLEL_STATIONS` venues (Food, Bars, WC, Merch) stay continuous-flow stops chained around them.
2. **Bounded Augmenting-Chain Solver (`1–3` hops):** Walk-in priority and group-preserving 0/1 knapsack bin-packing first (never splitting a group), followed by cycle-free `1..3`-hop relocation chains scored by recovered seats and strictly positive utility ($\Delta U > 0$), atomic multi-party consent escrow, commit-time constraint re-verification, and an inspectable `SolverDecisionTrace`.
3. **Multi-Turn Tool-Calling Gemini Agent:** Direct Google Gemini API (`GEMINI_API_KEY`) with deterministic solver fallback when no key is configured.
4. **Zero-Auth Crew Identity:** Persistent Crew Session with shareable 4-character `NIB-XX` join code + quick profile switcher.
5. **Live Temporal Engine:** 1:1 ticking server clock (Bucharest wall-clock during `16:00–03:00`, auto-anchored to `19:05` outside festival hours) + `/staff` controls for time jumps and live stage delays/concert shifts.
6. **Live Default Boot + Unlocked Fan Tabs:** Boots into a populated live state (with `/staff` **Re-Seed Live** and **Cold Start** options); `Lineup · Program · Hartă 3D` tabs freely navigable with persistent AI planner & pass/offer dock.
7. **Ambient vs. Human Crews:** Real device/tab crews wait for human Accept/Decline; unclaimed background crews respond after `~4.5s` based on utility (toggleable on `/staff`).
8. **Transactional Backend:** Pure TypeScript core shared across Upstash Redis Lua Compare-And-Swap (`api/festival.ts`) and Vite SSE middleware (`viteLiveVenuesPlugin.ts`).

**Spec Committed:** [`docs/superpowers/specs/2026-12-13-setroute-hybrid-solver-agent-design.md`](docs/superpowers/specs/2026-12-13-setroute-hybrid-solver-agent-design.md) (commit `3870b97`).

---

## 3. Full Implementation (`/boost`, 05:07 – 06:35)

**User:**
> `/boost` ill drop the gemini api key after everything else is ready, but i just want to make a few mentions beforehand. wherever there is a setting that i need to put in manually for the sake of the demo (like set the time or anything else) you can write under it something that says so. also, on the client side, i want the user experience to be the least confusing. i want it to be the most convient thing ever even though the program under it might be very complex. i just want them to say what they'd like in their program/ route and then get everything handed to them, no overexplaining when a place gets freed up or anything, just a quick notification which they can agree to or refuse. same with the queues and everything else. also dont forget to put the envlocal in the gitignore, my repo is public and i dont want any keys stollen. keeping these things in mind, you can start everything we talked about

**Implemented & Verified:**
- Built `src/core/` (`domain`, `solver`, `repository`, `agent`), `api/festival.ts`, `api/agent.ts`, `FanPlannerSheet.tsx`, `FanQuickNotificationsAndPasses.tsx`, `HybridExperienceCard.tsx`, and updated `MapExplorerView.tsx`, `LineupOnboardingPage.tsx`, `StaffDashboardPage.tsx`, `EntryQrPage.tsx`, `.gitignore`, and `README.md`.
- Added explicit **`Pentru demo:`** helper captions beneath every manual demo setting on `/staff` and in the crew switcher.
- Verified `npm run typecheck` (0 errors), `npm test` (11 files, 44 tests passing), `npm run build`, and headless Chrome mobile (`390×844`) + desktop (`1440×900`) flows.

---

## 4. API Key Integration, Git Push & Vercel Deployment (06:35 – 07:17)

**User:** Provided `GEMINI_API_KEY` (`[REDACTED_GEMINI_API_KEY]`).

**Assistant:**
- Stored `GEMINI_API_KEY` strictly in gitignored `.env.local` (and added literal `envlocal` to `.gitignore`).
- Verified zero secret leakage across all tracked files and `dist/` bundles.
- Verified live multi-turn tool calling against Google's Interactions API and added automatic failover across `gemini-3.8-flash` → `gemini-3.5-flash-lite` → `gemini-3.1-flash-lite` (since Free Tier caps `3.8-flash` at 20 RPD).

**User:** *"ai dat push pe git micule frate?"* → *"da"* → *"poti sa faci tu asta cu vercel cli?"*

**Assistant:**
- Committed & pushed to `origin/main` (`f6619d0`).
- Added `GEMINI_API_KEY` to Vercel (`Production` & `Preview` as `Secret`, plus `Development`) and deployed to `https://stereo-hackstage.vercel.app` (`200 OK`, `geminiConfigured: true`, 14 venues live on Upstash Redis).

---

## 5. Model Quota, Context Intelligence Audit & Teammate Sync (07:51 – 09:10)

**User:**
- *"ce model ruleaza in momentul de fata pe ai?"*
- *"ceva umpic mai inteligent si cu cota mai mare nu merge? nu prea stie sa isi dea seama de context si e cam prost asa"*
- Coordinated teammate merge workflow (*"daca am continuat proiectul pe laptopul colegului meu..."* → *"e incarcata versiunea lui? daca da baga hydrogenu"*).

**Investigation Findings & Fixes Applied:**
1. **Why it felt weak in live testing:** `gemini-3.8-flash` had hit its 20 RPD Free-Tier limit, so production fell back to `gemini-3.5-flash-lite` with `thinking_level: 'low'` (`0` thought tokens), without pre-injected lineup/venue context, and `CANCEL_FLOW_PASS` left orphaned `chainedFlowVenueIds` on the user's crew profile.
2. **Teammate Merge:** Pulled teammate's commits cleanly (`f56979b` & `e39bdaf` with `NowPlan` & `preview.ts`).
3. **Upgraded to `gemini-4-hydrogen` (`thinking_level: 'high'`) + Full Context Digest:**
   - Switched both `geminiFestivalAgent.ts` and `preview.ts` to **`gemini-4-hydrogen`** (`thinking_level: 'high'`) with failover to `gemini-3.8-flash`, `gemini-3.5-flash-lite`, and `gemini-3.1-flash-lite` (all at `thinking_level: 'high'`), Upstash Redis-persisted cooldowns, and `RUN_LIVE_GEMINI_E2E=1` test gating so `npm test` spends 0 live quota.
   - Pre-injected live lineup (times, stages, genres, headliners, delays), 14 venues, and free windows directly into the prompt context; added overlap/past-set/budget diagnostics, `"mananc"` + 2-break inter-concert routing, cancellation/reroute tools (`manage_active_passes`), and `CANCEL_FLOW_PASS` cleanup.
4. **Verified & Deployed:**
   - `npm run typecheck` (0 errors), `npm test` (13 files, 61 passed / 1 gated skipped), `npm run build` (clean).
   - Pushed `36db73a` to `origin/main` and deployed to Vercel Production (`https://stereo-hackstage.vercel.app`, `STATUS=200 GEMINI=True VENUES=14 VERSION=44`).

---

## 6. Chat Export (09:11)

**User:** *"fa un chat.md pentru conversatia din acest chat pls"*

**Assistant:** Created `chat.md` in the project root summarizing the full session with all secrets redacted.
