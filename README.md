# SetRoute — NIBIRU Festival (Steps 1–3: Lineup, 3D Multi-Stop Routing & Live Venue Manager Dashboard)

Real-time multi-device Romanian festival web app for **NIBIRU Festival** (`16:00 – 03:00`), built with React 19, TypeScript, Vite (built-in zero-dependency REST + SSE middleware), and Tailwind CSS v4.

## Separated Routes (Single Port `3000`, `0.0.0.0` LAN + Tunnel Ready)

- **`/` & `/app`** — Client Mobile PWA:
  - Group Size (`1..8`), Concert Arrival Buffer (`5..30 min`), `16:00 – 03:00` Must-See Lineup with overlap detection, buffer-aware usable budgets $W = (t_{\text{start2}} - B) - t_{\text{end1}}$, and warm **"Plimbare pe faleză"** advice on short gaps (`< 10 min` after direct stage walk).
  - Zero-API-key **3D Festival Map** across 13 venues in 5 categories (`Food`, `Entertainment`, `Toalete`, `Bar & Chill`, `Merch`), strict **Cold Start (`isLive = false`)**, Category-First `"Ce vrei să faci în pauza asta?"` selector, live SSE auto-refreshing search bar, and **Multi-Stop Chained Route Builder** (`Food → Toaletă → Concert`) that updates `virtualQueue` (`+G`) live on `/staff`.
- **`/staff`** — Venue Manager Live Console:
  - Venue Picker Grid grouped by category (`⚪ Fără date` vs `🟢 LIVE`) + `"Reset toate locațiile la 0 date"`.
  - Dual service mode controls (`Pe rând / Stații paralele` vs `Sesiune pe tură cu locuri fixe`), real-time physical & virtual queue steppers, operating times, 1-pers & 4-pers live preview, and instant SSE broadcasting.
- **`/qr`** — Dual Scannable QR Screen (`/app` Client + `/staff` Venue Manager) with auto-detected LAN IP and editable Base URL input for tunnels.

## Commands

```bash
npm install
npm run dev        # Starts Vite + live /api/venues REST & SSE middleware on http://0.0.0.0:3000
npm run test       # Runs Vitest lineup, service-mode, Cold Start & multi-stop tests
npm run typecheck  # TypeScript project reference checks
npm run build      # Production build into dist/
npm run preview    # Serves dist/ + live /api/venues REST & SSE middleware on http://0.0.0.0:3000
```
