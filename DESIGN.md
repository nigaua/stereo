# Design System: SetRoute · "Road Sticker Sheet"

> Single source of truth for the SetRoute visual world, derived from the official logo: a halftone asphalt road shaped like an **S** with white dashed lanes and a **green route arrow**, next to cracked **hot-pink bubble lettering** outlined in **ultramarine**, all die-cut like stickers.

**Logo assets** (`public/brand/`): `setroute-logo.jpg` is the master artwork (on black). `setroute-logo-480.webp` / `setroute-logo-960.webp` are the transparent cut-outs used in the UI (aspect 960:629, background knocked out by an edge flood-fill so the black road interior is kept). Also `icon-192.png`, `../favicon-64.png`, `../apple-touch-icon.png` (S mark only) and `og-image.jpg` (social card). Never redraw, recolor, tilt or crop the wordmark; use `BrandLogo`.

Surfaces (all share one world):

| Route | Surface | Mode | Motion budget |
|---|---|---|---|
| `/` · `/app` | Fan flow: Lineup → Program → Hartă (3D map + ranking + route pass) | Operate | Full: Drive, Slap, Flip, Swing, road wipes, 3D fly-over |
| `/qr` | Presenter screen with two scannable QR stickers | Persuade / Experience | Cinematic intro (~4.2s) + idle cruise, replayable |
| `/staff` | Venue manager console (picker + live control panel) | Operate | Calm: Flip numbers, Slap on publish, sliding status |

---

## 1. Color (Full palette on asphalt)

Tokens live in `src/index.css` `@theme`; raw hex for canvas/Three.js lives in `src/design/brand.ts` (`BRAND`).

| Token | Hex | Role |
|---|---|---|
| `asphalt` | `#121212` | Page ground, with a fixed halftone dot screen + grain |
| `asphalt-raised` / `asphalt-high` | `#1C1C1E` / `#2A2A2D` | Inset surfaces, inactive signs |
| `paper` / `paper-dim` | `#FBF8F2` / `#E9E4DA` | Sticker faces, die-cut edges, inner panels |
| `lane` | `#F2EFE8` | Primary text on asphalt, dashed lane lines |
| `ink` / `ink-2` | `#121212` / `#A8A39A` | Text on stickers / secondary text on asphalt |
| `pink` | `#FF3E8E` | Brand, selected artists, headlines, Main Stage, Merch |
| `ultramarine` | `#2E33E6` | Logo outline, focus ring, Side Stage, Entertainment, stamps |
| `arrow` | `#2DBE4E` | **The only primary action**; LIVE; "fits"; route lines |
| `signal` | `#FFD23F` | Warnings, caution tape, budget sign, Pulse Stage, Food |
| `mint` | `#7CF0A6` | Bar & Chill |
| `stop` | `#FF5A1F` | Blocked / doesn't fit / errors (always with the stop-sign icon) |

Rules:
- Text on pink, green, yellow, mint and stop is always `ink` (5.6:1 to 12:1). White text only on ultramarine (7.7:1).
- Green means go. It is never decorative and never used for a stage.
- `night-*` names in `@theme` are legacy aliases mapped onto the palette above; don't use them in new code.

## 2. Typography (self-hosted via `@fontsource`)

| Role | Face | Usage |
|---|---|---|
| Display | **Bagel Fat One** (`font-display`, `BubbleText`) | Screen headlines and sheet titles. Pink fill + ultramarine ring + paper die-cut ring (`BUBBLE_SHADOW`), echoing the logo lettering. The logo itself is always the artwork, never typeset |
| UI / body | **Overpass Variable** (`font-sans`) | Open-source Highway Gothic: all UI text, extrabold for sign labels |
| Data | **Overpass Mono** (`font-mono`, tabular) | Times, minutes, queues, pass codes, zoom % |

Body ≥ 15–16px on mobile, data ≥ 12px. Sign labels are uppercase with 0.06–0.1em tracking.

## 3. Materials & components (`src/components/brand/`)

- **Sticker** (`.sticker` + tone face): paper/pink/green/yellow/blue face, 3px paper die-cut edge, soft offset drop. Deterministic tilt `tiltFor(id)` (±1–2°). Pink stickers get `.crackle` (paper cracks like the logo letters).
- **Road sign** (`.road-sign .sign-{tone}`): colored face, inset contrasting border line, drop shadow. Used for buttons, tabs, budget, free windows, rank numbers, category tiles.
- **Road spine** (`.road-spine`): vertical asphalt road with white edges and a dashed lane. The lineup and program timelines hang stickers off it via connector pins.
- **Stamp** (`.stamp`): ultramarine ink stamp ("NU RATEZ", "PROTEJAT", LIVE status).
- **Caution tape** (`.caution-tape`): overlaps / conflicts.
- **BrandLogo / LogoSticker**: the official artwork (transparent WebP, `srcset` 480/960) for headers, the map loader and the `/qr` stage. The 3D entrance gate carries it as a canvas texture (`createLogoSignTexture`).
- **RoadProgress**: Lineup → Program → Hartă journey strip; the green fill drives between stops.
- **FlipNumber**: odometer digits (baseline-safe, screen readers get the plain value).
- **RoadIcons**: custom 2px-stroke icon set (burger, wheel, WC, cocktail, bag, walk, queue, clock, stop, pin, stage, wave, U-turn, route arrow, LIVE beacon). **No emoji in UI.**

## 4. Motion grammar (`src/design/motion.ts`)

| Verb | Spec | Where |
|---|---|---|
| **Drive** | `cubic-bezier(.65,0,.35,1)`, 0.6–0.9s, SVG `pathLength` / `clip-path` | Road wipe page transitions, `/qr` logo reveal, 3D route draw-on, RoadProgress fill |
| **Slap** | spring 520 / 22 | Selecting artists (+ stamp thunk), itinerary stops, category tiles, staff LIVE stamp |
| **Flip** | 460ms expo-out per digit | Counts, budgets, minutes, queues |
| **Swing** | spring 140 / 9 from the sign's post | Free-window signs, festival exit sign on `/qr` |

`/qr` intro timeline: the logo appears center stage. The road S rises out of the asphalt behind a green drive line (0.35s), then the "etRoute" lettering wipes in with a slap (1.3s). Both are clipped layers of the same artwork. The logo then travels into the header (2.55s) → exit sign swings (2.95s) → QR stickers peel on from both sides (3.25s / 3.45s) → a QR scan sweep runs every 6.5s. Auto-replays after 90s idle; "Reia intro-ul" replays on demand.

3D map: 1.7s eased fly-over on open, route tubes grow along their length (750ms, staggered), rendering pauses while off-screen.

**Reduced motion:** `useBrandMotion()` swaps every transition for an instant/opacity variant; road wipes and the `/qr` intro are skipped (static poster); decorative CSS loops (`anim-*`) stop. State changes stay visible.

## 5. Accessibility & ergonomics

- Touch targets ≥ 44px (steppers 48px, primary actions 50–58px).
- Global `:focus-visible` ring: 3px ultramarine, 3px offset.
- Venue cards are `<article>`s with separate select and add buttons (no nested interactive elements).
- Live/status messages use `role="status"` / `aria-live="polite"`; route errors use `role="alert"`.
- QR codes are always `#121212` on a pure `#FFFFFF` quiet zone with no overlays at rest.

## 6. Performance

- The 3D map (`MapExplorerView`) is lazy-loaded; first load ships ~332 KB JS instead of ~1 MB.
- Fonts are self-hosted (latin + latin-ext subsets for Romanian diacritics), with no CDN round trip.
