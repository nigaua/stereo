import { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import type { ArtistSet, FestivalStage } from '@/data/mockLineup';
import {
  formatFestivalMinutes,
  getZoneAnchor,
  type FestivalZoneId,
  type LiveVenue,
  type SlotBooking,
  type SlotStandbyRequest,
  type VenueTimeSlot,
} from '@/data/mockVenues';
import { evaluateSlotFeasibility } from '@/lib/festivalEngine';
import type { ActiveWindowContext } from '@/utils/routeCalculator';
import { bookSlotDirect, joinSlotStandby } from '@/hooks/useLiveVenues';
import { sortSetsChronologically } from '@/lib/schedule';
import { CATEGORY_BRAND } from '@/design/brand';
import { useBrandMotion } from '@/design/motion';
import {
  CATEGORY_ICON,
  IconBell,
  IconCalendar,
  IconCheck,
  IconClock,
  IconLock,
  IconStop,
  IconTicket,
  IconWalk,
} from '@/components/brand/RoadIcons';
import { cn } from '@/lib/cn';

export interface SlottedVenueCardProps {
  venue: LiveVenue;
  clientId: string;
  groupSize: number;
  concertBufferMinutes: number;
  festivalClockMinutes: number;
  windowContext: ActiveWindowContext | null;
  selectedArtists: readonly ArtistSet[];
  occupiedSlotIds: ReadonlySet<string>;
  lockedSwapSlotIds: ReadonlySet<string>;
  mySlotBookings: readonly SlotBooking[];
  myStandbyRequests: readonly SlotStandbyRequest[];
  selected: boolean;
  onSelect: (venueId: string) => void;
  onOpenMyPasses: () => void;
}

interface EvaluatedSlotRow {
  slot: VenueTimeSlot;
  feasible: boolean;
  reasonRo: string | null;
  occupied: boolean;
  lockedInSwap: boolean;
  myBooking: SlotBooking | null;
  originZone: FestivalZoneId;
  availableFromMinutes: number;
  nextStage: FestivalStage | null;
  targetStageArrivalMinutes: number | null;
  walkToVenueMinutes: number;
  walkToNextStageMinutes: number;
  reserveMinutes: number | null;
}

function resolveConstraintsForSlot(params: {
  slot: VenueTimeSlot;
  windowContext: ActiveWindowContext | null;
  selectedArtists: readonly ArtistSet[];
  concertBufferMinutes: number;
  festivalClockMinutes: number;
}): {
  originZone: FestivalZoneId;
  availableFromMinutes: number;
  nextStage: FestivalStage | null;
  targetStageArrivalMinutes: number | null;
  overlapArtist: ArtistSet | null;
} {
  const {
    slot,
    windowContext,
    selectedArtists,
    concertBufferMinutes,
    festivalClockMinutes,
  } = params;

  if (windowContext) {
    const startMins = windowContext.startMinutes ?? festivalClockMinutes;
    const targetMins =
      windowContext.targetArrivalMinutes ?? startMins + windowContext.usableBudgetMinutes;
    return {
      originZone: windowContext.fromStage,
      availableFromMinutes: startMins,
      nextStage: windowContext.toStage,
      targetStageArrivalMinutes: targetMins,
      overlapArtist: null,
    };
  }

  const sorted = sortSetsChronologically(selectedArtists);
  const overlapArtist =
    sorted.find(
      (a) => a.startMinutes < slot.endMinutes && slot.startMinutes < a.endMinutes,
    ) ?? null;

  let prevArtist: ArtistSet | null = null;
  let nextArtist: ArtistSet | null = null;
  for (const a of sorted) {
    if (a.endMinutes <= slot.startMinutes) {
      prevArtist = a;
    } else if (!nextArtist && a.startMinutes >= slot.endMinutes) {
      nextArtist = a;
    }
  }

  return {
    originZone: prevArtist ? prevArtist.stage : 'ENTRY_QR',
    availableFromMinutes: prevArtist ? prevArtist.endMinutes : festivalClockMinutes,
    nextStage: nextArtist ? nextArtist.stage : null,
    targetStageArrivalMinutes: nextArtist
      ? nextArtist.startMinutes - concertBufferMinutes
      : null,
    overlapArtist,
  };
}

export function SlottedVenueCard({
  venue,
  clientId,
  groupSize,
  concertBufferMinutes,
  festivalClockMinutes,
  windowContext,
  selectedArtists,
  occupiedSlotIds,
  lockedSwapSlotIds,
  mySlotBookings,
  myStandbyRequests,
  selected,
  onSelect,
  onOpenMyPasses,
}: SlottedVenueCardProps) {
  const motionKit = useBrandMotion();
  const [openToEarlierPref, setOpenToEarlierPref] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const cat = CATEGORY_BRAND[venue.category];
  const CatIcon = CATEGORY_ICON[venue.category];

  const myVenueBookings = useMemo(
    () => mySlotBookings.filter((b) => b.venueId === venue.id),
    [mySlotBookings, venue.id],
  );
  const myBookingSignature = useMemo(
    () => myVenueBookings.map((b) => `${b.passCode}:${b.slotId}`).join(','),
    [myVenueBookings],
  );
  useEffect(() => {
    setFeedback((prev) => {
      if (!prev || prev.kind !== 'ok') return prev;
      // Clear stale confirmation banner once the client's active pass changes (e.g. after a swap)
      const activeCodes = myVenueBookings.map((b) => `#${b.passCode}`);
      if (activeCodes.length > 0 && !activeCodes.some((c) => prev.text.includes(c))) {
        return null;
      }
      return prev;
    });
  }, [myBookingSignature, myVenueBookings]);
  const myActiveStandby = useMemo(
    () =>
      myStandbyRequests.find(
        (r) =>
          r.venueId === venue.id &&
          (r.status === 'WAITING' || r.status === 'OFFERED'),
      ) ?? null,
    [myStandbyRequests, venue.id],
  );

  const slotRows = useMemo<EvaluatedSlotRow[]>(() => {
    const sortedSlots = [...venue.slots].sort((a, b) => a.startMinutes - b.startMinutes);
    return sortedSlots.map((slot) => {
      const constraints = resolveConstraintsForSlot({
        slot,
        windowContext,
        selectedArtists,
        concertBufferMinutes,
        festivalClockMinutes,
      });

      const myBooking = myVenueBookings.find((b) => b.slotId === slot.id) ?? null;
      const occupied = occupiedSlotIds.has(slot.id);
      const lockedInSwap = lockedSwapSlotIds.has(slot.id);

      if (constraints.overlapArtist) {
        return {
          slot,
          feasible: false,
          reasonRo: `Se suprapune cu concertul tău Must-See: ${constraints.overlapArtist.artistName} (${constraints.overlapArtist.startHHMM} – ${constraints.overlapArtist.endHHMM}).`,
          occupied,
          lockedInSwap,
          myBooking,
          originZone: constraints.originZone,
          availableFromMinutes: constraints.availableFromMinutes,
          nextStage: constraints.nextStage,
          targetStageArrivalMinutes: constraints.targetStageArrivalMinutes,
          walkToVenueMinutes: 0,
          walkToNextStageMinutes: 0,
          reserveMinutes: null,
        };
      }

      const ev = evaluateSlotFeasibility(
        {
          groupSize,
          originZone: constraints.originZone,
          availableFromMinutes: constraints.availableFromMinutes,
          nextStage: constraints.nextStage,
          targetStageArrivalMinutes: constraints.targetStageArrivalMinutes,
          festivalClockMinutes,
        },
        venue,
        slot,
      );

      return {
        slot,
        feasible: ev.feasible,
        reasonRo: ev.reasonRo,
        occupied,
        lockedInSwap,
        myBooking,
        originZone: constraints.originZone,
        availableFromMinutes: constraints.availableFromMinutes,
        nextStage: constraints.nextStage,
        targetStageArrivalMinutes: constraints.targetStageArrivalMinutes,
        walkToVenueMinutes: ev.walkToVenueMinutes,
        walkToNextStageMinutes: ev.walkToNextStageMinutes,
        reserveMinutes: ev.reserveMinutes,
      };
    });
  }, [
    venue,
    windowContext,
    selectedArtists,
    concertBufferMinutes,
    festivalClockMinutes,
    groupSize,
    myVenueBookings,
    occupiedSlotIds,
    lockedSwapSlotIds,
  ]);

  const compatibleRows = useMemo(
    () => slotRows.filter((r) => r.feasible),
    [slotRows],
  );
  const openCompatibleRows = useMemo(
    () => compatibleRows.filter((r) => !r.occupied),
    [compatibleRows],
  );
  const occupiedCompatibleRows = useMemo(
    () => compatibleRows.filter((r) => r.occupied && !r.myBooking),
    [compatibleRows],
  );

  const exceedsCapacity = groupSize > venue.slotCapacity;

  const handleBookSlot = async (row: EvaluatedSlotRow) => {
    if (busyAction) return;
    setBusyAction(`book:${row.slot.id}`);
    setFeedback(null);
    try {
      const res = await bookSlotDirect({
        clientId,
        venueId: venue.id,
        slotId: row.slot.id,
        groupSize,
        currentZone: row.originZone,
        availableFromMinutes: row.availableFromMinutes,
        nextStage: row.nextStage,
        targetStageArrivalMinutes: row.targetStageArrivalMinutes,
        openToEarlier: openToEarlierPref,
      });
      setFeedback({
        kind: 'ok',
        text: `Rezervat ${row.slot.startHHMM}! Cod unic #${res.booking.passCode} salvat în Biletele Mele.`,
      });
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Rezervarea a eșuat.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleJoinStandby = async () => {
    if (busyAction || compatibleRows.length === 0) return;
    setBusyAction('standby');
    setFeedback(null);
    // Anchor standby constraints to the first compatible slot's resolved window/schedule constraints
    const ref = occupiedCompatibleRows[0] ?? compatibleRows[0];
    try {
      const res = await joinSlotStandby({
        clientId,
        venueId: venue.id,
        groupSize,
        originZone: ref.originZone,
        availableFromMinutes: ref.availableFromMinutes,
        nextStage: ref.nextStage,
        targetStageArrivalMinutes: ref.targetStageArrivalMinutes,
        compatibleSlotIds: compatibleRows.map((r) => r.slot.id),
      });
      setFeedback({
        kind: 'ok',
        text:
          res.triggeredOffers.length > 0
            ? 'Am găsit deja o ofertă pentru tine! Verifică alerta de sus.'
            : `Te-ai înscris în Standby la ${venue.name}. Te anunțăm instant când se eliberează un slot compatibil!`,
      });
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Înscrierea în Standby a eșuat.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <motion.article
      id={`venue-card-${venue.id}`}
      data-testid={`slotted-venue-card-${venue.id}`}
      layout={!motionKit.reduced}
      transition={motionKit.glide}
      className={cn(
        'sticker relative overflow-hidden bg-paper text-ink transition-[box-shadow] duration-200',
        selected &&
          'shadow-[0_0_0_3px_var(--color-paper),0_0_0_7px_var(--color-ultramarine),0_14px_24px_-8px_rgb(0_0_0/0.7)]',
      )}
    >
      <button
        type="button"
        onClick={() => onSelect(venue.id)}
        aria-pressed={selected}
        aria-label={`Selectează ${venue.name} pe harta 3D`}
        className="block w-full px-4 pt-4 pb-3 text-left cursor-pointer"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className={cn(
                  'inline-flex items-center gap-1 rounded-[6px] px-1.5 py-[3px] text-[11px] leading-none font-extrabold tracking-[0.06em] uppercase ring-[1.5px] ring-ink',
                  cat.chip,
                )}
              >
                <CatIcon size={12} />
                {cat.label}
              </span>
              <span className="inline-flex items-center gap-1 rounded-[6px] bg-ink px-2 py-[3px] font-mono text-[11px] leading-none font-bold text-signal uppercase">
                <IconCalendar size={12} />
                Sloturi · Smart Swap
              </span>
            </div>
            <h3 className="mt-1.5 text-[19px] leading-tight font-extrabold">
              {venue.name}
            </h3>
            <p className="mt-0.5 text-[13px] font-medium text-ink/70">
              Max {venue.slotCapacity} pers./slot · {venue.slotDurationMinutes} min/sesiune
              · nu despărțim grupul
            </p>
          </div>
          <span className="road-sign sign-blue shrink-0 px-2.5 py-1.5 font-mono text-[12px] font-bold tabular-nums">
            {openCompatibleRows.length}/{slotRows.length} libere
          </span>
        </div>
      </button>

      <div className="space-y-3 px-4 pb-4">
        {exceedsCapacity ? (
          <div
            role="alert"
            data-testid={`slot-capacity-warning-${venue.id}`}
            className="flex items-start gap-2 rounded-[10px] bg-stop-soft px-3 py-2.5 text-[13px] font-bold text-ink"
          >
            <IconStop size={17} className="mt-0.5 shrink-0 text-[#b8360c]" />
            <span>
              Capacitate depășită: grupul tău are {groupSize} pers., dar sloturile
              primesc maxim {venue.slotCapacity} pers. și nu despărțim grupul.
            </span>
          </div>
        ) : null}

        {feedback ? (
          <div
            role={feedback.kind === 'err' ? 'alert' : 'status'}
            className={cn(
              'rounded-[10px] px-3 py-2.5 text-[13px] font-bold',
              feedback.kind === 'ok' ? 'bg-arrow-soft text-ink' : 'bg-stop-soft text-ink',
            )}
          >
            <p>{feedback.text}</p>
            {feedback.kind === 'ok' ? (
              <button
                type="button"
                onClick={onOpenMyPasses}
                className="mt-2 inline-flex min-h-[36px] items-center gap-1.5 rounded-[8px] bg-ink px-3 text-[12px] font-extrabold text-arrow cursor-pointer"
              >
                <IconTicket size={14} />
                Deschide Biletele Mele
              </button>
            ) : null}
          </div>
        ) : null}

        {/* Flexible preference toggle shown whenever open compatible slots exist */}
        {openCompatibleRows.length > 0 && myVenueBookings.length === 0 ? (
          <label className="flex min-h-[46px] cursor-pointer items-center justify-between gap-3 rounded-[10px] bg-paper-dim px-3 py-2">
            <div>
              <p className="text-[13px] font-extrabold">
                Deschis să intru mai devreme
              </p>
              <p className="text-[11px] font-medium text-ink/70">
                Dacă se eliberează un slot mai devreme, poți primi ofertă Smart Swap
              </p>
            </div>
            <input
              type="checkbox"
              id={`slot-open-earlier-${venue.id}`}
              checked={openToEarlierPref}
              onChange={(e) => setOpenToEarlierPref(e.target.checked)}
              className="h-5 w-5 shrink-0 cursor-pointer accent-[#2DBE4E]"
            />
          </label>
        ) : null}

        {slotRows.length === 0 ? (
          <p className="rounded-[12px] bg-paper-dim px-3.5 py-3 text-center text-[13px] font-semibold text-ink/70">
            Managerul a activat modul Sloturi, dar nu a publicat încă ore disponibile.
          </p>
        ) : (
          <ul className="space-y-2.5">
            {slotRows.map((row) => {
              const originShort = getZoneAnchor(row.originZone).shortLabel;
              return (
                <li
                  key={row.slot.id}
                  data-testid={`slot-row-${row.slot.startHHMM}`}
                  data-feasible={row.feasible ? 'true' : 'false'}
                  data-occupied={row.occupied ? 'true' : 'false'}
                  className={cn(
                    'space-y-2 rounded-[12px] p-3 ring-[1.5px]',
                    row.myBooking
                      ? 'bg-arrow-soft ring-ink'
                      : !row.feasible
                        ? 'bg-paper-dim/75 ring-ink/15'
                        : row.occupied
                          ? 'bg-paper-dim ring-ink/25'
                          : 'bg-white ring-ink',
                  )}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[16px] font-bold tabular-nums">
                        {row.slot.startHHMM} – {row.slot.endHHMM}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-[6px] bg-ink/8 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-ink/75 tabular-nums">
                        <IconClock size={11} />
                        cutoff {row.slot.cutoffHHMM}
                      </span>
                    </div>

                    {row.myBooking ? (
                      <span className="inline-flex items-center gap-1 rounded-[6px] bg-ink px-2 py-0.5 font-mono text-[11px] font-bold text-arrow">
                        {row.lockedInSwap ? <IconLock size={11} /> : <IconCheck size={11} />}
                        Biletul tău #{row.myBooking.passCode}
                      </span>
                    ) : !row.feasible ? (
                      <span className="rounded-[6px] bg-pink-deep px-2 py-0.5 font-mono text-[11px] font-bold text-paper uppercase">
                        Incompatibil
                      </span>
                    ) : row.occupied ? (
                      <span className="rounded-[6px] bg-signal px-2 py-0.5 font-mono text-[11px] font-bold text-ink uppercase">
                        Ocupat · Compatibil
                      </span>
                    ) : (
                      <span className="rounded-[6px] bg-arrow px-2 py-0.5 font-mono text-[11px] font-bold text-ink uppercase">
                        Liber ({row.slot.capacity} loc.)
                      </span>
                    )}
                  </div>

                  {row.feasible ? (
                    <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[12px] font-semibold text-ink/80 tabular-nums">
                      <span className="inline-flex items-center gap-1">
                        <IconWalk size={13} />
                        {originShort} ({formatFestivalMinutes(row.availableFromMinutes)}) +{' '}
                        {row.walkToVenueMinutes}m mers
                      </span>
                      {row.nextStage && row.reserveMinutes !== null ? (
                        <span className="text-arrow-deep">
                          · +{row.walkToNextStageMinutes}m → {row.nextStage} (+
                          {row.reserveMinutes}m rezervă)
                        </span>
                      ) : null}
                    </p>
                  ) : (
                    <p className="text-[12px] leading-snug font-semibold text-[#9c2a07]">
                      {row.reasonRo}
                    </p>
                  )}

                  {row.feasible && !row.occupied && !row.myBooking ? (
                    <button
                      type="button"
                      id={`book-slot-btn-${row.slot.id}`}
                      data-testid={`book-slot-${row.slot.startHHMM}`}
                      disabled={busyAction !== null}
                      onClick={() => void handleBookSlot(row)}
                      className="road-sign sign-green inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 px-3 text-[14px] font-extrabold cursor-pointer active:scale-[0.98] disabled:opacity-50"
                    >
                      <IconTicket size={16} />
                      <span>
                        {busyAction === `book:${row.slot.id}`
                          ? 'Se emite cod unic...'
                          : `Rezervă ${row.slot.startHHMM} (${groupSize} pers.)`}
                      </span>
                    </button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}

        {/* Standby CTA when compatible slots exist but are full */}
        {myActiveStandby ? (
          <div
            data-testid={`standby-active-badge-${venue.id}`}
            className="flex items-center justify-between gap-2 rounded-[12px] bg-ultramarine px-3.5 py-3 text-white"
          >
            <div className="flex items-center gap-2 text-[13px] font-bold">
              <IconBell size={16} />
              <span>
                {myActiveStandby.status === 'OFFERED'
                  ? 'Ai o ofertă activă mai sus!'
                  : 'Ești în Standby FIFO — te anunțăm instant la prima eliberare sau rocadă.'}
              </span>
            </div>
          </div>
        ) : occupiedCompatibleRows.length > 0 && myVenueBookings.length === 0 ? (
          <button
            type="button"
            id={`join-standby-btn-${venue.id}`}
            data-testid={`join-standby-btn-${venue.id}`}
            disabled={busyAction !== null}
            onClick={() => void handleJoinStandby()}
            className="road-sign sign-blue inline-flex min-h-[50px] w-full items-center justify-center gap-2 px-4 text-[14px] font-extrabold cursor-pointer active:scale-[0.98] disabled:opacity-50"
          >
            <IconBell size={18} />
            <span>
              {busyAction === 'standby'
                ? 'Se înscrie în Standby...'
                : `Intră în Standby (${groupSize} pers.)`}
            </span>
          </button>
        ) : null}
      </div>
    </motion.article>
  );
}
