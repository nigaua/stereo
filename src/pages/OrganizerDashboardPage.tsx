import { motion } from 'motion/react';
import { QRCodeSVG } from 'qrcode.react';
import {
  Activity,
  ArrowLeftRight,
  ArrowUpRight,
  Clock,
  Footprints,
  LayoutDashboard,
  QrCode,
  Radio,
  RotateCcw,
  Sliders,
} from 'lucide-react';
import { FestivalMap3D } from '@/components/map/FestivalMap3D';
import { WorldSimulatorPanel } from '@/components/organizer/WorldSimulatorPanel';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent } from '@/components/ui/Card';
import { formatHHMM } from '@/data/festivalMapGeo';
import { computeSponsorMetrics } from '@/engine/redistributionEngine';
import { explainStandbyBlockers, getSlotRemainingCapacity } from '@/engine/routingSolver';
import { useFestival } from '@/store/festivalStore';
import { cn } from '@/lib/cn';

const SPRING = { type: 'spring' as const, bounce: 0, duration: 0.34 };

export type OrganizerTab =
  | '/organizer'
  | '/organizer/totems'
  | '/organizer/simulator'
  | '/organizer/engine';

export interface OrganizerDashboardPageProps {
  subRoute: OrganizerTab;
  onNavigate: (route: OrganizerTab) => void;
}

