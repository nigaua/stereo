import { ArrowRight, Check, GitBranch, Layers, Terminal } from 'lucide-react';
import { Navbar } from '@/components/layout/Navbar';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';

export interface LandingPageProps {
  onOpenApp: () => void;
}

const swatchTokens = [
  { name: 'Canvas', token: '--color-canvas', hex: '#F8F9FA', swatchClass: 'bg-canvas' },
  { name: 'Surface', token: '--color-surface', hex: '#FFFFFF', swatchClass: 'bg-surface' },
  { name: 'Ink', token: '--color-ink', hex: '#14161A', swatchClass: 'bg-ink' },
  { name: 'Accent', token: '--color-accent', hex: '#2F5BD3', swatchClass: 'bg-accent' },
];

const ownershipRows = [
  {
    surface: 'Landing Surface',
    route: '/',
    files: 'src/pages/LandingPage.tsx',
    status: 'Owner A',
    tone: 'accent' as const,
  },
  {
    surface: 'App Workspace',
    route: '/app',
    files: 'src/pages/AppPage.tsx',
    status: 'Owner B',
    tone: 'success' as const,
  },
  {
    surface: 'Design Tokens & Primitives',
    route: 'Shared',
    files: 'DESIGN.md, src/index.css, src/components/ui/*',
    status: 'PR to main',
    tone: 'neutral' as const,
  },
];

const guardrails = [
  'Single brand accent (#2F5BD3) with neutral cool-gray hierarchy',
  'Geist for display/UI copy and Geist Mono with tabular-nums for data',
  '1px structural borders first, neutral whisper shadows second',
  'Zero pure black, zero neon glow effects, zero Inter fallback',
];

