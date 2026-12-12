# Stereo

Modern Product SaaS foundation built with **Vite + React + TypeScript + Tailwind CSS v4**, backed by a shared [DESIGN.md](./DESIGN.md) design system and auto-deployed on Vercel.

## Quickstart

```bash
git clone https://github.com/nigaua/stereo.git
cd stereo
npm install
npm run dev
```

## Scripts

- `npm run dev` — start local Vite dev server (`http://localhost:5173`)
- `npm run typecheck` — run TypeScript strict check
- `npm run build` — typecheck and build production bundle into `dist/`
- `npm run preview` — preview the production build locally

## Parallel Team Workflow

1. Read [DESIGN.md](./DESIGN.md) before adding colors, fonts, or new UI primitives.
2. Create a dedicated feature branch instead of committing directly to `main`:
   ```bash
   git checkout -b feat/your-feature
   ```
3. Split work by route boundary to minimize merge conflicts:
   - **Landing (`/`):** `src/pages/LandingPage.tsx`
   - **Workspace (`/app`):** `src/pages/AppPage.tsx`
   - **Shared tokens & UI:** `DESIGN.md`, `src/index.css`, `src/components/ui/*`
4. Open a Pull Request into `main`. Merging to `main` deploys automatically to Vercel (`stereo-hackstage`).
