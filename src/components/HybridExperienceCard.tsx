import { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import type { LiveVenue } from '@/data/mockVenues';
import type {
  BookingPass,
  CrewProfile,
  FestivalStateSnapshot,
  SessionSlot,
  StandbyRequest,
} from '@/core/domain/types';
import { verifySlotFeasibility, type SlotFeasibilityEvaluation } from '@/core/solver/feasibility';
import { sendFestivalCommand } from '@/hooks/useFestivalStore';
import { CATEGORY_BRAND } from '@/design/brand';
import { useBrandMotion } from '@/design/motion';
import {
  CATEGORY_ICON,
  IconBell,
  IconCalendar,
  IconCheck,
  IconClock,
  IconTicket,
  IconWalk,
} from '@/components/brand/RoadIcons';
import { cn } from '@/lib/cn';

export interface HybridExperienceCardProps {
  venue: LiveVenue;
  crew: CrewProfile;
  snapshot: FestivalStateSnapshot;
  myBookings: readonly BookingPass[];
  myStandbyRequests: readonly StandbyRequest[];
  selected: boolean;
  onSelect: (venueId: string) => void;
  onOpenPasses: () => void;
}

interface SlotRowView {
  session: SessionSlot;
  evalResult: SlotFeasibilityEvaluation;
  myBooking: BookingPass | null;
}

export function HybridExperienceCard({
  venue,
  crew,
  snapshot,
  myBookings,
  myStandbyRequests,
  selected,
  onSelect,
  onOpenPasses,
}: HybridExperienceCardProps) {
  const motionKit = useBrandMotion();
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const cat = CATEGORY_BRAND[venue.category];
  const CatIcon = CATEGORY_ICON[venue.category];

  const [expanded, setExpanded] = useState(false);
  const upcomingRows = useMemo<SlotRowView[]>(() => {
    const venueSessions = Object.values(snapshot.sessions)
      .filter(
        (s) =>
          s.venueId === venue.id &&
          s.status === 'OPEN' &&
          s.checkInCutoffMin >= snapshot.effectiveClockMin,
      )
      .sort((a, b) => a.startMin - b.startMin);

    return venueSessions.map((session) => {
      const myBooking = myBookings.find((b) => b.sessionId === session.id) ?? null;
      const evalResult = verifySlotFeasibility({
        crew,
        session,
        venues: snapshot.venues,
        bookings: snapshot.bookings,
        sessions: snapshot.sessions,
        swapEscrows: snapshot.swapEscrows,
        effectiveClockMin: snapshot.effectiveClockMin,
        effectiveLineup: snapshot.effectiveLineup,
      });
      return { session, evalResult, myBooking };
    });
  }, [
    snapshot.sessions,
    snapshot.venues,
    snapshot.bookings,
    snapshot.swapEscrows,
    snapshot.effectiveClockMin,
    snapshot.effectiveLineup,
    venue.id,
    crew,
    myBookings,
  ]);

  const openFittingRows = useMemo(
    () => upcomingRows.filter((r) => r.evalResult.feasible),
    [upcomingRows],
  );

  const fullButFittingRows = useMemo(
    () =>
      upcomingRows.filter(
        (r) => !r.evalResult.feasible && r.evalResult.eligibleForStandby && !r.myBooking,
      ),
    [upcomingRows],
  );

  const myEquivBooking = useMemo(
    () =>
      myBookings.find((b) => {
        const s = snapshot.sessions[b.sessionId];
        return s && s.equivalenceGroup === venue.equivalenceGroup;
      }) ?? null,
    [myBookings, snapshot.sessions, venue.equivalenceGroup],
  );

  const myEquivStandby = useMemo(
    () => myStandbyRequests.find((r) => r.equivalenceGroup === venue.equivalenceGroup) ?? null,
    [myStandbyRequests, venue.equivalenceGroup],
  );

  const exceedsMaxCap = crew.groupSize > venue.batchCapacity;

  // Check if any infeasible row has a quick 1-tap buffer relaxation
  const bufferRelaxationHint = useMemo(() => {
    if (openFittingRows.length > 0 || fullButFittingRows.length > 0) return null;
    for (const r of upcomingRows) {
      for (const rel of r.evalResult.relaxations) {
        if (rel.kind === 'REDUCE_BUFFER') {
          return {
            session: r.session,
            suggestedBufferMin: rel.suggestedBufferMin,
            descriptionRo: rel.descriptionRo,
          };
        }
      }
    }
    return null;
  }, [upcomingRows, openFittingRows.length, fullButFittingRows.length]);

  const handleBook = async (session: SessionSlot) => {
    if (busyKey) return;
    setBusyKey(`book:${session.id}`);
    setNotice(null);
    try {
      const res = await sendFestivalCommand({
        type: 'BOOK_SESSION',
        crewId: crew.id,
        sessionId: session.id,
      });
      if (res.ok) {
        setNotice({
          kind: 'ok',
          text: `Rezervat la ${session.startHHMM}! Biletul tău este gata.`,
        });
      }
    } catch (err) {
      setNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Rezervarea nu a reușit.',
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleJoinWaitlist = async () => {
    if (busyKey || !venue.equivalenceGroup) return;
    setBusyKey('standby');
    setNotice(null);
    try {
      const res = await sendFestivalCommand({
        type: 'CREATE_STANDBY',
        crewId: crew.id,
        equivalenceGroup: venue.equivalenceGroup,
      });
      if (res.ok) {
        setNotice({
          kind: 'ok',
          text: res.messageRo,
        });
      }
    } catch (err) {
      setNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Nu am putut activa notificarea.',
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleApplySuggestedBuffer = async (suggestedBufferMin: number) => {
    if (busyKey) return;
    setBusyKey('relax');
    try {
      await sendFestivalCommand({
        type: 'UPSERT_CREW',
        crewId: crew.id,
        bufferMinutes: suggestedBufferMin,
      });
      setNotice({
        kind: 'ok',
        text: `Rezerva înainte de concert a fost ajustată la ${suggestedBufferMin} min.`,
      });
    } catch {
      // Ignore
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <motion.article
      id={`venue-card-${venue.id}`}
      data-testid={`experience-card-${venue.id}`}
      layout={!motionKit.reduced}
      transition={motionKit.glide}
      className={cn(
        'sticker relative overflow-hidden bg-paper text-ink transition-[box-shadow] duration-200',
        selected &&
          'shadow-[0_0_0_3px_var(--color-paper),0_0_0_7px_var(--color-ultramarine),0_14px_24px_-8px_rgb(0_0_0/0.5)]',
      )}
    >
      <button
        type="button"
        onClick={() => onSelect(venue.id)}
        aria-pressed={selected}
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
              <span className="inline-flex items-center gap-1 rounded-[6px] bg-ultramarine-soft px-2 py-[3px] font-mono text-[11px] leading-none font-bold text-ultramarine-deep">
                <IconCalendar size={12} />
                Pe oră · max {venue.batchCapacity} pers.
              </span>
            </div>
            <h3 className="mt-1.5 text-[19px] leading-tight font-extrabold">{venue.name}</h3>
            <p className="mt-0.5 text-[13px] font-medium text-ink-2">{venue.tagline}</p>
          </div>
          <span className="road-sign sign-blue shrink-0 px-2.5 py-1.5 font-mono text-[12px] font-bold tabular-nums">
            {venue.serviceMinutes}m / tură
          </span>
        </div>
      </button>

      <div className="space-y-3 px-4 pb-4">
        {exceedsMaxCap ? (
          <div className="rounded-[12px] border-[1.5px] border-ink bg-pink-soft px-3.5 py-2.5 text-[13px] font-bold text-ink">
            Această experiență primește maxim {venue.batchCapacity} persoane pe tură, iar grupul vostru (
            {crew.groupSize} pers.) rămâne întotdeauna împreună.
          </div>
        ) : null}

        {notice ? (
          <div
            role={notice.kind === 'err' ? 'alert' : 'status'}
            className={cn(
              'rounded-[12px] border-[1.5px] border-ink px-3.5 py-2.5 text-[13px] font-bold',
              notice.kind === 'ok' ? 'bg-arrow-soft text-ink' : 'bg-pink-soft text-ink',
            )}
          >
            <p>{notice.text}</p>
            {notice.kind === 'ok' && myEquivBooking ? (
              <button
                type="button"
                onClick={onOpenPasses}
                className="mt-2 inline-flex min-h-[38px] items-center gap-1.5 rounded-[8px] bg-ink px-3 text-[12px] font-extrabold text-arrow cursor-pointer"
              >
                <IconTicket size={14} />
                Vezi biletul QR
              </button>
            ) : null}
          </div>
        ) : null}

        {/* Upcoming session rows — clean and effortless */}
        <ul className="space-y-2">
          {[...upcomingRows]
            .sort(
              (a, b) =>
                Number(!!b.myBooking) - Number(!!a.myBooking) ||
                Number(b.evalResult.feasible) - Number(a.evalResult.feasible) ||
                Number(b.evalResult.eligibleForStandby) - Number(a.evalResult.eligibleForStandby),
            )
            .slice(0, expanded ? undefined : 2)
            .map(({ session, evalResult, myBooking }) => {
              const isFull = evalResult.availableSeats < crew.groupSize && !myBooking;
              const fitsTime = evalResult.temporallyAndGroupCapFeasible;

              return (
                <li
                  key={session.id}
                  data-testid={`session-chip-${session.id}`}
                  className={cn(
                    'rounded-[12px] p-3 ring-[1.5px]',
                    myBooking
                      ? 'bg-arrow-soft ring-ink'
                      : evalResult.feasible
                        ? 'bg-paper ring-ink'
                        : fitsTime && isFull
                          ? 'bg-paper-dim ring-ink/35'
                          : 'bg-paper-dim/55 ring-ink/15 opacity-80',
                  )}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[16px] font-bold tabular-nums">
                        {session.startHHMM} – {session.endHHMM}
                      </span>
                      <span className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-ink-3">
                        <IconWalk size={12} />
                        {evalResult.walkMinutesToSession}m drum
                      </span>
                    </div>

                    {myBooking ? (
                      <span className="inline-flex items-center gap-1 rounded-[6px] bg-ink px-2 py-0.5 font-mono text-[11px] font-bold text-arrow">
                        <IconCheck size={11} />
                        Rezervat ({myBooking.passCode})
                      </span>
                    ) : evalResult.feasible ? (
                      <span className="rounded-[6px] bg-arrow px-2 py-0.5 font-mono text-[11px] font-bold text-ink">
                        {evalResult.availableSeats} loc. libere
                      </span>
                    ) : fitsTime && isFull ? (
                      <span className="rounded-[6px] bg-pink-soft px-2 py-0.5 font-mono text-[11px] font-bold text-ink">
                        Ocupat · Îți încape
                      </span>
                    ) : (
                      <span className="rounded-[6px] bg-paper px-2 py-0.5 font-mono text-[11px] font-semibold text-ink-3">
                        Nu încape în orar
                      </span>
                    )}
                  </div>

                  {!fitsTime && evalResult.reasonRo && !exceedsMaxCap ? (
                    <p className="mt-1 text-[12px] font-medium text-ink-2">{evalResult.reasonRo}</p>
                  ) : null}

                  {evalResult.feasible && !myBooking ? (
                    <button
                      type="button"
                      data-testid={`book-session-btn-${session.id}`}
                      disabled={busyKey !== null}
                      onClick={() => void handleBook(session)}
                      className="road-sign sign-green mt-2.5 inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 px-3 text-[14px] font-extrabold cursor-pointer active:scale-[0.98] disabled:opacity-50"
                    >
                      <IconTicket size={16} />
                      <span>
                        {busyKey === `book:${session.id}`
                          ? 'Se rezervă...'
                          : `Rezervă ${session.startHHMM} (${crew.groupSize} pers.)`}
                      </span>
                    </button>
                  ) : null}
                </li>
              );
            })}
        </ul>

        {upcomingRows.length > 2 && (
          <button className="g-link" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
            {expanded ? 'Restrânge' : 'Toate orele (' + upcomingRows.length + ')'}
          </button>
        )}
        {/* 1-tap buffer helper if slightly tight */}
        {bufferRelaxationHint && !exceedsMaxCap ? (
          <div className="rounded-[12px] border-[1.5px] border-ink/40 bg-paper-dim p-3 text-[12px] font-semibold text-ink">
            <p>{bufferRelaxationHint.descriptionRo}</p>
            <button
              type="button"
              onClick={() => void handleApplySuggestedBuffer(bufferRelaxationHint.suggestedBufferMin)}
              className="mt-2 inline-flex min-h-[38px] items-center gap-1 rounded-[8px] border-[1.5px] border-ink bg-paper px-3 text-[12px] font-extrabold text-ink cursor-pointer"
            >
              <IconClock size={13} />
              Setează rezerva la {bufferRelaxationHint.suggestedBufferMin} min
            </button>
          </div>
        ) : null}

        {/* Effortless 1-tap Waitlist / Notification CTA across equivalent booths */}
        {myEquivStandby ? (
          <div
            data-testid={`waitlist-active-${venue.id}`}
            className="flex items-center gap-2 rounded-[12px] border-2 border-ink bg-ultramarine px-3.5 py-3 text-[13px] font-extrabold text-paper"
          >
            <IconBell size={16} />
            <span>
              {myEquivStandby.status === 'OFFER_PENDING'
                ? 'Ai primit un loc disponibil — confirmă sus!'
                : 'Te anunțăm imediat ce se eliberează un loc potrivit (urmărim toate locațiile echivalente).'}
            </span>
          </div>
        ) : !exceedsMaxCap && fullButFittingRows.length > 0 && !myEquivBooking ? (
          <button
            type="button"
            data-testid={`join-waitlist-btn-${venue.id}`}
            disabled={busyKey !== null}
            onClick={() => void handleJoinWaitlist()}
            className="road-sign sign-blue inline-flex min-h-[48px] w-full items-center justify-center gap-2 px-4 text-[14px] font-extrabold cursor-pointer active:scale-[0.98] disabled:opacity-50"
          >
            <IconBell size={17} />
            <span>
              {busyKey === 'standby' ? 'Se activează...' : 'Anunță-mă imediat dacă se eliberează un loc'}
            </span>
          </button>
        ) : null}
      </div>
    </motion.article>
  );
}
