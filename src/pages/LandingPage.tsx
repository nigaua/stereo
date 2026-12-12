import { motion } from 'motion/react';
import {
  ArrowRight,
  ArrowUpRight,
  Clock,
  Compass,
  LayoutDashboard,
  ScanLine,
  Sliders,
} from 'lucide-react';
import { FestivalMap3D } from '@/components/map/FestivalMap3D';
import type { AppRoute } from '@/components/layout/TopChrome';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent } from '@/components/ui/Card';
import { formatHHMM } from '@/data/festivalMapGeo';
import { computeSponsorMetrics } from '@/engine/redistributionEngine';
import { useFestival } from '@/store/festivalStore';

const SPRING = { type: 'spring' as const, bounce: 0, duration: 0.38 };

export interface LandingPageProps {
  onNavigate: (route: AppRoute) => void;
}

export function LandingPage({ onNavigate }: LandingPageProps) {
  const { state } = useFestival();
  const metrics = computeSponsorMetrics(state);

  return (
    <div className="flex min-h-[calc(100dvh-56px)] flex-col bg-canvas text-ink">
      <main className="flex-1">
        {/* Asymmetric Thesis First Viewport — Live Mechanism + 3D Resort Map */}
        <section className="border-b border-border bg-surface">
          <div className="mx-auto grid max-w-7xl gap-10 px-4 py-10 sm:px-6 sm:py-14 lg:grid-cols-12 lg:items-center lg:gap-12 lg:px-8">
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={SPRING}
              className="flex flex-col items-start gap-5 lg:col-span-5"
            >
              <h1 className="text-[clamp(2.15rem,4vw,3.25rem)] font-semibold leading-[1.07] tracking-[-0.03em] text-ink">
                Prinde activitatea dintre concerte fără să pierzi show-ul.
              </h1>

              <p className="max-w-[54ch] text-base leading-relaxed text-ink-secondary">
                SetRoute verifică timpii de mers pe jos, cozile live și cutoff-ul de check-in
                pentru toată gașca. Când singurul slot compatibil e plin, caută o rocadă voluntară
                cu un grup flexibil care preferă să intre mai devreme — protejând ambele rezervări.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Button size="lg" onClick={() => onNavigate('/fan')}>
                  <Compass className="h-4 w-4" strokeWidth={1.85} />
                  Deschide Fan Planner
                  <ArrowRight className="h-4 w-4" strokeWidth={1.85} />
                </Button>
                <Button
                  variant="secondary"
                  size="lg"
                  onClick={() => onNavigate('/organizer')}
                >
                  <LayoutDashboard className="h-4 w-4" strokeWidth={1.85} />
                  Organizer Dashboard
                </Button>
              </div>

              {/* Dark Navy Stage Pitch Block (matching SetRoute Pitch Deck visual language) */}
              <div className="mt-2 w-full rounded-xl bg-ink p-4 text-white shadow-sm">
                <div className="flex items-center justify-between text-xs text-white/70">
                  <span className="font-mono">LIVE STATE · {formatHHMM(state.clockMinutes)}</span>
                  <span className="font-mono tabular-nums">
                    {metrics.totalBookedPlaces} locuri rezervate · {metrics.verifiedVisits} check-ins
                  </span>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-white/90">
                  „Se eliberează patru locuri la 19:20 la un stand video. Noi putem ajunge abia la
                  19:35, dar o altă gașcă de la 19:50 ar intra mai devreme. SetRoute cere acordul
                  ambelor grupuri și ne găsește loc fără să ratăm concertul.”
                </p>
              </div>
            </motion.div>

            {/* Live Interactive 3D Map right in the First Viewport */}
            <div className="lg:col-span-7">
              <FestivalMap3D
                state={state}
                currentGroupZoneId="solaris-side"
                routePreview={{
                  fromZoneId: 'solaris-side',
                  viaZoneId: 'booth-east',
                  toZoneId: 'nebula-arena',
                }}
                onSelectZone={() => onNavigate('/fan')}
              />
            </div>
          </div>
        </section>

        {/* Role Entry Strip — Direct Jump to Every Client & Organizer Screen */}
        <section className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
          <div className="mb-5 flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-xl font-semibold tracking-[-0.02em] text-ink">
              Toate suprafețele aplicației (sincronizate în timp real)
            </h2>
            <span className="font-mono text-xs text-ink-muted">
              Deschide pe două telefoane + laptopul organizatorului
            </span>
          </div>

          <div className="grid gap-4 md:grid-cols-12">
            <Card
              onClick={() => onNavigate('/fan')}
              className="cursor-pointer transition-colors hover:border-accent md:col-span-5"
            >
              <CardContent className="flex h-full flex-col justify-between gap-4 p-5">
                <div>
                  <div className="flex items-center justify-between">
                    <Badge tone="accent">Client · Fan</Badge>
                    <ArrowUpRight className="h-4 w-4 text-ink-muted" strokeWidth={1.75} />
                  </div>
                  <h3 className="mt-3 text-base font-semibold text-ink">
                    Planificator AI, Hartă 3D &amp; Pass QR
                  </h3>
                  <p className="mt-1 text-sm leading-relaxed text-ink-secondary">
                    Input natural în română, traseu 3D calculat între scene, intrare în Standby și
                    acceptare în timp real a ofertelor de redistribuire (`/fan` &amp; `/fan/pass`).
                  </p>
                </div>
                <span className="font-mono text-xs font-medium text-accent">/fan →</span>
              </CardContent>
            </Card>

            <Card
              onClick={() => onNavigate('/organizer')}
              className="cursor-pointer transition-colors hover:border-accent md:col-span-4"
            >
              <CardContent className="flex h-full flex-col justify-between gap-4 p-5">
                <div>
                  <div className="flex items-center justify-between">
                    <Badge tone="neutral">Organizator &amp; Simulator</Badge>
                    <Sliders className="h-4 w-4 text-ink-muted" strokeWidth={1.75} />
                  </div>
                  <h3 className="mt-3 text-base font-semibold text-ink">
                    Command Center &amp; World Telemetry
                  </h3>
                  <p className="mt-1 text-sm leading-relaxed text-ink-secondary">
                    Modifică live cozile la restaurante, locurile libere, anulările, walk-ins,
                    ceasul serii și întârzierile la concerte (`/organizer`).
                  </p>
                </div>
                <span className="font-mono text-xs font-medium text-accent">/organizer →</span>
              </CardContent>
            </Card>

            <Card
              onClick={() => onNavigate('/staff')}
              className="cursor-pointer transition-colors hover:border-accent md:col-span-3"
            >
              <CardContent className="flex h-full flex-col justify-between gap-4 p-5">
                <div>
                  <div className="flex items-center justify-between">
                    <Badge tone="success">Staff &amp; Sponsor</Badge>
                    <ScanLine className="h-4 w-4 text-ink-muted" strokeWidth={1.75} />
                  </div>
                  <h3 className="mt-3 text-base font-semibold text-ink">
                    Gate Check-In &amp; ROI
                  </h3>
                  <p className="mt-1 text-sm leading-relaxed text-ink-secondary">
                    Validează codurile `SR-XXXX`, separă rezervații de cei prezenți efectiv și
                    blochează scanările repetate.
                  </p>
                </div>
                <span className="font-mono text-xs font-medium text-accent">/staff →</span>
              </CardContent>
            </Card>
          </div>
        </section>
      </main>

      <footer className="border-t border-border bg-surface">
        <div className="mx-auto flex max-w-7xl flex-col gap-2 px-4 py-4 text-xs text-ink-muted sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
          <span className="inline-flex items-center gap-2 font-medium text-ink-secondary">
            <span>SetRoute · STEREO Hackstage 04 Live &amp; Festivals</span>
          </span>
          <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
            <Clock className="h-3.5 w-3.5" strokeWidth={1.75} />
            Edi + Andrew · Bucharest
          </span>
        </div>
      </footer>
    </div>
  );
}
