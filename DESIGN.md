# Design System: Stereo

> Single source of truth for UI decisions, Tailwind CSS v4 tokens (`src/index.css`), component behavior, and layout architecture across the **Stereo** web application (Landing + App Workspace).

---

## 1. Visual Theme & Atmosphere

Stereo uses a **Modern Product SaaS** aesthetic — light-first, calm, structured, and high-contrast. The interface prioritizes scannability, crisp `1px` structural borders, restrained whitespace, and functional clarity over visual ornament.

- **Density (`5/10` — Daily App Balanced):** Enough breathing room for quick reading on the landing page, paired with structured, scannable panels inside the workspace.
- **Variance (`5/10` — Offset Asymmetric):** Asymmetric split compositions on marketing surfaces; disciplined sidebar + modular grid inside the app.
- **Motion (`5/10` — Fluid CSS):** Fast, crisp micro-transitions (`150–200ms`) that confirm interaction without delaying task completion.

---

## 2. Color Palette & Roles

All neutrals come from a single cool-neutral scale to avoid warm/cool gray clashing. Pure black (`#000000`) is never used. Maximum **one** brand accent color (`Cobalt Blue`, saturation ~66%).

### Neutral Surfaces & Text

| Token (`src/index.css`) | Name | Hex | Functional Role |
| :--- | :--- | :--- | :--- |
| `--color-canvas` | Canvas Mist | `#F8F9FA` | Primary page background across Landing and App |
| `--color-surface` | Pure Surface | `#FFFFFF` | Cards, navigation bar, sidebar, modals, elevated panels |
| `--color-surface-subtle` | Slate Wash | `#F1F3F5` | Secondary panels, table headers, subtle hover fills, inactive pills |
| `--color-ink` | Obsidian Ink | `#14161A` | Primary headings, active nav items, high-contrast body text |
| `--color-ink-secondary` | Slate Ink | `#525866` | Supporting copy, descriptions, form labels, secondary UI |
| `--color-ink-muted` | Muted Graphite | `#868E9C` | Placeholders, timestamps, captions, disabled labels |
| `--color-border` | Hairline Border | `#E4E7EC` | Standard `1px` card borders, section dividers, input outlines |
| `--color-border-strong` | Control Border | `#CDD3DC` | Hovered inputs, secondary button borders, strong structural splits |

### Brand Accent (Single Accent Rule)

| Token (`src/index.css`) | Name | Hex | Functional Role |
| :--- | :--- | :--- | :--- |
| `--color-accent` | Signal Cobalt | `#2F5BD3` | Primary CTA fills, active states, focus rings, key links (contrast `5.9:1` with white) |
| `--color-accent-hover` | Deep Cobalt | `#244BB8` | Hover and pressed state for primary CTAs |
| `--color-accent-soft` | Cobalt Tint | `#EEF3FD` | Soft active navigation backgrounds, subtle highlight badges |
| `--color-accent-border` | Cobalt Hairline | `#C5D6FA` | Border on highlighted accent callouts or selected states |

### Semantic Status Colors (Strictly for Feedback, Never Decoration)

| Role | Foreground Token / Hex | Soft Surface Token / Hex | Usage |
| :--- | :--- | :--- | :--- |
| **Success** | `--color-success` (`#15803D`) | `--color-success-soft` (`#ECFDF3`) | Completed actions, healthy indicators, synced states |
| **Warning** | `--color-warning` (`#B45309`) | `--color-warning-soft` (`#FFFBEB`) | Caution notices, pending verifications, rate limits |
| **Danger** | `--color-danger` (`#DC2626`) | `--color-danger-soft` (`#FEF2F2`) | Validation errors, destructive buttons, failed operations |

---

## 3. Typography Rules

Hierarchy is created through **weight, contrast, and tight display tracking**, not oversized screaming headlines.