export function LandingPage({ onOpenApp }: LandingPageProps) {
  return (
    <div className="flex min-h-dvh flex-col bg-canvas text-ink">
      <Navbar currentPath="/" onNavigate={(path) => (path === '/app' ? onOpenApp() : undefined)} />

      <main className="flex-1">
        {/* Asymmetric Split Hero (7 / 5 ratio) */}
        <section className="border-b border-border bg-surface">
          <div className="mx-auto grid max-w-6xl gap-10 px-4 py-14 sm:px-6 sm:py-20 lg:grid-cols-12 lg:items-center lg:gap-12 lg:px-8">
            <div className="flex flex-col items-start gap-6 lg:col-span-7">
              <Badge tone="accent" className="font-mono">
                DESIGN.md + Vite + Tailwind v4
              </Badge>

              <h1 className="text-[clamp(2.25rem,4.2vw,3.375rem)] font-semibold leading-[1.08] tracking-[-0.03em] text-ink">
                Stereo foundation, calibrated for shipping in parallel.
              </h1>

              <p className="max-w-[56ch] text-base leading-relaxed text-ink-secondary">
                Shared visual tokens, accessible UI primitives, and clean ownership boundaries
                between the landing page and application workspace. Start from a consistent base
                without merge friction.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Button size="lg" onClick={onOpenApp}>
                  Open Workspace
                  <ArrowRight className="h-4 w-4" strokeWidth={1.75} />
                </Button>
                <a
                  href="#tokens"
                  className="inline-flex h-11 items-center rounded-md px-4 text-sm font-medium text-ink-secondary transition-colors duration-150 hover:bg-surface-subtle hover:text-ink"
                >
                  Inspect tokens
                </a>
              </div>
            </div>

            {/* Live Token Specimen Card */}
            <div className="lg:col-span-5">
              <Card elevated className="overflow-hidden">
                <div className="flex items-center justify-between border-b border-border bg-surface-subtle/60 px-5 py-3">
                  <span className="font-mono text-xs font-medium text-ink-secondary">
                    src/index.css
                  </span>
                  <Badge tone="success">Synced</Badge>
                </div>

                <CardContent className="flex flex-col gap-5 pt-5">
                  <div className="grid grid-cols-2 gap-3">
                    {swatchTokens.map((item) => (
                      <div
                        key={item.token}
                        className="flex items-center gap-3 rounded-md border border-border bg-canvas p-2.5"
                      >
                        <span
                          className={`h-8 w-8 shrink-0 rounded-sm border border-border-strong ${item.swatchClass}`}
                          aria-hidden="true"
                        />
                        <div className="min-w-0">
                          <p className="truncate text-xs font-semibold text-ink">{item.name}</p>
                          <p className="font-mono text-[11px] tabular-nums text-ink-muted">
                            {item.hex}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="rounded-md border border-border bg-canvas p-4">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-sm font-semibold tracking-[-0.015em] text-ink">
                        Geist + Geist Mono
                      </span>
                      <span className="font-mono text-xs tabular-nums text-ink-muted">
                        16px / 1.6
                      </span>
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed text-ink-secondary">
                      Crisp UI labels paired with tabular monospace numbers for metrics, branches,
                      and build artifacts.
                    </p>
                  </div>
                </CardContent>
              </Card>
            </div>
          </div>
        </section>

        {/* Asymmetric 2-Column Section: Parallel Ownership + Design Guardrails */}
        <section id="ownership" className="mx-auto max-w-6xl px-4 py-14 sm:px-6 sm:py-20 lg:px-8">
          <div className="grid gap-8 lg:grid-cols-12">
            <div className="lg:col-span-7">
              <Card>
                <CardHeader>
                  <div className="flex items-center gap-2 text-ink-muted">
                    <GitBranch className="h-4 w-4" strokeWidth={1.75} />
                    <span className="font-mono text-xs uppercase tracking-wider">
                      Parallel Git Layout
                    </span>
                  </div>
                  <CardTitle>Separate surfaces to avoid merge conflicts</CardTitle>
                  <CardDescription>
                    Split branches by page boundary while consuming identical tokens and UI
                    primitives.
                  </CardDescription>
                </CardHeader>
                <CardContent className="pt-0">
                  <div className="divide-y divide-border rounded-md border border-border">
                    {ownershipRows.map((row) => (
                      <div
                        key={row.surface}
                        className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <p className="text-sm font-semibold text-ink">{row.surface}</p>
                            <span className="font-mono text-xs text-ink-muted">{row.route}</span>
                          </div>
                          <p className="mt-0.5 truncate font-mono text-xs text-ink-secondary">
                            {row.files}
                          </p>
                        </div>
                        <Badge tone={row.tone} className="w-fit shrink-0">
                          {row.status}
                        </Badge>
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>
            </div>

            <div id="tokens" className="flex flex-col gap-6 lg:col-span-5">
              <Card>
                <CardHeader>
                  <div className="flex items-center gap-2 text-ink-muted">
                    <Layers className="h-4 w-4" strokeWidth={1.75} />
                    <span className="font-mono text-xs uppercase tracking-wider">
                      DESIGN.md Rules
                    </span>
                  </div>
                  <CardTitle>Enforced visual guardrails</CardTitle>
                </CardHeader>
                <CardContent className="pt-0">
                  <ul className="flex flex-col gap-3">
                    {guardrails.map((rule) => (
                      <li key={rule} className="flex items-start gap-2.5 text-sm text-ink-secondary">
                        <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-sm bg-accent-soft text-accent">
                          <Check className="h-3.5 w-3.5" strokeWidth={2} />
                        </span>
                        <span>{rule}</span>
                      </li>
                    ))}
                  </ul>
                </CardContent>
              </Card>

              <Card className="bg-surface-subtle/60">
                <CardContent className="flex items-start gap-3 p-5">
                  <Terminal className="mt-0.5 h-4 w-4 shrink-0 text-ink-secondary" strokeWidth={1.75} />
                  <div className="min-w-0 text-xs leading-relaxed text-ink-secondary">
                    <p className="font-medium text-ink">Teammate onboarding</p>
                    <p className="mt-1 font-mono text-[11px] text-ink-secondary">
                      git clone https://github.com/nigaua/stereo.git &amp;&amp; npm install &amp;&amp; npm run dev
                    </p>
                  </div>
                </CardContent>
              </Card>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-border bg-surface">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-6 text-xs text-ink-muted sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
          <span className="font-medium text-ink-secondary">Stereo</span>
          <span className="font-mono tabular-nums">
            Vite + React + Tailwind v4 &middot; Deployed on Vercel
          </span>
        </div>
      </footer>
    </div>
  );
}
