# SetRoute — NIBIRU Festival (Step 1: Entry QR & Must-See Lineup Selector)

Mobile-first Romanian festival client web app for **NIBIRU Festival** (16:00 – 03:00), built incrementally with React 19, TypeScript, Vite, and Tailwind CSS v4.

## Routes

- **`/` & `/app`** — Client QR Onboarding & Must-See Lineup Selector (`16:00 – 03:00` across `Main Stage`, `Side Stage`, `Pulse Stage`, live overlap conflict detection, chronological Must-See schedule, and automatic `>= 30 min` free-window detection ready for Step 2).
- **`/qr`** — Entry QR poster screen pointing to `/app` with automatic LAN IP detection and an editable Base URL field for tunnel links (`trycloudflare.com`, `localhost.run`, `ngrok`).

## Commands

```bash
npm install
npm run dev        # Starts Vite on http://0.0.0.0:3000 (LAN + tunnel ready)
npm run test       # Runs Vitest lineup & free-window unit tests
npm run typecheck  # TypeScript check
npm run build      # Production build into dist/
```
