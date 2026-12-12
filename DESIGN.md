# Design System: SetRoute · NIBIRU Live Activity Pass

> Single source of truth for **SetRoute** across its strictly separated real-world surfaces for the NIBIRU Sponsor Video Booth (**"Filming Your Own Music Video"**):
> 1. **Fan Mobile PWA (`/app` & `/app/pass/:code`)** — Romanian Plan Input, Standby FIFO & Digital QR Pass
> 2. **Staff Booth Operator Console (`/staff`)** — Landscape Tablet Gate Scanner, Sponsor KPIs & Redistribution Reasoning
> 3. **Stage Ops Control (`/ops` & `/staff` Live Clock Drawer)** — Live Festival Clock, Stage Schedule & Synchronized Reset
> 4. **LAN Presenter Dual-QR Screen (`/qr`)** — Side-by-Side Stage-Scannable Fan & Staff Entry QRs

---

## 1. Physical Scene & Strict Surface Separation

- **Root Redirect (`/` → `/app`):** Never renders a role-selector landing page or client/staff toggle. Visitors arrive directly on the participant experience.
- **Fan Mobile Surface (`/app` & `/app/pass/:code`):** Used outdoors at dusk and night at a large music festival (**NIBIRU** scale), one-handed on a smartphone (`max-w-md` centered mobile frame). Zero admin chrome, zero simulation toggles, zero role switchers. Supports natural-language Romanian plan parsing, editable constraint chips (including optional onward concert), backend walking-time evaluations for `West Booth` and `East Booth`, live 120-second dual-consent swap offers, and Apple-Wallet-style digital passes with 4-character check-in codes (`W401`, `E892`).
- **Staff Tablet Console (`/staff`):** Used on an iPad/tablet in landscape (`max-w-7xl`) at the sponsor booth gate to monitor Sponsor KPIs (`Locuri Rezervate`, `Prezență Verificată`, `Vizitatori din Standby`), inspect protected-booking locks (`BLOCAT & PROTEJAT`) during pending 1-hop swaps, verify actual arriving party headcount (`1..4`) with idempotent duplicate-scan protection, record direct walk-ins before cutoff, and audit live FIFO standby route math.
- **Stage Ops Control (`/ops` & Discreet Clock Trigger on `/staff`):** Toggled discreetly by clicking the live festival clock in the `/staff` header or opened standalone at `/ops`. Controls the festival clock (`19:05`, `19:14`, `19:43`, custom `HH:MM`), live `Side Stage` and `Main Stage` show times, 1-click 120-second offer expiry, and 1-click synchronized `resetEpoch` hard reset over SSE.
- **Presenter QR Projection (`/qr`):** Projected on stage with two pure-white quiet-zone QR cards (`Fan QR — SetRoute Client` → `${baseUrl}/app` and `Staff QR — Booth Console` → `${baseUrl}/staff`), auto-detecting the server's LAN IPv4 origin when opened from `localhost` and supporting live tunnel URL overrides.

---

## 2. Unified Dark NIBIRU Color Architecture

All surfaces share a unified high-contrast night-festival dark palette optimized for outdoor glare and dark-room stage projection (zero purple accents, zero gradient text, zero decorative grid overlays):

| CSS Token | Name | Value | Functional Role |
| :--- | :--- | :--- | :--- |
| `--color-night-bg` | Coastal Night | `#080A10` | Base viewport canvas across all routes (never pure `#000000`) |
| `--color-night-surface` | Obsidian Slate | `#101522` | Primary cards, headers, session panels, modal surfaces |
| `--color-night-elevated` | Elevated Slate | `#171E2E` | Interactive controls, nested route blocks, active chips |
| `--color-border` | Specular Hairline | `rgba(255, 255, 255, 0.10)` | `1px` structural card and section dividers |
| `--color-border-strong` | Active Edge | `rgba(255, 255, 255, 0.18)` | Input borders, interactive button outlines |
| `--color-night-ink` | Crisp Starlight | `#F8FAFC` | Primary headings, booth names, pass codes, KPI figures |
| `--color-night-secondary` | Cool Mist | `#94A3B8` | Walking math explanations, labels, secondary metadata |
| `--color-night-muted` | Dim Slate | `#64748B` | Captions, historical audit rows, disabled states |
| `--color-night-cobalt` | Electric Cobalt | `#3B82F6` | Primary CTAs, active clock presets, direct walk-in badges |
| `--color-night-emerald` | Gate Emerald | `#10B981` | Eligible routes, concert reserve margin, verified check-in, SSE live |
| `--color-night-amber` | Stage Amber | `#F59E0B` | Protected booking lock (`E892`), 120s pending swap countdown, standby |
| `--color-night-coral` | Signal Coral | `#EF4444` | Passed check-in cutoff, duplicate scan block, schedule conflict alert |

---

## 3. Typography & Data Legibility

- **UI & Display (`--font-sans`):** `Geist` — tight display tracking (`-0.025em`) on console titles and digital pass headers; crisp `14px–16px` body legibility for Romanian explanations while preserving English proper nouns (`Side Stage`, `Main Stage`, `Plaza`, `West Booth`, `East Booth`).
- **Time, Codes & Telemetry (`--font-mono`):** `Geist Mono` with `font-variant-numeric: tabular-nums` — mandatory on festival clocks (`19:05`), session windows (`19:20 – 19:30`), cutoff badges (`Cutoff 19:17`), walking timelines (`19:30 Side Stage -> 19:35 East Booth`), 120s offer countdowns, KPI counters (`8/8`), and 4-character pass codes (`W401`, `E892`).
- **QR Code Quiet Zones:** All scannable QR blocks (`FanPassPage` and `PresenterQrPage`) render `#080A10` modules on pure `#FFFFFF` quiet-zone cards for instant camera recognition at distance.

---

## 4. Ergonomics, Motion & Accessibility

- **Touch & Operator Ergonomics:** Interactive buttons, headcount selectors, and form inputs maintain `min-h-[42px]` to `min-h-[46px]` targets with immediate press feedback (`active:scale-[0.97]`).
- **Real-Time State Clarity:** Every mutation broadcasts an authoritative SQLite `FestivalSnapshot` over SSE (`/api/events`), updating KPIs, dual-consent badges, countdown timers, and `resetEpoch` navigation without page reloads.
- **Accessibility:** Semantic `role="dialog"`, `role="alert"`, and `role="status"` regions for check-in results and withdrawn-offer alerts; honors `prefers-reduced-motion: reduce` and `prefers-reduced-transparency: reduce`.
