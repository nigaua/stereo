# SetRoute — STEREO Hackstage (04 Live & Festivals)

SetRoute helps groups of friends fit festival activities, sponsor booths, and dining between concerts — and recovers otherwise missed visits through atomic, dual-consent redistribution when slots open up.

## Routes

### Client (Fan / Group)
- `/fan` — **AI Itinerary Planner & 3D Interactive Map**: natural-language Romanian request extraction (`/api/parse-plan` + deterministic fallback), editable group parameters, live walking + queue timeline math, direct booking, and Standby enrollment.
- `/fan/pass` — **Digital QR Pass & Live Swap Offers**: scannable QR pass (`SR-XXXX`), real-time dual-consent offer cards (preserving existing bookings until both groups accept and concert schedules re-validate), and Standby status.

### Organizer, Simulator & Staff
- `/organizer` — **Festival Command Center**: live occupancy across scheduled booths and dynamic-queue restaurants, 3D operational map, and waiting standby groups with exact blocker explanations.
- `/organizer/simulator` (plus the global top-right **Clock / Simulator Drawer** on any page) — **World & Telemetry Controls**: adjust festival clock, open seats, restaurant queue wait times, walk-in arrivals, booking cancellations, custom 3D map venues, and concert schedule shifts (*The Judge's Test*).
- `/organizer/engine` — **Redistribution Engine & Audit Trail**: full transparency into swap state transitions and chronological system logs.
- `/staff` — **Gate Check-In & Sponsor ROI**: verify `SR-XXXX` passes, record actual present headcount separately from booked seats (e.g., `3 of 4`), block repeat scans, and compare Standby-recovered attendance against direct walk-ins.

## 3D Map GeoJSON Plug-in (`nibiru.net` Reverse Engineering)

All 3D extruded footprints (`[lng, lat][]`), heights, colors, pedestrian walkways, and walking-time edges live in [`src/data/festivalMapGeo.ts`](./src/data/festivalMapGeo.ts). Updating zone coordinates or polygons automatically updates both the 3D/2D `maplibre-gl` scene and walking-duration calculations.

## Commands

```bash
npm install
npm run dev         # Start local dev server
npm run test        # Run Vitest suite (19:05 swap, Judge's Test, walk-ins, queues, check-ins)
npm run typecheck   # Strict TypeScript check
npm run build       # Production bundle into dist/
```
