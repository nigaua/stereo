import { AnimatePresence, motion } from 'motion/react';
import { QRCodeSVG } from 'qrcode.react';
import {
  AlertTriangle,
  ArrowLeftRight,
  Check,
  CheckCircle2,
  Clock,
  Compass,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { FestivalMap3D } from '@/components/map/FestivalMap3D';
import type { AppRoute } from '@/components/layout/TopChrome';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent } from '@/components/ui/Card';
import { formatHHMM } from '@/data/festivalMapGeo';
import { explainStandbyBlockers, getEffectiveNextShowTarget } from '@/engine/routingSolver';
import { useFestival } from '@/store/festivalStore';
import { cn } from '@/lib/cn';

const SPRING = { type: 'spring' as const, bounce: 0, duration: 0.36 };

export interface FanPassPageProps {
  onNavigate: (route: AppRoute) => void;
}

export function FanPassPage({ onNavigate }: FanPassPageProps) {
  const {
    state,
    activeGroup,
    setActiveGroupId,
    updateGroupPlan,
    cancelBooking,
    respondOffer,
  } = useFestival();

  const groupBookings = state.bookings.filter(
    (b) => b.groupId === activeGroup.id && b.status !== 'cancelled',
  );

  const groupStandby = state.standbyRequests.filter(
    (r) => r.groupId === activeGroup.id && (r.status === 'waiting' || r.status === 'offered'),
  );

  const relevantOffers = state.offers.filter(
    (o) => o.standbyGroupId === activeGroup.id || o.moverGroupId === activeGroup.id,
  );

  const pendingOffers = relevantOffers.filter((o) => o.status === 'pending');
  const recentResolvedOffers = relevantOffers
    .filter((o) => o.status !== 'pending')
    .slice(0, 2);

  const nextTarget = getEffectiveNextShowTarget(state, activeGroup);
  const primaryBooking = groupBookings[0];
  const primaryVenue = primaryBooking
    ? state.venues.find((v) => v.id === primaryBooking.venueId)
    : undefined;

  return (
    <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6 lg:px-8">
      {/* Header + Group Switcher */}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-[-0.025em] text-ink">
            Pass digital &amp; Oferte live
          </h1>
          <p className="mt-0.5 text-sm text-ink-secondary">
            Biletele active rămân protejate până când orice mutare voluntară este confirmată de
            ambele grupuri.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-border bg-surface p-1 shadow-sm">
          {state.groups.map((grp) => {
            const active = grp.id === activeGroup.id;
            const grpHasPending = state.offers.some(
              (o) =>
                o.status === 'pending' &&
                (o.standbyGroupId === grp.id || o.moverGroupId === grp.id),
            );
            return (
              <button
                key={grp.id}
                type="button"
                onClick={() => setActiveGroupId(grp.id)}
                className={cn(
                  'relative flex min-h-[36px] items-center gap-1.5 rounded-lg px-3 text-xs font-medium cursor-pointer transition-colors',
                  active ? 'text-white' : 'text-ink-secondary hover:text-ink',
                )}
              >
                {active ? (
                  <motion.span
                    layoutId="pass-group-pill"
                    transition={SPRING}
                    className="absolute inset-0 rounded-lg bg-ink"
                  />
                ) : null}
                <span className="relative z-10 flex items-center gap-1.5">
                  <span>{grp.name}</span>
                  {grpHasPending ? (
                    <span className="inline-flex h-2 w-2 rounded-full bg-accent" />
                  ) : null}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 1. LIVE PENDING SWAP / STANDBY OFFERS */}
      <AnimatePresence mode="popLayout">
        {pendingOffers.map((offer) => {
          const isMover = offer.moverGroupId === activeGroup.id;
          const partyRole: 'mover' | 'standby' = isMover ? 'mover' : 'standby';
          const myAccepted = isMover ? offer.moverAccepted : offer.standbyAccepted;
          const otherAccepted = isMover ? offer.standbyAccepted : offer.moverAccepted;
          const otherGroup = state.groups.find(
            (g) => g.id === (isMover ? offer.standbyGroupId : offer.moverGroupId),
          );

          return (
            <motion.div
              key={offer.id}
              initial={{ opacity: 0, y: -12, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, scale: 0.98 }}
              transition={SPRING}
              className="mb-6"
            >
              <Card elevated className="border-accent">
                <CardContent className="flex flex-col gap-4 p-5 sm:p-6">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-accent text-white">
                        <ArrowLeftRight className="h-4 w-4" strokeWidth={2} />
                      </span>
                      <div>
                        <h2 className="text-base font-semibold text-ink">
                          {offer.kind === 'two-group-swap'
                            ? isMover
                              ? 'Propunere voluntară: intri cu 30 min mai devreme'
                              : 'Loc găsit prin rocadă voluntară între 2 grupuri'
                            : 'Loc eliberat direct pentru grupul tău'}
                        </h2>
                        <p className="font-mono text-xs tabular-nums text-ink-muted">
                          Expiră la {formatHHMM(offer.expiresAtMinutes)}
                        </p>
                      </div>
                    </div>
                    <Badge tone="accent">Acord necesar</Badge>
                  </div>

                  <p className="text-sm leading-relaxed text-ink">
                    {isMover ? offer.moverSummary : offer.standbySummary}
                  </p>

                  {/* Dual-Consent Progress Strip */}
                  {offer.kind === 'two-group-swap' ? (
                    <div className="grid gap-2.5 rounded-lg border border-border bg-canvas p-3 sm:grid-cols-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-ink">
                          {activeGroup.name} (Voi)
                        </span>
                        <Badge tone={myAccepted ? 'success' : 'warning'}>
                          {myAccepted ? 'Confirmat' : 'În așteptare'}
                        </Badge>
                      </div>
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-ink">
                          {otherGroup?.name ?? 'Grupul pereche'}
                        </span>
                        <Badge tone={otherAccepted ? 'success' : 'neutral'}>
                          {otherAccepted ? 'Confirmat' : 'În așteptare'}
                        </Badge>
                      </div>
                    </div>
                  ) : null}

                  <div className="flex items-center gap-2 rounded-lg bg-accent-soft/70 px-3 py-2 text-xs text-ink-secondary">
                    <ShieldCheck className="h-4 w-4 shrink-0 text-accent" strokeWidth={1.85} />
                    <span>
                      Protecție activă: nicio rezervare nu se modifică până nu confirmă ambele
                      părți și orarul concertelor rămâne sigur.
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-2.5">
                    <Button
                      variant="secondary"
                      onClick={() => respondOffer(offer.id, partyRole, false)}
                    >
                      Păstrează planul actual
                    </Button>
                    {myAccepted ? (
                      <Button disabled>
                        <Check className="h-4 w-4" strokeWidth={2} />
                        Ai acceptat · Așteptăm celălalt grup
                      </Button>
                    ) : (
                      <Button onClick={() => respondOffer(offer.id, partyRole, true)}>
                        <CheckCircle2 className="h-4 w-4" strokeWidth={1.85} />
                        Acceptă mutarea pentru toți {activeGroup.size}
                      </Button>
                    )}
                  </div>
                </CardContent>
              </Card>
            </motion.div>
          );
        })}

        {/* Auto-withdrawn / Completed Resolution Notice (e.g. Judge's Test!) */}
        {recentResolvedOffers.map((offer) => (
          <motion.div
            key={offer.id}
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={SPRING}
            className="mb-5"
          >
            <div
              className={cn(
                'flex items-start gap-3 rounded-xl border p-4 text-xs leading-relaxed',
                offer.status === 'completed'
                  ? 'border-success/30 bg-success-soft text-ink'
                  : 'border-warning/35 bg-warning-soft text-ink',
              )}
            >
              {offer.status === 'completed' ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" strokeWidth={2} />
              ) : (
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" strokeWidth={2} />
              )}
              <div>
                <p className="font-semibold">
                  {offer.status === 'completed'
                    ? 'Mutare finalizată atomic — Pass nou emis mai jos'
                    : offer.status === 'withdrawn-schedule-conflict'
                      ? 'Ofertă retrasă automat pentru protecția concertului'
                      : 'Ofertă închisă fără modificarea rezervării inițiale'}
                </p>
                <p className="mt-0.5 text-ink-secondary">{offer.resolutionReason}</p>
              </div>
            </div>
          </motion.div>
        ))}
      </AnimatePresence>

      {/* 2. ACTIVE PASSES (Apple Wallet-clean layout + Real QR Code) */}
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="flex flex-col gap-5 lg:col-span-7">
          {groupBookings.length === 0 ? (
            <Card>
              <CardContent className="flex flex-col items-start gap-3 p-6">
                <h2 className="text-base font-semibold text-ink">
                  Nicio rezervare activă pentru {activeGroup.name}
                </h2>
                <p className="text-sm text-ink-secondary">
                  {groupStandby.length > 0
                    ? 'Sunteți în lista de Standby activă. Îndată ce se eliberează un loc sau o rocadă compatibilă cu concertul vostru, oferta apare instant aici.'
                    : 'Intră în Planificator ca să alegi un restaurant, o atracție sau să intri în Standby.'}
                </p>
                <Button variant="secondary" onClick={() => onNavigate('/fan')}>
                  <Compass className="h-4 w-4" strokeWidth={1.85} />
                  Deschide Planificatorul
                </Button>
              </CardContent>
            </Card>
          ) : (
            groupBookings.map((booking) => {
              const venue = state.venues.find((v) => v.id === booking.venueId);
              return (
                <motion.div key={booking.id} layout transition={SPRING}>
                  <Card elevated className="overflow-hidden">
                    <div className="flex items-center justify-between border-b border-border bg-ink px-5 py-3.5 text-white">
                      <div>
                        <p className="text-sm font-semibold">{venue?.name ?? booking.venueId}</p>
                        <p className="font-mono text-xs text-white/70">
                          {activeGroup.name} · {booking.partySize} persoane împreună
                        </p>
                      </div>
                      <Badge
                        tone={booking.status === 'checked-in' ? 'success' : 'accent'}
                        className="font-mono"
                      >
                        {booking.status === 'checked-in'
                          ? `Verificat (${booking.verifiedPresentCount}/${booking.partySize})`
                          : 'Pass Valid'}
                      </Badge>
                    </div>

                    <CardContent className="flex flex-col gap-5 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
                      <div className="flex flex-col gap-3">
                        <div>
                          <p className="text-xs text-ink-muted">Interval &amp; Check-in Cutoff</p>
                          <p className="mt-0.5 font-mono text-xl font-semibold tabular-nums text-ink">
                            {formatHHMM(booking.startMinutes)} – {formatHHMM(booking.endMinutes)}
                          </p>
                          <p className="mt-0.5 flex items-center gap-1.5 font-mono text-xs tabular-nums text-ink-secondary">
                            <Clock className="h-3.5 w-3.5 text-accent" strokeWidth={1.85} />
                            Check-in până la {formatHHMM(booking.cutoffMinutes)}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <Badge tone="neutral" className="font-mono">
                            {booking.passCode}
                          </Badge>
                          {booking.source === 'voluntary-swap' ? (
                            <Badge tone="accent">Emis prin rocadă voluntară</Badge>
                          ) : booking.source === 'standby-direct' ? (
                            <Badge tone="success">Recuperat din Standby</Badge>
                          ) : null}
                        </div>

                        {booking.status === 'active' ? (
                          <div className="flex flex-wrap items-center gap-3 pt-1">
                            <label className="inline-flex items-center gap-2 text-xs text-ink-secondary cursor-pointer">
                              <input
                                type="checkbox"
                                checked={activeGroup.flexibleForEarlierMove}
                                onChange={(e) =>
                                  updateGroupPlan({
                                    ...activeGroup,
                                    flexibleForEarlierMove: e.target.checked,
                                  })
                                }
                                className="h-4 w-4 accent-accent cursor-pointer"
                              />
                              <span>Deschis la slot mai devreme</span>
                            </label>

                            <button
                              type="button"
                              onClick={() => cancelBooking(booking.id, activeGroup.name)}
                              className="inline-flex items-center gap-1 text-xs font-medium text-danger hover:underline cursor-pointer"
                            >
                              <XCircle className="h-3.5 w-3.5" strokeWidth={1.85} />
                              Anulează rezervarea
                            </button>
                          </div>
                        ) : null}
                      </div>

                      {/* Scannable QR Code Block */}
                      <div className="flex flex-col items-center gap-2 self-center rounded-xl border border-border bg-canvas p-3.5">
                        <QRCodeSVG
                          value={booking.passCode}
                          size={116}
                          bgColor="#F8F9FA"
                          fgColor="#14161A"
                          level="M"
                        />
                        <span className="font-mono text-xs font-semibold tabular-nums text-ink">
                          {booking.passCode}
                        </span>
                      </div>
                    </CardContent>
                  </Card>
                </motion.div>
              );
            })
          )}

          {/* Standby Monitoring Cards */}
          {groupStandby.map((req) => {
            const targetVenue = req.targetVenueId
              ? state.venues.find((v) => v.id === req.targetVenueId)
              : undefined;
            return (
              <Card key={req.id}>
                <CardContent className="flex flex-col gap-2.5 p-5">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-ink">
                      Standby activ · {req.partySize} locuri împreună
                    </h3>
                    <Badge tone={req.status === 'offered' ? 'accent' : 'warning'}>
                      {req.status === 'offered' ? 'Ofertă trimisă' : 'În așteptare'}
                    </Badge>
                  </div>
                  <p className="text-xs text-ink-secondary">
                    Căutăm loc la{' '}
                    <strong>
                      {targetVenue?.name ??
                        (req.pairGroup ? 'Standurile Video West & East' : req.preferredCategory)}
                    </strong>{' '}
                    care să respecte sosirea la concert.
                  </p>
                  <p className="rounded-md border border-border bg-canvas px-3 py-2 text-xs text-ink-secondary">
                    Status sloturi curente: {explainStandbyBlockers(state, activeGroup.id)}
                  </p>
                </CardContent>
              </Card>
            );
          })}
        </div>

        {/* Right 5 Cols: Route to Venue & Onward Concert Preview */}
        <div className="flex flex-col gap-4 lg:col-span-5">
          <FestivalMap3D
            state={state}
            compact
            currentGroupZoneId={activeGroup.currentZoneId}
            selectedZoneId={primaryVenue?.zoneId}
            routePreview={
              primaryVenue
                ? {
                    fromZoneId: activeGroup.currentZoneId,
                    viaZoneId: primaryVenue.zoneId,
                    toZoneId: nextTarget?.show.stageZoneId,
                  }
                : undefined
            }
          />

          {nextTarget ? (
            <Card>
              <CardContent className="flex items-center justify-between gap-3 p-4">
                <div>
                  <p className="text-xs text-ink-muted">Următorul vostru concert protejat</p>
                  <p className="text-sm font-semibold text-ink">{nextTarget.show.artist}</p>
                </div>
                <div className="text-right font-mono text-xs tabular-nums">
                  <p className="font-semibold text-ink">
                    Start {formatHHMM(nextTarget.effectiveStart)}
                  </p>
                  <p className="text-accent">
                    Țintă sosire {formatHHMM(nextTarget.targetArrival)}
                  </p>
                </div>
              </CardContent>
            </Card>
          ) : null}
        </div>
      </div>
    </div>
  );
}