export function OrganizerDashboardPage({
  subRoute,
  onNavigate,
}: OrganizerDashboardPageProps) {
  const { state, syncMode, peerCount, cancelBooking, sendWalkIns, resetScenario } =
    useFestival();
  const metrics = computeSponsorMetrics(state);

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://stereo-hackstage.vercel.app';

  const totemPosters = [
    {
      title: 'Totem #01 · Promenade Side Stage',
      subtitle: 'Scanează cu telefonul — intri ca festivalier aflat la Side Stage',
      url: `${origin}/?totem=solaris-side`,
      badge: 'QR Totem Fan',
    },
    {
      title: 'Totem #02 · Central Promenade Plaza',
      subtitle: 'Scanează cu telefonul — intri din zona centrală (restaurante & standuri)',
      url: `${origin}/?totem=central-plaza`,
      badge: 'QR Totem Fan',
    },
    {
      title: 'Pass Activ · Gașca cu rezervare la East 19:50',
      subtitle: 'Deschide pe al 2-lea telefon biletul flexibil deja rezervat la 19:50',
      url: `${origin}/?join=group-andrew`,
      badge: 'Telefon #2 (Swap)',
    },
    {
      title: 'Terminal Poartă · Crew Gate Scanner',
      subtitle: 'Deschide aplicația mobilă de scanare pentru staff-ul de la intrare',
      url: `${origin}/staff`,
      badge: 'QR Staff',
    },
  ];

  const subTabs: Array<{
    route: OrganizerTab;
    label: string;
    icon: typeof LayoutDashboard;
  }> = [
    { route: '/organizer', label: 'Command Center', icon: LayoutDashboard },
    { route: '/organizer/totems', label: 'Totem QR Posters', icon: QrCode },
    { route: '/organizer/simulator', label: 'World Telemetry', icon: Sliders },
    { route: '/organizer/engine', label: 'Swap & Audit', icon: Activity },
  ];

  const activeWaiting = state.standbyRequests.filter(
    (r) => r.status === 'waiting' || r.status === 'offered',
  );

  return (
    <div className="min-h-dvh bg-canvas text-ink">
      {/* Isolated Backoffice Header (Never shown on Fan QR app) */}
      <header className="translucent-chrome sticky top-0 z-30 border-b border-border">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-ink font-mono text-xs font-bold text-white">
              SR
            </span>
            <div>
              <span className="text-sm font-semibold tracking-[-0.015em] text-ink">
                SetRoute Backoffice
              </span>
              <span className="ml-2 hidden font-mono text-xs text-ink-muted sm:inline">
                Operations &amp; Sponsor Telemetry
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span className="hidden items-center gap-1.5 rounded-md border border-border bg-surface px-2.5 py-1 font-mono text-xs text-ink-secondary sm:inline-flex">
              <Radio
                className={cn(
                  'h-3 w-3',
                  syncMode === 'cloud-realtime' ? 'text-success' : 'text-accent',
                )}
                strokeWidth={2}
              />
              {syncMode === 'cloud-realtime'
                ? `Realtime · ${peerCount} ecrane`
                : 'Local Tab Sync'}
            </span>

            <span className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface px-2.5 py-1 font-mono text-xs font-semibold tabular-nums text-ink">
              <Clock className="h-3.5 w-3.5 text-accent" strokeWidth={1.85} />
              {formatHHMM(state.clockMinutes)}
            </span>

            <Button
              variant="secondary"
              size="sm"
              onClick={() => resetScenario('pitch-1905')}
            >
              <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.85} />
              Reset 19:05
            </Button>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
        {/* Sub-Navigation */}
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center rounded-xl border border-border bg-surface p-1 shadow-sm">
            {subTabs.map((tab) => {
              const active = subRoute === tab.route;
              const Icon = tab.icon;
              return (
                <button
                  key={tab.route}
                  type="button"
                  onClick={() => onNavigate(tab.route)}
                  className={cn(
                    'relative flex min-h-[36px] items-center gap-1.5 rounded-lg px-3 text-xs font-medium cursor-pointer transition-colors',
                    active ? 'text-white' : 'text-ink-secondary hover:text-ink',
                  )}
                >
                  {active ? (
                    <motion.span
                      layoutId="organizer-v2-pill"
                      transition={SPRING}
                      className="absolute inset-0 rounded-lg bg-ink"
                    />
                  ) : null}
                  <span className="relative z-10 flex items-center gap-1.5">
                    <Icon className="h-3.5 w-3.5" strokeWidth={1.85} />
                    <span>{tab.label}</span>
                  </span>
                </button>
              );
            })}
          </div>

          <a
            href="/?totem=solaris-side"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-lg border border-border-strong bg-surface px-3 py-2 text-xs font-medium text-ink shadow-sm hover:bg-surface-subtle"
          >
            Deschide experiența QR Fan în tab nou
            <ArrowUpRight className="h-3.5 w-3.5 text-accent" strokeWidth={1.85} />
          </a>
        </div>

        {/* KPI Summary Strip */}
        <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-5">
          <div className="rounded-xl border border-border bg-surface px-4 py-3 shadow-sm">
            <p className="text-xs text-ink-muted">Locuri rezervate</p>
            <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-ink">
              {metrics.totalBookedPlaces}
            </p>
          </div>
          <div className="rounded-xl border border-border bg-surface px-4 py-3 shadow-sm">
            <p className="text-xs text-ink-muted">Prezenți verificați</p>
            <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-success">
              {metrics.verifiedVisits}
            </p>
          </div>
          <div className="rounded-xl border border-border bg-surface px-4 py-3 shadow-sm">
            <p className="text-xs text-ink-muted">Găști în Standby</p>
            <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-warning">
              {metrics.waitingGroupsCount}
            </p>
          </div>
          <div className="rounded-xl border border-border bg-surface px-4 py-3 shadow-sm">
            <p className="text-xs text-ink-muted">Recuperate prin Swap</p>
            <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-accent">
              {metrics.standbyRecoveredBooked}
            </p>
          </div>
          <div className="rounded-xl border border-border bg-surface px-4 py-3 shadow-sm">
            <p className="text-xs text-ink-muted">Walk-ins direcți</p>
            <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-ink">
              {metrics.walkInDirectPlaces}
            </p>
          </div>
        </div>

        {/* TAB: TOTEM QR POSTERS */}
        {subRoute === '/organizer/totems' ? (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {totemPosters.map((poster) => (
              <Card key={poster.title} elevated>
                <CardContent className="flex h-full flex-col items-center justify-between gap-4 p-5 text-center">
                  <div className="flex flex-col items-center gap-1.5">
                    <Badge tone="accent">{poster.badge}</Badge>
                    <h2 className="mt-1 text-sm font-semibold text-ink">{poster.title}</h2>
                    <p className="text-xs leading-relaxed text-ink-secondary">
                      {poster.subtitle}
                    </p>
                  </div>

                  <div className="rounded-2xl border border-border bg-white p-3.5 shadow-sm">
                    <QRCodeSVG value={poster.url} size={164} level="M" />
                  </div>

                  <a
                    href={poster.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-mono text-xs font-medium text-accent hover:underline"
                  >
                    Deschide link-ul
                    <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={1.85} />
                  </a>
                </CardContent>
              </Card>
            ))}
          </div>
        ) : subRoute === '/organizer/simulator' ? (
          <WorldSimulatorPanel />
        ) : subRoute === '/organizer/engine' ? (
          <div className="grid gap-6 lg:grid-cols-12">
            <div className="flex flex-col gap-4 lg:col-span-6">
              <h2 className="text-base font-semibold text-ink">
                Tranzacții de redistribuire ({state.offers.length})
              </h2>
              {state.offers.length === 0 ? (
                <Card>
                  <CardContent className="p-5 text-sm text-ink-secondary">
                    Nicio rocadă activă încă. Când un fan scanează totemul și intră în Standby,
                    orice anulare declanșează instant căutarea de potrivire directă sau rocadă în 2
                    pași.
                  </CardContent>
                </Card>
              ) : (
                state.offers.map((offer) => {
                  const standbyGrp = state.groups.find((g) => g.id === offer.standbyGroupId);
                  const moverGrp = offer.moverGroupId
                    ? state.groups.find((g) => g.id === offer.moverGroupId)
                    : undefined;
                  return (
                    <Card key={offer.id}>
                      <CardContent className="flex flex-col gap-2.5 p-5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink">
                            <ArrowLeftRight className="h-4 w-4 text-accent" strokeWidth={1.85} />
                            {offer.kind === 'two-group-swap'
                              ? `${moverGrp?.name} ⇄ ${standbyGrp?.name}`
                              : `Direct Standby → ${standbyGrp?.name}`}
                          </span>
                          <Badge
                            tone={
                              offer.status === 'completed'
                                ? 'success'
                                : offer.status === 'pending'
                                  ? 'accent'
                                  : 'warning'
                            }
                          >
                            {offer.status}
                          </Badge>
                        </div>
                        <p className="text-xs leading-relaxed text-ink-secondary">
                          {offer.standbySummary}
                        </p>
                        {offer.resolutionReason ? (
                          <p className="rounded-md bg-canvas px-3 py-2 font-mono text-[11px] text-ink">
                            {offer.resolutionReason}
                          </p>
                        ) : (
                          <div className="flex gap-2 font-mono text-[11px] text-ink-muted">
                            <span>
                              Mover: {offer.moverAccepted ? 'Confirmat' : 'Așteaptă'}
                            </span>
                            <span>·</span>
                            <span>
                              Standby: {offer.standbyAccepted ? 'Confirmat' : 'Așteaptă'}
                            </span>
                          </div>
                        )}
                      </CardContent>
                    </Card>
                  );
                })
              )}
            </div>

            <div className="flex flex-col gap-4 lg:col-span-6">
              <h2 className="text-base font-semibold text-ink">Jurnal Audit Live</h2>
              <div className="divide-y divide-border rounded-xl border border-border bg-surface shadow-sm">
                {state.auditLog.map((entry) => (
                  <div key={entry.id} className="flex flex-col gap-1 p-4">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-ink">{entry.title}</span>
                      <span className="font-mono text-[11px] tabular-nums text-ink-muted">
                        {formatHHMM(entry.timestampMinutes)}
                      </span>
                    </div>
                    <p className="text-xs leading-relaxed text-ink-secondary">{entry.detail}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : (
          /* COMMAND CENTER VIEW */
          <div className="grid gap-6 lg:grid-cols-12">
            <div className="flex flex-col gap-6 lg:col-span-7">
              <Card>
                <CardContent className="flex flex-col gap-4 p-5">
                  <div className="flex items-center justify-between">
                    <h2 className="text-base font-semibold text-ink">
                      Sesiuni Standuri &amp; Atracții
                    </h2>
                    <button
                      type="button"
                      onClick={() => onNavigate('/organizer/simulator')}
                      className="text-xs font-medium text-accent hover:underline cursor-pointer"
                    >
                      Modifică parametrii →
                    </button>
                  </div>

                  <div className="divide-y divide-border rounded-lg border border-border">
                    {state.slots.map((slot) => {
                      const venue = state.venues.find((v) => v.id === slot.venueId);
                      const free = getSlotRemainingCapacity(state, slot);
                      const slotBookings = state.bookings.filter(
                        (b) => b.slotId === slot.id && b.status !== 'cancelled',
                      );

                      return (
                        <div
                          key={slot.id}
                          className="flex flex-wrap items-center justify-between gap-3 p-3.5"
                        >
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="text-sm font-semibold text-ink">
                                {venue?.name}
                              </span>
                              <span className="font-mono text-xs tabular-nums text-ink-secondary">
                                {formatHHMM(slot.startMinutes)}–{formatHHMM(slot.endMinutes)}
                              </span>
                              <Badge tone={free > 0 ? 'success' : 'neutral'}>
                                {free > 0
                                  ? `${free} libere`
                                  : `${slot.capacity}/${slot.capacity} ocupat`}
                              </Badge>
                            </div>

                            <div className="mt-1 text-xs text-ink-secondary">
                              {slotBookings.length > 0 ? (
                                slotBookings.map((b) => {
                                  const grp = state.groups.find((g) => g.id === b.groupId);
                                  return (
                                    <span key={b.id} className="mr-3">
                                      <strong>{grp?.name}</strong> ({b.partySize} pers ·{' '}
                                      <span className="font-mono">{b.passCode}</span>
                                      {b.status === 'checked-in'
                                        ? ` · Verificat ${b.verifiedPresentCount}/${b.partySize}`
                                        : ''}
                                      )
                                    </span>
                                  );
                                })
                              ) : slot.walkInCount > 0 ? (
                                <span>Ocupat direct de {slot.walkInCount} walk-ins</span>
                              ) : (
                                <span className="font-medium text-success">
                                  Disponibil acum
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center gap-2">
                            {slotBookings.map((b) =>
                              b.status === 'active' ? (
                                <Button
                                  key={b.id}
                                  variant="secondary"
                                  size="sm"
                                  onClick={() => cancelBooking(b.id, 'Operator')}
                                >
                                  Anulează
                                </Button>
                              ) : null,
                            )}
                            {free > 0 && venue ? (
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => sendWalkIns(venue.id, free, slot.id)}
                              >
                                <Footprints className="h-3.5 w-3.5" strokeWidth={1.75} />
                                +{free} Walk-ins
                              </Button>
                            ) : null}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardContent className="flex flex-col gap-3.5 p-5">
                  <div className="flex items-center justify-between">
                    <h2 className="text-base font-semibold text-ink">
                      Găști în Standby &amp; De ce nu pot lua direct locurile libere
                    </h2>
                    <Badge tone={activeWaiting.length > 0 ? 'accent' : 'neutral'}>
                      {activeWaiting.length} active
                    </Badge>
                  </div>

                  {activeWaiting.length === 0 ? (
                    <p className="text-xs text-ink-secondary">
                      Nicio gașcă în Standby acum. Scanează un QR din tab-ul „Totem QR Posters” și
                      apasă „Anunță-mă când încăpem toți 4” pe un stand plin.
                    </p>
                  ) : (
                    <div className="divide-y divide-border rounded-lg border border-border">
                      {activeWaiting.map((req) => {
                        const grp = state.groups.find((g) => g.id === req.groupId);
                        const zone = grp
                          ? state.zones.find((z) => z.id === grp.currentZoneId)
                          : undefined;
                        return (
                          <div key={req.id} className="flex flex-col gap-1 p-3.5">
                            <div className="flex items-center justify-between">
                              <span className="text-sm font-semibold text-ink">
                                {grp?.name} ({req.partySize} pers · la {zone?.shortName})
                              </span>
                              <Badge tone={req.status === 'offered' ? 'accent' : 'warning'}>
                                {req.status === 'offered' ? 'Ofertă activă' : 'În așteptare'}
                              </Badge>
                            </div>
                            <p className="text-xs text-ink-secondary">
                              {explainStandbyBlockers(state, req.groupId)}
                            </p>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>

            <div className="flex flex-col gap-5 lg:col-span-5">
              <FestivalMap3D state={state} theme="night" compact />

              <Card>
                <CardContent className="flex flex-col gap-3 p-5">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-semibold text-ink">
                      Restaurante &amp; Cozi Live
                    </h2>
                    <button
                      type="button"
                      onClick={() => onNavigate('/organizer/simulator')}
                      className="text-xs font-medium text-accent hover:underline cursor-pointer"
                    >
                      Editează cozile →
                    </button>
                  </div>
                  <div className="divide-y divide-border rounded-lg border border-border">
                    {state.venues
                      .filter((v) => v.mode === 'queue')
                      .map((v) => (
                        <div
                          key={v.id}
                          className="flex items-center justify-between px-3.5 py-2.5 text-xs"
                        >
                          <span className="font-medium text-ink">{v.name}</span>
                          <span className="font-mono tabular-nums text-ink-secondary">
                            {v.openSeats}/{v.totalSeats} libere · {v.queueWaitMinutes}m coadă
                          </span>
                        </div>
                      ))}
                  </div>
                </CardContent>
              </Card>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
