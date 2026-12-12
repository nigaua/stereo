import { motion } from 'motion/react';
import {
  Activity,
  ArrowLeftRight,
  Footprints,
  LayoutDashboard,
  RotateCcw,
  Sliders,
} from 'lucide-react';
import { FestivalMap3D } from '@/components/map/FestivalMap3D';
import type { AppRoute } from '@/components/layout/TopChrome';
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

export interface OrganizerDashboardPageProps {
  subRoute: '/organizer' | '/organizer/simulator' | '/organizer/engine';
  onNavigate: (route: AppRoute) => void;
}

export function OrganizerDashboardPage({
  subRoute,
  onNavigate,
}: OrganizerDashboardPageProps) {
  const { state, cancelBooking, sendWalkIns, resetScenario } = useFestival();
  const metrics = computeSponsorMetrics(state);

  const subTabs: Array<{
    route: '/organizer' | '/organizer/simulator' | '/organizer/engine';
    label: string;
    icon: typeof LayoutDashboard;
  }> = [
    { route: '/organizer', label: 'Command Center', icon: LayoutDashboard },
    { route: '/organizer/simulator', label: 'World Simulator (Cozi & Orar)', icon: Sliders },
    { route: '/organizer/engine', label: 'Swap Engine & Audit Log', icon: Activity },
  ];

  const activeWaiting = state.standbyRequests.filter(
    (r) => r.status === 'waiting' || r.status === 'offered',
  );

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
      {/* Header + Sub-View Segmented Switcher */}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-[-0.025em] text-ink">
            Organizer &amp; Sponsor Operations
          </h1>
          <p className="mt-0.5 text-sm text-ink-secondary">
            Stare partajată în timp real: sesiuni, restaurante, grupuri în așteptare și
            redistribuire cu dublu-consimțământ.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center rounded-xl border border-border bg-surface p-1 shadow-sm">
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
                      layoutId="organizer-subtab-pill"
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

      {/* Live Operational Strip */}
      <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-border bg-surface px-4 py-3 shadow-sm">
          <p className="text-xs text-ink-muted">Locuri rezervate activ</p>
          <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-ink">
            {metrics.totalBookedPlaces}
          </p>
        </div>
        <div className="rounded-xl border border-border bg-surface px-4 py-3 shadow-sm">
          <p className="text-xs text-ink-muted">Vizite verificate la cod</p>
          <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-success">
            {metrics.verifiedVisits}
          </p>
        </div>
        <div className="rounded-xl border border-border bg-surface px-4 py-3 shadow-sm">
          <p className="text-xs text-ink-muted">Recuperate din Standby / Swap</p>
          <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-accent">
            {metrics.standbyRecoveredBooked}
          </p>
        </div>
        <div className="rounded-xl border border-border bg-surface px-4 py-3 shadow-sm">
          <p className="text-xs text-ink-muted">Ocupate direct de Walk-ins</p>
          <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-ink">
            {metrics.walkInDirectPlaces}
          </p>
        </div>
      </div>

      {subRoute === '/organizer/simulator' ? (
        <WorldSimulatorPanel />
      ) : subRoute === '/organizer/engine' ? (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Active & Historical Swap Offers */}
          <div className="flex flex-col gap-4 lg:col-span-6">
            <h2 className="text-base font-semibold text-ink">
              Decizii de redistribuire &amp; oferte ({state.offers.length})
            </h2>
            {state.offers.length === 0 ? (
              <Card>
                <CardContent className="p-5 text-sm text-ink-secondary">
                  Nicio ofertă generată încă. Când o gașcă intră în Standby și se eliberează un
                  slot (ex. anulare Group C la West 19:20), motorul evaluează întâi walk-ins și
                  potrivirea directă, apoi rocada voluntară în 1 pas.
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
                            Mover: {offer.moverAccepted ? 'Confirmat' : 'În așteptare'}
                          </span>
                          <span>·</span>
                          <span>
                            Standby: {offer.standbyAccepted ? 'Confirmat' : 'În așteptare'}
                          </span>
                        </div>
                      )}
                    </CardContent>
                  </Card>
                );
              })
            )}
          </div>

          {/* Chronological Audit Trail */}
          <div className="flex flex-col gap-4 lg:col-span-6">
            <h2 className="text-base font-semibold text-ink">Jurnal complet de sistem (Audit)</h2>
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
        /* Default Command Center View */
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Left 7 Cols: Sessions Table, Restaurants Table & Waiting Standby Reasons */}
          <div className="flex flex-col gap-6 lg:col-span-7">
            {/* Scheduled Booth / Attraction Sessions */}
            <Card>
              <CardContent className="flex flex-col gap-4 p-5">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-semibold text-ink">
                    Sesiuni cu rezervare (Standuri Sponsor &amp; Dome)
                  </h2>
                  <button
                    type="button"
                    onClick={() => onNavigate('/organizer/simulator')}
                    className="text-xs font-medium text-accent hover:underline cursor-pointer"
                  >
                    Deschide toate controalele →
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
                                ? `${free} locuri libere`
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
                                      ? ` · Check-in ${b.verifiedPresentCount}/${b.partySize}`
                                      : ''}
                                    )
                                  </span>
                                );
                              })
                            ) : slot.walkInCount > 0 ? (
                              <span>Ocupat direct de {slot.walkInCount} walk-ins</span>
                            ) : (
                              <span className="text-success font-medium">
                                Disponibil acum pentru alocare sau rocadă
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
                                onClick={() => cancelBooking(b.id, 'Andrew (Operator)')}
                              >
                                Anulează {state.groups.find((g) => g.id === b.groupId)?.name}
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

            {/* Waiting Standby Groups & Why They Cannot Attend Open Places Directly */}
            <Card>
              <CardContent className="flex flex-col gap-3.5 p-5">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-semibold text-ink">
                    Grupuri în Standby &amp; Motivul blocajului direct
                  </h2>
                  <Badge tone={activeWaiting.length > 0 ? 'accent' : 'neutral'}>
                    {activeWaiting.length} active
                  </Badge>
                </div>

                {activeWaiting.length === 0 ? (
                  <p className="text-xs text-ink-secondary">
                    Niciun grup în așteptare în acest moment. Când un grup apasă „Anunță-mă când
                    încăpem toți 4” în `/fan`, apare instant aici împreună cu analiza de timp.
                  </p>
                ) : (
                  <div className="divide-y divide-border rounded-lg border border-border">
                    {activeWaiting.map((req) => {
                      const grp = state.groups.find((g) => g.id === req.groupId);
                      return (
                        <div key={req.id} className="flex flex-col gap-1 p-3.5">
                          <div className="flex items-center justify-between">
                            <span className="text-sm font-semibold text-ink">
                              {grp?.name} ({req.partySize} persoane)
                            </span>
                            <Badge tone={req.status === 'offered' ? 'accent' : 'warning'}>
                              {req.status === 'offered'
                                ? 'Ofertă în așteptare acord'
                                : 'Caută slot compatibil'}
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

            {/* Dynamic Queue Restaurants & Attractions Snapshot */}
            <Card>
              <CardContent className="flex flex-col gap-3.5 p-5">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-semibold text-ink">
                    Restaurante &amp; Atracții cu coadă live
                  </h2>
                  <button
                    type="button"
                    onClick={() => onNavigate('/organizer/simulator')}
                    className="text-xs font-medium text-accent hover:underline cursor-pointer"
                  >
                    Editează cozile &amp; locurile →
                  </button>
                </div>
                <div className="grid gap-3 sm:grid-cols-3">
                  {state.venues
                    .filter((v) => v.mode === 'queue')
                    .map((v) => (
                      <div
                        key={v.id}
                        className="rounded-lg border border-border bg-canvas p-3"
                      >
                        <p className="truncate text-xs font-semibold text-ink">{v.name}</p>
                        <p className="mt-1 font-mono text-xs tabular-nums text-ink-secondary">
                          {v.openSeats}/{v.totalSeats} libere · {v.queueWaitMinutes}m coadă
                        </p>
                      </div>
                    ))}
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Right 5 Cols: 3D Operational Map + Recent Live Feed */}
          <div className="flex flex-col gap-5 lg:col-span-5">
            <FestivalMap3D state={state} compact />

            <Card>
              <CardContent className="flex flex-col gap-3 p-5">
                <h2 className="text-sm font-semibold text-ink">Activitate recentă</h2>
                <div className="flex flex-col gap-2.5">
                  {state.auditLog.slice(0, 5).map((item) => (
                    <div
                      key={item.id}
                      className="border-b border-border pb-2.5 last:border-b-0 last:pb-0"
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-ink">{item.title}</span>
                        <span className="font-mono text-[11px] text-ink-muted">
                          {formatHHMM(item.timestampMinutes)}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11px] leading-relaxed text-ink-secondary">
                        {item.detail}
                      </p>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
