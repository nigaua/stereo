# SetRoute — NIBIRU Festival (Steps 1 & 2: Lineup + Interactive 3D Map & Fastest-Completion Calculator)

Mobile-first Romanian festival client web app for **NIBIRU Festival** (16:00 – 03:00), built incrementally with React 19, TypeScript, Vite, and Tailwind CSS v4.

## Routes

- **`/` & `/app`** —
  - **Step 1:** Client QR Onboarding & Must-See Lineup Selector (`16:00 – 03:00` across `Main Stage`, `Side Stage`, `Pulse Stage`, overlap conflict detection, chronological Must-See timeline, and `>= 30 min` free-window detection).
  - **Step 2:** Zero-API-key Interactive **3D Festival Map** (extruded 3D buildings, pulsing `Intrarea Principală (QR)` start pin, orbit/zoom/reset controls, glowing animated route + onward concert route), category filters (`Toate`, `Entertainment`, `Restaurante`, `Bar & Chill`, `Merch`), deterministic fastest-completion ranking calculator (`walk + queue + activity` + concert safety buffer), and mock check-in QR preview ready for Step 3 Staff Dashboard.
- **`/qr`** — Entry QR poster screen pointing to `/app` with automatic LAN IP detection and an editable Base URL field for tunnel links.

## Commands

```bash
npm install
npm run dev        # Starts Vite on http://0.0.0.0:3000 (LAN + tunnel ready)
npm run test       # Runs Vitest lineup & fastest-completion calculator tests
npm run typecheck  # TypeScript check
npm run build      # Production build into dist/
```