- **Display & UI Sans (`--font-sans`):** `Geist`, fallback `-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`
- **Monospace (`--font-mono`):** `Geist Mono`, fallback `ui-monospace, SFMono-Regular, monospace`
- **Banned Fonts:** `Inter`, generic serifs (`Times New Roman`, `Georgia`, `Garamond`, `Palatino`). Serif fonts are not used in workspace/dashboard views.

### Type Scale

| Role | Size | Weight | Line Height | Tracking | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Hero Display (`H1`)** | `clamp(2.25rem, 4.2vw, 3.375rem)` | `600` | `1.08` | `-0.03em` | Max 2–3 lines; never center-stacked in high-variance hero |
| **Section Heading (`H2`)** | `clamp(1.5rem, 2.4vw, 2rem)` | `600` | `1.2` | `-0.025em` | Clear visual anchor above each section |
| **Card / Panel Title (`H3`)** | `1.0625rem` (`17px`) | `600` | `1.35` | `-0.015em` | Scannable titles for cards and workspace sections |
| **Body Copy** | `0.9375rem`–`1rem` (`15–16px`) | `400` | `1.6` | `0` | Constrain prose width to `65ch` max |
| **UI Label / Nav** | `0.875rem` (`14px`) | `500` | `1.4` | `-0.005em` | Buttons, nav links, form labels |
| **Meta / Caption** | `0.75rem`–`0.8125rem` (`12–13px`) | `500` | `1.4` | `0` | Timestamps, helper text, badges |
| **Numeric / Code** | Inherits scale | `500` | `1.3` | `-0.01em` | Always apply `font-mono tabular-nums` on KPIs, counters, IDs |

---

## 4. Spacing, Shapes & Elevation

- **Base Grid:** `4px` (`0.25rem`). All gaps, paddings, and heights snap to multiples of `4px` (`8, 12, 16, 20, 24, 32, 48, 64, 96`).
- **Corner Radii:**
  - `--radius-sm`: `6px` — Badges, compact tags, keyboard shortcut chips
  - `--radius-md`: `10px` — Buttons, text inputs, nav items
  - `--radius-lg`: `14px` — Standard cards, workspace panels, list containers
  - `--radius-xl`: `20px` — Hero feature frames, modals, large callout containers
- **Elevation Philosophy (Borders First, Whisper Shadows Second):**
  - Default separation uses `1px solid var(--color-border)` on `--color-surface` over `--color-canvas`.
  - `--shadow-sm`: `0 1px 2px rgba(20, 22, 26, 0.05)` — Interactive buttons, subtle cards.
  - `--shadow-md`: `0 1px 2px rgba(20, 22, 26, 0.04), 0 8px 24px -4px rgba(20, 22, 26, 0.06)` — Elevated previews, popovers, dropdowns.
  - Never use colored or neon outer glows.

---

## 5. Component Behaviors

All shared primitives live in `src/components/ui/` and must stay consistent across both Landing and App routes.

- **Buttons (`src/components/ui/Button.tsx`):**
  - Variants: `primary` (`bg-accent text-white hover:bg-accent-hover`), `secondary` (`bg-surface border border-border-strong text-ink hover:bg-surface-subtle`), `ghost` (`text-ink-secondary hover:bg-surface-subtle hover:text-ink`), `danger` (`bg-danger text-white`).
  - Tactile feedback: `active:translate-y-[1px]` on press; clean `focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/35 focus-visible:ring-offset-2`.
  - Minimum interactive height: `40px` desktop (`md`), `44px` on primary CTAs / mobile touch targets.
  - Primary CTA restraint: maximum **one** primary filled button per viewport section or card footer.
- **Cards (`src/components/ui/Card.tsx`):**
  - Background `--color-surface`, `1px solid var(--color-border)`, radius `14px`, internal padding `20px–24px`.
  - Use cards only when elevation or grouping communicates hierarchy; inside dense lists/tables, use `1px` dividers (`divide-y divide-border`) instead of nested cards.
- **Inputs (`src/components/ui/Input.tsx`):**
  - Explicit `<label>` placed directly above the input (`gap-1.5`); optional helper text or inline error message below (`text-danger`).
  - No floating labels. Border `--color-border-strong`, focus border `--color-accent` with soft `ring-2 ring-accent/20`.
