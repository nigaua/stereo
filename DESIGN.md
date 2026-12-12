# Design System: SetRoute

> Single source of truth for **SetRoute** across its three completely separated real-world surfaces:
> 1. **Fan QR Mobile Experience (`/` & `/?totem=<zone>`)** — Night-Festival Native Spatial UI
> 2. **Crew Gate Scanner (`/staff`)** — High-Contrast Outdoor Night Scanner
> 3. **Organizer Operations Backoffice (`/organizer`)** — Desktop Command Center & Totem QR Generator

---

## 1. Physical Scene & Surface Separation

- **Fan Surface (`/`):** Used outdoors at dusk and night (`19:00–02:00`) at a coastal music festival (**Beach, Please! / NIBIRU** scale), one-handed on a smartphone right after scanning an LED totem QR code. Zero admin chrome, zero desktop forms, zero demo switchers. The 3D night map occupies `100dvh`; interaction lives inside a pointer-tracked, spring-driven dark-glass bottom sheet, an Apple Wallet pass, and a top iOS Live Activity offer banner.
- **Crew Surface (`/staff`):** Used by booth/restaurant gate staff holding a phone outdoors at night to scan fan Wallet QR codes and confirm actual headcount (`1..4`).
- **Organizer Backoffice (`/organizer`):** Used on an operations laptop to monitor live venue occupancy, standby queues, swap transactions, telemetry controls, and printable/scannable Totem QR codes.

---

## 2. Color Architecture

### Night-Festival Consumer & Staff Palette (`/` & `/staff`)

| CSS Variable | Name | Value | Functional Role |
| :--- | :--- | :--- | :--- |
| `--night-bg` | Coastal Night | `#080A10` | Base viewport & deep map canvas (never pure `#000000`) |
| `--night-glass` | Smoked Obsidian Glass | `rgba(14, 17, 26, 0.84)` | Draggable bottom sheet, floating totem pill, Wallet frame (`backdrop-blur-2xl`) |
| `--night-card` | Elevated Slate Night | `rgba(25, 30, 44, 0.78)` | Experience cards, lineup pills, venue detail blocks |
| `--night-card-active` | Lit Surface | `rgba(36, 43, 62, 0.94)` | Selected experience card, active touch feedback |
| `--night-border` | Specular Hairline | `rgba(255, 255, 255, 0.10)` | `1px` glass edge & card dividers |
| `--night-border-strong` | Active Edge | `rgba(255, 255, 255, 0.20)` | Focused controls & active route chips |
| `--night-ink` | Crisp Starlight | `#F8FAFC` | Primary headings, venue titles, times |
| `--night-ink-secondary` | Cool Mist | `#94A3B8` | Walking durations, secondary descriptions |
| `--night-ink-muted` | Dim Slate | `#64748B` | Captions, disabled states |
| `--night-accent` | Electric Cobalt | `#3B82F6` | Active walking path glow, primary CTA, totem pulse |
| `--night-emerald` | Gate Emerald | `#10B981` | Immediate availability, concert safety margin, valid scan |
| `--night-amber` | Stage Amber | `#F59E0B` | Live stage beacons, tight queue warning, pending dual-consent |
| `--night-danger` | Signal Coral | `#EF4444` | Closed cutoff, duplicate scan alert, unsafe concert overlap |

### Operations Backoffice Palette (`/organizer`)
Retains high-contrast light operational tokens (`--color-canvas: #F8F9FA`, `--color-surface: #FFFFFF`, `--color-ink: #14161A`, `--color-accent: #2F5BD3`) for dense multi-table readability on desktop laptops.

---

## 3. Typography

- **UI & Display (`--font-sans`):** `Geist` — tight display tracking (`-0.03em`) on sheet titles and Wallet headers; clean `15px–16px` mobile body legibility.
- **Time, Codes & Telemetry (`--font-mono`):** `Geist Mono` with `tabular-nums` — mandatory on concert times (`20:30`), walking minutes (`5 min`), countdowns, and Wallet pass codes (`SR-1950`).
- **Banned:** `Inter`, generic serifs, gradient text, eyebrow kickers above headings, and emoji icons.

---

## 4. Fluid Motion & Apple Design Physics

- **1:1 Direct Manipulation:** The consumer bottom sheet tracks pointer movement 1:1 via Pointer Events (`setPointerCapture`) and projects release momentum (`project(velocity)`) to snap smoothly between `Peek`, `Half`, and `Expanded` detents.
- **Critically Damped Springs:** Default UI transitions use `type: 'spring', bounce: 0, duration: 0.35` — interruptible at any frame, zero cartoon overshoot.
- **Pointer-Down Response:** All tappable controls respond immediately on press (`active:scale-[0.97]`).
- **Spatial Anchoring:** Live swap alerts glide down from and dismiss back to the top safe area; the Wallet pass scales smoothly from its floating ticket trigger; 3D map camera transitions ease pitch, bearing, and center together (`550ms`).
- **Accessibility:** Honors `prefers-reduced-motion: reduce` and `prefers-reduced-transparency: reduce`.
