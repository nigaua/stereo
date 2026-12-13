# PRODUCT.md — SetRoute · NIBIRU Festival

## What SetRoute Is
SetRoute is a mobile-first live festival companion for **NIBIRU Festival** (16:00 – 03:00), paired with an entrance projector QR board and a live venue operator console. It protects a fan's must-see concerts, calculates usable free windows between stages with a configurable arrival buffer, ranks live festival venues (food, entertainment, toilets, bar & chill, merch) by real wait + walk time for the user's group size, visualizes routes on an interactive 3D coastal festival map, and reserves virtual queue spots synced in real time across devices.

## Surfaces & Audiences
| Route | Audience | Visitor Mode | Primary Job |
|---|---|---|---|
| `/` · `/app` | Festivalgoers on phones | Operate | Pick must-see artists → inspect protected schedule & free windows → route through live venues on the 3D map and print a Queue Fast-Pass |
| `/qr` | Festival entrance / projector display | Persuade / Experience | Present scannable Fan (`/app`) and Venue Manager (`/staff`) QR codes with a replayable physical paper-rip intro |
| `/staff` | Booth & venue managers on phones/tablets | Operate | Pick a venue, publish live stations/capacity/queues, and sync instantly to fans via `/api/venues` + Upstash Redis |

## Brand Commitments
- **Official logo artwork** (`public/brand/setroute-logo-480.webp` / `960.webp`): hand-cut white polygonal `S`-road with xerox halftone black asphalt & green double-headed route arrow next to creased hot-pink `etRoute` lettering outlined in ultramarine. Never redraw, recolor, or crop the mark.
- **Visual world**: Sunlit Risograph paper zine & hand-cut sticker sheet locked strictly to the logo's 5 physical inks (Paper, Xerox Black, Hot Pink, Ultramarine, Route Green).
- **Language**: Romanian UI copy throughout.
- **Non-negotiable functional truths**: Cold Start default (`0/13` venues LIVE until staff publishes), live cross-device sync (`/api/venues` on Vercel Functions + Upstash Redis in `fra1` with 2s polling, SSE locally), 3D interactive Three.js festival map with orbit/zoom/route draw-on, mobile accessibility (`>= 44px` tap targets, `>= 16px` form inputs, `touch-action: manipulation`, no `user-scalable=no`).