- **Badges (`src/components/ui/Badge.tsx`):**
  - Compact status pills (`rounded-sm` or `rounded-full` with `px-2.5 py-0.5 text-xs font-medium`), using soft semantic tint backgrounds paired with dark semantic foreground text.
- **Loading, Empty & Error States:**
  - **Loading:** Layout-matched skeleton blocks (`animate-pulse bg-surface-subtle rounded-md`), never isolated generic spinners.
  - **Empty States:** Composed panel with clear icon/mark, concise title, 1-sentence guidance, and 1 actionable button.
  - **Error States:** Clear inline feedback right next to the affected control or action, never silent failures.

---

## 6. Layout & Responsive Principles

- **Container Width:** Max `1200px` (`max-w-6xl`) centered with responsive horizontal padding (`px-4 sm:px-6 lg:px-8`).
- **Grid-First Structure:** Use CSS Grid for macro layouts; avoid brittle percentage `calc()` math.
- **Landing Hero:** Asymmetric 12-column split (`lg:grid-cols-12`, e.g., `7/5` copy + interactive surface preview). Avoid generic centered hero blocks and avoid generic "3 equal cards in a horizontal row" feature strips — prefer `2-column` structured blocks or asymmetric bento ratios (`7/5`, `8/4`).
- **Workspace Layout (`/app`):** Fixed-width collapsible sidebar (`240px` on desktop, slide-over drawer on mobile `< 768px`) + sticky top header (`56px`) + scrollable canvas main region.
- **Viewport Height:** Always use `min-h-dvh` instead of `h-screen` to prevent mobile browser bar layout jumps.
- **Mobile Collapse (`< 768px`):**
  - Every multi-column grid collapses cleanly to a single column.
  - Zero horizontal overflow (`overflow-x-clip`).
  - Body text never below `14px` (`0.875rem`); touch targets minimum `44px`.

---

## 7. Motion & Interaction

- **Easing:** `cubic-bezier(0.22, 1, 0.36, 1)` for entrances and panels; `150ms ease-out` for hover/focus transitions.
- **GPU-Only Properties:** Animate strictly `transform` and `opacity`. Never animate `top`, `left`, `width`, or `height`.
- **Accessibility:** Honor `@media (prefers-reduced-motion: reduce)` globally in `src/index.css` by collapsing transitions and animations.

---

## 8. Anti-Patterns (Banned)

1. **No emojis** anywhere in UI copy, navigation, badges, or headings (use crisp `lucide-react` icons with `strokeWidth={1.75}`).
2. **No `Inter` font** and no generic system serif fonts.
3. **No pure black (`#000000`)** backgrounds or text.
4. **No neon or purple-blue AI glow gradients** (`shadow-purple-*`, glowing gradient borders, excessive gradient text on headings).
5. **No more than one brand accent color** (`#2F5BD3`); semantic colors are strictly for status feedback.
6. **No generic 3-equal-card horizontal feature grids** or centered boilerplate hero sections.
7. **No overlapping elements** (text over imagery without dedicated framing, floating decorative badges colliding with borders).
8. **No filler UI copy** ("Scroll to explore", bouncing chevrons, "Elevate / Seamless / Unleash / Next-Gen").
9. **No fake placeholder identities** ("John Doe", "Acme Corp", fabricated `99.99%` metrics).
10. **No `h-screen`** — use `min-h-dvh`.

---

## 9. Team Ownership Boundaries (Parallel Git Workflow)

To keep merge conflicts near zero when working in parallel on `nigaua/stereo`:

- **Landing surface (`/`):** Owned in `src/pages/LandingPage.tsx` and `src/features/landing/*`.
- **App Workspace (`/app`):** Owned in `src/pages/AppPage.tsx` and `src/features/app/*`.
- **Shared Foundation:** `DESIGN.md`, `src/index.css`, and `src/components/ui/*` — keep edits small, backward-compatible, and merged early via short PRs into `main`.
