# Design System: SetRoute · "Paper Zine & Ripped Sticker"

> Single source of truth for the SetRoute visual world, grounded strictly in the official logo's 5 physical print inks and tactile paper craft: sunlit textured newsprint, hand-cut cardstock stickers, xerox halftone black roads, creased hot-pink poster lettering, ultramarine rubber stamps, and the green route arrow.

**Logo assets** (`public/brand/`): `setroute-logo-480.webp` (480×316) and `setroute-logo-960.webp` (960×631, aspect `960:631`) are clean transparent cut-outs extracted from the white-ground master artwork with open transparent letter counters (`e`, `R`, `o`, `e`) so the sunlit paper texture shows straight through them. Also `icon-192.png`, `../favicon-64.png`, `../apple-touch-icon.png`, and sunlit-paper `og-image.jpg`. Always render via `BrandLogo` / `LogoSticker`.

| Route | Surface | Mode | Motion budget |
|---|---|---|---|
| `/` · `/app` | Fan flow: Lineup → Program → Hartă (taped 3D map + rankings + serrated Route Pass) | Operate | Full: Drive, Slap, Flip, Swing, ScrollRoadArrow, PaperBurst, Print-Out |
| `/qr` | Entrance projector zine wall with two hand-ripped QR paper pieces | Persuade / Experience | Logo print-in → jagged center paper-rip reveal → masking-taped torn QR pieces (~3.7s, replayable) |
| `/staff` | Venue manager console on sunlit paper | Operate | Calm: Flip numbers, LIVE rubber-stamp slap + PaperBurst |

---

## 1. Color (Strictly Logo-Pure 5-Ink Print Stack)

Tokens live in `src/index.css` `@theme`; raw hex values for canvas/Three.js live in `src/design/brand.ts` (`BRAND`).

| Ink Family | Tokens | Hex | Role |
|---|---|---|---|
| **Paper Stock** | `paper-bg`, `paper`, `paper-dim`, `paper-edge`, `tape` | `#F5F0E4`, `#FFFDF8`, `#EAE3D3`, `#D8CEB8`, `#EFE4C6` | Sunlit newsprint ground, cardstock stickers, torn fiber rims, masking tape |
| **Xerox Ink** | `ink`, `ink-2`, `ink-3`, `asphalt` | `#141414`, `#4B463E`, `#70695E` | Body ink (15.8:1 on paper), halftone road spines, borders, Pulse Stage, Merch, QR modules |
| **SetRoute Pink** | `pink`, `pink-deep`, `pink-soft` | `#FF3E8E`, `#D61B68`, `#FFD6E8` | Creased poster stubs, headlines, Main Stage, Food, Drinks tint, Fan QR scrap, hazard stripes |
| **Ultramarine Ink** | `ultramarine`, `ultramarine-deep`, `ultramarine-soft` | `#2E33E6`, `#1E22B5`, `#DFE2FF` | Logo letter outline, rubber stamps, focus ring, Side Stage, Entertainment, Toalete stamp, Staff QR scrap |
| **Route Green** | `arrow`, `arrow-deep`, `arrow-soft` | `#2DBE4E`, `#1A8A34`, `#D2F6DA` | **Strictly GO / primary CTAs, LIVE beacons, driving route arrow, fits-in-budget verdict** |

Rules:
- Zero extraneous yellow, mint, or orange hues in UI chrome; stages, categories, and warnings differentiate strictly via the 5 logo inks, halftone overlays, ink inversion, and stamp silhouettes.
- Text on pink, pink-soft, and green is always `ink` (`#141414`); text on ultramarine, ink, and pink-deep (`stop`) is `paper` (`#FFFDF8`).

## 2. Typography (Self-Hosted via `@fontsource`)

