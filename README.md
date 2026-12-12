# SetRoute — STEREO Hackstage (04 Live & Festivals)

SetRoute helps festival squads fit sponsor experiences, rides, and food terraces between concerts — and recovers otherwise missed visits through atomic, dual-consent redistribution.

## Three Real-World Separated Surfaces

1. **Consumer QR Totem Mobile Experience (`/` & `/?totem=<zoneId>`)**
   - Full-bleed (`100dvh`) **Night-Festival 3D Map** (`maplibre-gl`), pulsing totem location pill, pointer-tracked **iOS Dark-Glass Bottom Sheet** (`Peek / Half / Expanded`), conversational AI spotlight bar (`/api/parse-plan` + deterministic Romanian parser), must-see concert lineup carousel, **Apple Wallet Fast-Pass** with shareable squad link (`/?join=<groupId>`), and **iOS Live Activity Swap Alerts**.
   - Zero admin menus or demo chrome.

2. **Crew Gate Scanner (`/staff`)**
   - Night-mode outdoor mobile terminal with real camera QR scanning (`BarcodeDetector` + manual fallback), actual headcount verification (`1..4` present vs. booked), and repeat-scan blocking.

3. **Organizer Backoffice (`/organizer`)**
   - Separate desktop operations view with live 3D resort map, **Scannable Totem QR Posters** (`/organizer/totems`), **World Telemetry Controls** (`/organizer/simulator` for restaurant queues, open seats, walk-ins, cancellations, festival clock, and concert schedule shifts), and the **Swap & Audit Inspector** (`/organizer/engine`).

## Commands

```bash
npm install
npm run dev
npm run test
npm run typecheck
npm run build
```
