# SetRoute — NIBIRU Live Activity Pass & Atomic Voluntary Swap

SetRoute is a real-time multi-device festival coordination web application (Node/Express + SQLite `better-sqlite3` + Server-Sent Events + React 19 + Tailwind CSS v4) that fits small-capacity sponsor booth sessions (`Filming Your Own Music Video`, capacity 4) between live stage concerts and recovers last-minute cancellations via dual-consent 1-hop voluntary swaps.

## Separated Surfaces (Single Port, `0.0.0.0` LAN-Scannable)

- **`/app` & `/app/pass/:code`** — Mobile-first Romanian Fan PWA (Romanian natural-language plan input with deterministic offline fallback, editable route chips including nullable `"Fără concert următor"`, walking + cutoff + concert buffer math, live FIFO standby, dual-approval swap offer countdown, and Apple-Wallet-style QR pass).
- **`/staff`** — Tablet Booth Operator Console (Sponsor KPI strip, protected-booking lock badges, actual headcount check-in `1..4` with anti-duplicate scan protection, single canonical `WALK_IN` recording, and live standby feasibility reasoning).
- **`/ops`** (and discreet clock drawer on `/staff`) — Festival Stage Ops (festival clock presets, live show schedule shifts, 1-click 120s offer expiry, and 1-click `resetEpoch` hard reset back to `19:05`).
- **`/qr`** — Presenter Dual-QR Screen (auto-detects LAN IPv4 origin so judge phones on the same Wi-Fi/hotspot can scan Fan & Staff URLs directly, plus instant tunnel Base URL override).

## Commands

```bash
npm install
npm run dev        # Single-port Express + SQLite + SSE + Vite middleware on http://0.0.0.0:3000
npm run test       # Run Vitest backend & domain test suite
npm run typecheck  # Run TypeScript project reference checks
npm run build      # Typecheck & build production frontend bundle into dist/
npm run start      # Run production single-port server serving dist/ + /api/*
```