| Role | Face | Usage |
|---|---|---|
| Display | **Bagel Fat One** (`font-display`, `BubbleText`) | Headlines & dialog titles: hot-pink fill + ultramarine ring + crisp white cut-paper rim + soft ink shadow (`BUBBLE_SHADOW`) |
| UI / Body | **Overpass Variable** (`font-sans`) | Highway Gothic workhorse face; extrabold for signs & ticket titles |
| Data | **Overpass Mono** (`font-mono`, tabular) | Times, budgets, queues, odometer numbers, pass codes, URLs |

## 3. Paper Craft Components (`src/components/brand/`)

- **`RippedPaperCard`** (`PaperEffects.tsx`): Two distinct organic jagged torn-paper SVG polygons (`TORN_OUTER_LEFT` / `TORN_OUTER_RIGHT`) over raw `#FFFDF8` white torn fiber backing + inset printed face + angled **`MaskingTape`** strips + gentle pointer tilt (`useMotionValue` / `useSpring`, zero `useState`).
- **`PaperBurst`** (`PaperEffects.tsx`): GPU-only cut-paper punch confetti pop on artist selection, route confirmation, header logo tap, and staff LIVE publish.
- **`ScrollRoadArrow`** (`PaperEffects.tsx`): Scroll-driven green route arrow (`useScroll` + `useTransform`) riding down the vertical black halftone road spine on Lineup and Program.
- **`PaperTicker`** (`PaperEffects.tsx`): Single printed festival wristband strip at the top of each route (max 1 per page, paused under `prefers-reduced-motion`).
- **`.ticket-stub`** (`ArtistCard.tsx`, `MyScheduleView.tsx`): Perforated concert ticket stub with circular punch notches and vertical dashed tear seam; slaps creased hot-pink `.crackle` + ultramarine `.stamp` (`NU RATEZ` / `PROTEJAT`).
- **Taped 3D Map Diorama** (`MapExplorerView.tsx`): `FestivalMap3DView` pinned directly onto sunlit newsprint with angled top-corner `MaskingTape` strips.
- **Serrated Fast-Pass Receipt** (`MapExplorerView.tsx`): Confirmed multi-stop Queue Pass with `.receipt-tooth-top` / `.receipt-tooth-bottom` tear edges sliding out via `PRINT_OUT` spring physics.

## 4. Motion Grammar (`src/design/motion.ts`)

| Verb | Spec | Where |
|---|---|---|
| **Drive** | `cubic-bezier(.65,0,.35,1)` | Torn-paper + halftone road `RoadWipe`, `/qr` S-road print-in, `RoadProgress`, 3D route tubes |
| **Rip** | `cubic-bezier(.22,1,.36,1)`, 1.05s | `/qr` full-screen poster splitting down jagged center seam & crumpling outward with flying paper scraps |
| **Slap** | spring `520 / 22` | Ticket stub picks, rubber stamps, category tiles, itinerary stops |
| **Print-Out** | spring `260 / 24` | Serrated Fast-Pass Queue receipt sliding out upon route confirmation |
| **Flip** | 460ms expo-out per digit | `FlipNumber` counts, budgets, minutes, queues |
| **Swing** | spring `150 / 10` | Free-window departure signs, promenade wave card, `/qr` NIBIRU exit tag |

**Reduced motion:** `useBrandMotion()` swaps motion variants for opacity/instant equivalents and stops decorative CSS loops (`anim-*`). On `/qr`, `"Rupe foaia din nou"` remains available on explicit user click so the paper-rip showstopper can always be demonstrated on demand.

## 5. Accessibility, Mobile & Performance

- `touch-action: manipulation`, `overflow-x: clip`, `-webkit-text-size-adjust: 100%`, `>= 16px` form inputs, and `interactive-widget=resizes-content` — zero unwanted mobile auto-zoom or double-tap zoom while preserving pinch-to-zoom.
- All touch targets `>= 44px`; global `3px` ultramarine `:focus-visible` ring; QR codes strictly `#141414` on pure `#FFFFFF` quiet zones.
- 3D map (`MapExplorerView`) remains lazy-loaded (~349 kB entry JS, ~685 kB map chunk); self-hosted fonts with zero CDN round-trips.
