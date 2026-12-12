import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BellRing,
  CheckCircle2,
  Clock,
  Compass,
  MapPin,
  Music2,
  QrCode,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import {
  apiCancelStandby,
  apiCreateDirectBooking,
  apiEvaluatePlan,
  apiJoinStandby,
  apiParsePlan,
  apiRespondOffer,
  navigateTo,
  ROLE_SEED_STORAGE_KEY,
  STANDBY_ID_STORAGE_KEY,
  useFestivalSnapshot,
} from '@/api/client';
import { FanHeader } from '@/components/fan/FanHeader';
import { OfferCard } from '@/components/fan/OfferCard';
import { PassLookupModal } from '@/components/fan/PassLookupModal';
import { RouteEvaluationCard } from '@/components/fan/RouteEvaluationCard';
import type {
  FestivalSnapshot,
  FestivalZone,
  GroupPlanInput,
  SessionEvaluation,
  StandbyRequestRecord,
} from '@/shared/types';
import { hhmmToMinutes, minutesToHHMM } from '@/shared/types';

const EXAMPLE_ROMANIAN_PROMPT =
  'Suntem patru. Stăm până la final la Side Stage și vrem să fim la Main cu 15 minute înainte de concertul de la 20:30.';

const ORIGIN_ZONES: FestivalZone[] = ['Side Stage', 'Plaza', 'Main Stage'];
const GROUP_SIZES = [1, 2, 3, 4, 5, 6] as const;
const BUFFER_OPTIONS = [5, 10, 15, 20] as const;

function readStoredStandbyId(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.sessionStorage.getItem(STANDBY_ID_STORAGE_KEY);
  } catch {
    return null;
  }
}

function createDefaultPlan(snapshot: FestivalSnapshot | null): GroupPlanInput {
  const sideShow = snapshot?.shows.find((s) => s.id === 'show_side');
  const mainShow = snapshot?.shows.find((s) => s.id === 'show_main');
  const sideEnd = sideShow?.timeMinutes ?? 1170; // 19:30
  const mainStart = mainShow?.timeMinutes ?? 1230; // 20:30
  const bufferMinutes = 15;

  return {
    groupName: 'Gașca lui Edi',
    groupSize: 4,
    originZone: 'Side Stage',
    stayUntilEnd: true,
    stayUntilShowId: 'show_side',
    availableFrom: sideEnd,
    nextStage: 'Main Stage',
    nextShowId: 'show_main',
    nextShowTime: mainStart,
    bufferMinutes,
    targetArrival: mainStart - bufferMinutes,
  };
}

export function FanAppPage() {
  const [standbyId, setStandbyId] = useState<string | null>(() => readStoredStandbyId());
  const [cachedStandby, setCachedStandby] = useState<StandbyRequestRecord | null>(null);
  const [plan, setPlan] = useState<GroupPlanInput>(() => createDefaultPlan(null));
  const [evaluations, setEvaluations] = useState<SessionEvaluation[]>([]);
  const [promptText, setPromptText] = useState<string>('');
  const [parsedNotice, setParsedNotice] = useState<string | null>(null);
  const [parsing, setParsing] = useState<boolean>(false);
  const [evaluating, setEvaluating] = useState<boolean>(false);
  const [bookingInFlightId, setBookingInFlightId] = useState<string | null>(null);
  const [joiningStandby, setJoiningStandby] = useState<boolean>(false);
  const [cancellingStandby, setCancellingStandby] = useState<boolean>(false);
  const [respondingOffer, setRespondingOffer] = useState<boolean>(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [dismissedAlertOfferId, setDismissedAlertOfferId] = useState<string | null>(null);
  const [passLookupOpen, setPassLookupOpen] = useState<boolean>(false);

  const evalReqCounterRef = useRef<number>(0);

  const handleResetEpochChange = useCallback((_newEpoch: number, nextSnapshot: FestivalSnapshot) => {
    let roleSeed: string | null = null;
    try {
      roleSeed = window.sessionStorage.getItem(ROLE_SEED_STORAGE_KEY);
    } catch {
      roleSeed = null;
    }

    if (roleSeed === 'E892') {
      navigateTo('/app/pass/E892', { replace: true });
      return;
    }

    try {
      window.sessionStorage.removeItem(STANDBY_ID_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }

    setStandbyId(null);
    setCachedStandby(null);
    setPromptText('');
    setParsedNotice(null);
    setActionError(null);
    setDismissedAlertOfferId(null);
    setPassLookupOpen(false);
    setPlan(createDefaultPlan(nextSnapshot));

    if (window.location.pathname !== '/app') {
      navigateTo('/app', { replace: true });
    }
  }, []);

  const { snapshot, connected, error: sseError } = useFestivalSnapshot({
    onResetEpochChange: handleResetEpochChange,
  });

  const sideShow = useMemo(
    () => snapshot?.shows.find((s) => s.id === 'show_side') ?? null,
    [snapshot?.shows],
  );
  const mainShow = useMemo(
    () => snapshot?.shows.find((s) => s.id === 'show_main') ?? null,
    [snapshot?.shows],
  );

  const sideShowMinutes = sideShow?.timeMinutes ?? 1170;
  const mainShowMinutes = mainShow?.timeMinutes ?? 1230;
  const currentClock = snapshot?.festivalClock ?? 1145;

  // Keep linked show times synchronized in local plan display when Stage Ops edits live schedule
  const effectivePlan = useMemo<GroupPlanInput>(() => {
    const resolvedAvailableFrom =
      plan.stayUntilEnd && plan.stayUntilShowId === 'show_side'
        ? sideShowMinutes
        : plan.availableFrom;

    let resolvedNextShowTime = plan.nextShowTime;
    if (plan.nextStage !== null) {
      if (plan.nextShowId === 'show_main') {
        resolvedNextShowTime = mainShowMinutes;
      } else if (plan.nextShowId === 'show_side') {
        resolvedNextShowTime = sideShowMinutes;
      }
    } else {
      resolvedNextShowTime = null;
    }

    const resolvedTargetArrival =
      plan.nextStage !== null && resolvedNextShowTime !== null
        ? resolvedNextShowTime - plan.bufferMinutes
        : null;

    return {
      ...plan,
      groupName: plan.groupName,
      availableFrom: resolvedAvailableFrom,
      nextShowTime: resolvedNextShowTime,
      targetArrival: resolvedTargetArrival,
    };
  }, [plan, sideShowMinutes, mainShowMinutes]);

  const showsSignature = useMemo(
    () => snapshot?.shows.map((s) => `${s.id}:${s.timeMinutes}`).join('|') ?? '',
    [snapshot?.shows],
  );

  const bookingsSignature = useMemo(
    () =>
      snapshot?.bookings
        .map((b) => `${b.id}:${b.status}:${b.groupSize}:${b.lockedByOfferId ?? ''}`)
        .join('|') ?? '',
    [snapshot?.bookings],
  );

  // Live backend evaluation whenever plan, festival clock, stage schedule, or session occupancy changes
  useEffect(() => {
    if (standbyId) return;

    const reqId = ++evalReqCounterRef.current;
    setEvaluating(true);

    const payload: GroupPlanInput = {
      ...effectivePlan,
      groupName: effectivePlan.groupName.trim() || 'Gașca lui Edi',
    };

    void apiEvaluatePlan(payload)
      .then((res) => {
        if (reqId !== evalReqCounterRef.current) return;
        setEvaluations(res.evaluations);
      })
      .catch((err) => {
        if (reqId !== evalReqCounterRef.current) return;
        setActionError(
          err instanceof Error ? err.message : 'Nu am putut evalua traseul în acest moment.',
        );
      })
      .finally(() => {
        if (reqId === evalReqCounterRef.current) {
          setEvaluating(false);
        }
      });
  }, [effectivePlan, snapshot?.festivalClock, showsSignature, bookingsSignature, standbyId]);

  // Resolve active Standby Request from live SSE snapshot
  const liveStandby = useMemo(() => {
    if (!standbyId) return null;
    return snapshot?.standbyRequests.find((r) => r.id === standbyId) ?? cachedStandby;
  }, [standbyId, snapshot?.standbyRequests, cachedStandby]);

  // Clean up orphaned or cancelled standby ID once snapshot is loaded
  useEffect(() => {
    if (!standbyId || !snapshot) return;
    const match = snapshot.standbyRequests.find((r) => r.id === standbyId);
    if (!match && !cachedStandby) {
      try {
        window.sessionStorage.removeItem(STANDBY_ID_STORAGE_KEY);
      } catch {
        // Ignore
      }
      setStandbyId(null);
      return;
    }
    if (match && match.status === 'CANCELLED') {
      try {
        window.sessionStorage.removeItem(STANDBY_ID_STORAGE_KEY);
      } catch {
        // Ignore
      }
      setStandbyId(null);
      setCachedStandby(null);
    } else if (match && cachedStandby) {
      setCachedStandby(null);
    }
  }, [standbyId, snapshot, cachedStandby]);

  const myOffers = useMemo(() => {
    if (!liveStandby || !snapshot) return [];
    return snapshot.swapOffers.filter((o) => o.standbyRequestId === liveStandby.id);
  }, [liveStandby, snapshot]);

  const pendingOffer = useMemo(
    () => myOffers.find((o) => o.status === 'PENDING') ?? null,
    [myOffers],
  );

  const completedOffer = useMemo(
    () => myOffers.find((o) => o.status === 'COMPLETED') ?? null,
    [myOffers],
  );

  const latestResolvedOffer = useMemo(() => {
    const resolved = myOffers.filter(
      (o) => o.status === 'WITHDRAWN' || o.status === 'DECLINED',
    );
    if (resolved.length === 0) return null;
    return [...resolved].sort((a, b) => b.createdAtMs - a.createdAtMs)[0] ?? null;
  }, [myOffers]);

  // Auto-navigate to Pass when offer completes or standby is fulfilled
  useEffect(() => {
    if (!liveStandby) return;
    const assignedCode =
      completedOffer?.newStandbyPassCode ||
      (liveStandby.status === 'FULFILLED' ? liveStandby.assignedPassCode : null);

    if (assignedCode) {
      try {
        window.sessionStorage.removeItem(STANDBY_ID_STORAGE_KEY);
      } catch {
        // Ignore
      }
      setStandbyId(null);
      setCachedStandby(null);
      navigateTo(`/app/pass/${encodeURIComponent(assignedCode)}`);
    }
  }, [liveStandby, completedOffer]);

  const fifoPosition = useMemo(() => {
    if (!liveStandby || !snapshot) return 1;
    const activeQueue = [...snapshot.standbyRequests]
      .filter((r) => r.status === 'WAITING' || r.status === 'OFFERED')
      .sort((a, b) => a.createdAtMs - b.createdAtMs);
    const idx = activeQueue.findIndex((r) => r.id === liveStandby.id);
    return idx >= 0 ? idx + 1 : 1;
  }, [liveStandby, snapshot]);

  const runParsePrompt = async (textToParse: string) => {
    const trimmed = textToParse.trim();
    if (!trimmed) return;
    setParsing(true);
    setActionError(null);
    setParsedNotice(null);
    try {
      const res = await apiParsePlan(trimmed);
      evalReqCounterRef.current += 1;
      setPlan(res.plan);
      setEvaluations(res.evaluations);
      setParsedNotice('Planul a fost extras — poți ajusta orice detaliu mai jos.');
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Nu am putut interpreta mesajul introdus.',
      );
    } finally {
      setParsing(false);
    }
  };

  const handleExamplePrompt = () => {
    setPromptText(EXAMPLE_ROMANIAN_PROMPT);
    void runParsePrompt(EXAMPLE_ROMANIAN_PROMPT);
  };

  const handleBookDirect = async (sessionId: string) => {
    setBookingInFlightId(sessionId);
    setActionError(null);
    try {
      const normalizedPlan: GroupPlanInput = {
        ...effectivePlan,
        groupName: effectivePlan.groupName.trim() || 'Gașca lui Edi',
      };
      const res = await apiCreateDirectBooking({
        sessionId,
        plan: normalizedPlan,
      });
      try {
        window.sessionStorage.removeItem(STANDBY_ID_STORAGE_KEY);
      } catch {
        // Ignore
      }
      navigateTo(`/app/pass/${encodeURIComponent(res.booking.passCode)}`);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Rezervarea directă nu a putut fi finalizată.',
      );
    } finally {
      setBookingInFlightId(null);
    }
  };

  const handleJoinStandby = async () => {
    setJoiningStandby(true);
    setActionError(null);
    try {
      const normalizedPlan: GroupPlanInput = {
        ...effectivePlan,
        groupName: effectivePlan.groupName.trim() || 'Gașca lui Edi',
      };
      const res = await apiJoinStandby(normalizedPlan);
      try {
        window.sessionStorage.setItem(STANDBY_ID_STORAGE_KEY, res.standbyRequest.id);
      } catch {
        // Ignore
      }
      setDismissedAlertOfferId(null);
      setCachedStandby(res.standbyRequest);
      setStandbyId(res.standbyRequest.id);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Înscrierea în Standby a eșuat.',
      );
    } finally {
      setJoiningStandby(false);
    }
  };

  const handleCancelStandby = async () => {
    if (!liveStandby) return;
    setCancellingStandby(true);
    setActionError(null);
    try {
      await apiCancelStandby(liveStandby.id);
      try {
        window.sessionStorage.removeItem(STANDBY_ID_STORAGE_KEY);
      } catch {
        // Ignore
      }
      setStandbyId(null);
      setCachedStandby(null);
      setDismissedAlertOfferId(null);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Nu am putut anula cererea de Standby.',
      );
    } finally {
      setCancellingStandby(false);
    }
  };

  const handleRespondStandbyOffer = async (offerId: string, accept: boolean) => {
    setRespondingOffer(true);
    setActionError(null);
    try {
      const res = await apiRespondOffer(offerId, { actor: 'STANDBY', accept });
      if (res.offer.status === 'COMPLETED' && res.offer.newStandbyPassCode) {
        try {
          window.sessionStorage.removeItem(STANDBY_ID_STORAGE_KEY);
        } catch {
          // Ignore
        }
        setStandbyId(null);
        setCachedStandby(null);
        navigateTo(`/app/pass/${encodeURIComponent(res.offer.newStandbyPassCode)}`);
      }
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Răspunsul la ofertă nu a putut fi trimis.',
      );
    } finally {
      setRespondingOffer(false);
    }
  };

  const hasEligibleFullSession = evaluations.some((ev) => ev.eligible && !ev.isOpen);
  const originOptions: FestivalZone[] = ORIGIN_ZONES.includes(effectivePlan.originZone)
    ? ORIGIN_ZONES
    : [...ORIGIN_ZONES, effectivePlan.originZone];

  const selectedNextChoice: 'MAIN' | 'SIDE' | 'NONE' =
    effectivePlan.nextStage === null
      ? 'NONE'
      : effectivePlan.nextStage === 'Side Stage' || effectivePlan.nextShowId === 'show_side'
        ? 'SIDE'
        : 'MAIN';

  return (
    <div className="min-h-dvh bg-[#080A10] text-[#F8FAFC]">
      <FanHeader
        festivalClock={snapshot?.festivalClock ?? null}
        connected={connected}
      />

      <main className="mx-auto flex w-full max-w-md flex-col gap-5 px-4 pt-5 pb-10">
        {/* Global Connection / Action Error */}
        {actionError || sseError ? (
          <div
            role="alert"
            data-testid="fan-error-banner"
            className="flex items-start justify-between gap-3 rounded-2xl border border-[#EF4444]/40 bg-[#EF4444]/12 px-4 py-3 text-xs leading-relaxed text-[#FECACA]"
          >
            <div className="flex items-start gap-2.5">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#EF4444]" strokeWidth={2} />
              <span>{actionError || sseError}</span>
            </div>
            {actionError ? (
              <button
                id="dismiss-fan-error-btn"
                data-testid="dismiss-fan-error-btn"
                type="button"
                onClick={() => setActionError(null)}
                aria-label="Închide eroarea"
                className="inline-flex min-h-[44px] min-w-[44px] -my-2 -mr-2 items-center justify-center text-[#FECACA]/80 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" strokeWidth={2} />
              </button>
            ) : null}
          </div>
        ) : null}

        {liveStandby ? (
          /* =========================================================
             LIVE STANDBY SCREEN & REAL-TIME OFFER CARDS
             ========================================================= */
          <>
            <section
              id="fan-standby-overview"
              data-testid="fan-standby-overview"
              className="rounded-2xl border border-white/10 bg-[#111622] p-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h1 className="text-lg font-semibold tracking-[-0.025em] text-[#F8FAFC]">
                    Standby inteligent activ
                  </h1>
                  <p className="mt-0.5 text-xs text-[#94A3B8]">
                    Monitorizăm eliberările și schimburile compatibile cu traseul vostru.
                  </p>
                </div>

                <span
                  id="standby-fifo-badge"
                  data-testid="standby-fifo-badge"
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl border px-2.5 py-1.5 font-mono text-xs font-semibold tabular-nums ${
                    pendingOffer
                      ? 'border-[#3B82F6]/40 bg-[#3B82F6]/15 text-[#93C5FD]'
                      : 'border-[#F59E0B]/35 bg-[#F59E0B]/12 text-[#F59E0B]'
                  }`}
                >
                  <BellRing className="h-3.5 w-3.5" strokeWidth={2} />
                  <span>Poziția #{fifoPosition} · FIFO</span>
                </span>
              </div>

              {/* Group Summary Grid */}
              <div className="mt-4 grid grid-cols-2 gap-2.5 rounded-xl border border-white/10 bg-[#080A10] p-3 text-xs">
                <div>
                  <span className="text-[#64748B]">Grup</span>
                  <p className="mt-0.5 font-semibold text-[#F8FAFC]">
                    {liveStandby.groupName} ·{' '}
                    <span className="font-mono tabular-nums">{liveStandby.groupSize}</span> pers.
                  </p>
                </div>
                <div>
                  <span className="text-[#64748B]">Plecare din</span>
                  <p className="mt-0.5 font-semibold text-[#F8FAFC]">
                    {liveStandby.originZone}{' '}
                    <span className="font-mono font-normal tabular-nums text-[#94A3B8]">
                      ({minutesToHHMM(liveStandby.availableFrom)})
                    </span>
                  </p>
                </div>
                <div className="col-span-2 border-t border-white/10 pt-2">
                  <span className="text-[#64748B]">Concert următor</span>
                  <p className="mt-0.5 font-semibold text-[#F8FAFC]">
                    {liveStandby.nextStage ? (
                      <>
                        {liveStandby.nextStage}
                        {liveStandby.targetArrival !== null ? (
                          <span className="font-mono font-normal tabular-nums text-[#94A3B8]">
                            {' '}
                            · țintă sosire {minutesToHHMM(liveStandby.targetArrival)} (
                            {liveStandby.bufferMinutes} min rezervă)
                          </span>
                        ) : null}
                      </>
                    ) : (
                      'Fără concert următor'
                    )}
                  </p>
                </div>
              </div>
            </section>

            {/* Incoming Real-Time Pending Offer Card */}
            {pendingOffer ? (
              <OfferCard
                offer={pendingOffer}
                actor="STANDBY"
                submitting={respondingOffer}
                onRespond={handleRespondStandbyOffer}
              />
            ) : null}

            {/* High-Contrast Alert Banner when an Offer is WITHDRAWN or DECLINED */}
            {!pendingOffer &&
            latestResolvedOffer &&
            dismissedAlertOfferId !== latestResolvedOffer.id ? (
              <section
                id="standby-offer-resolved-banner"
                data-testid="standby-offer-resolved-banner"
                role="alert"
                className="rounded-2xl border border-[#EF4444]/45 bg-[#EF4444]/12 p-4 text-[#FEE2E2]"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    <AlertCircle
                      className="mt-0.5 h-4 w-4 shrink-0 text-[#EF4444]"
                      strokeWidth={2}
                    />
                    <div>
                      <h2 className="text-sm font-semibold text-[#F8FAFC]">
                        {latestResolvedOffer.resolutionCode === 'EXPIRED'
                          ? 'Timpul de confirmare (120s) a expirat'
                          : latestResolvedOffer.resolutionCode === 'CONFLICT'
                            ? 'Ofertă retrasă automat — modificare program'
                            : latestResolvedOffer.resolutionCode === 'WALK_IN'
                              ? 'Ofertă retrasă — loc ocupat direct la stand'
                              : latestResolvedOffer.status === 'DECLINED'
                                ? 'Oferta de schimb a fost refuzată'
                                : 'Oferta anterioară a fost retrasă'}
                      </h2>
                      <p className="mt-1.5 text-xs leading-relaxed text-[#FECACA]">
                        {latestResolvedOffer.explanationRo ||
                          'Oferta nu mai este valabilă. Grupul vostru rămâne activ în lista de așteptare.'}
                      </p>
                      <p className="mt-2 font-mono text-[11px] font-medium tabular-nums text-[#FDE68A]">
                        Poziția voastră în lista de așteptare rămâne activă (FIFO #{fifoPosition}).
                      </p>
                    </div>
                  </div>
                  <button
                    id="dismiss-standby-resolved-btn"
                    data-testid="dismiss-standby-resolved-btn"
                    type="button"
                    onClick={() => setDismissedAlertOfferId(latestResolvedOffer.id)}
                    aria-label="Ascunde notificarea"
                    className="inline-flex min-h-[44px] min-w-[44px] -my-1 -mr-1 shrink-0 items-center justify-center rounded-xl text-[#FECACA]/80 hover:bg-white/5 hover:text-white cursor-pointer"
                  >
                    <X className="h-4 w-4" strokeWidth={2} />
                  </button>
                </div>
              </section>
            ) : null}

            {/* Live Backend Session Evaluations in Standby */}
            <section className="space-y-3" aria-label="Evaluare live standuri">
              <div className="flex items-center justify-between px-0.5">
                <h2 className="text-xs font-semibold tracking-wide uppercase text-[#94A3B8]">
                  Fezabilitate trasee în timp real
                </h2>
                <span className="font-mono text-[11px] tabular-nums text-[#64748B]">
                  Actualizat la {minutesToHHMM(currentClock)}
                </span>
              </div>

              {liveStandby.evaluations.map((ev) => (
                <RouteEvaluationCard
                  key={ev.sessionId}
                  evaluation={ev}
                  groupSize={liveStandby.groupSize}
                  mode="standby"
                />
              ))}
            </section>

            {/* Leave Standby */}
            <button
              id="cancel-standby-btn"
              data-testid="cancel-standby-btn"
              type="button"
              disabled={cancellingStandby}
              onClick={() => void handleCancelStandby()}
              className="inline-flex min-h-[44px] w-full items-center justify-center rounded-xl border border-white/10 bg-[#171E2E] px-4 py-2.5 text-xs font-medium text-[#94A3B8] transition-colors hover:border-white/20 hover:text-[#F8FAFC] disabled:opacity-50 cursor-pointer"
            >
              {cancellingStandby
                ? 'Se anulează cererea...'
                : 'Ieși din lista de așteptare și modifică planul'}
            </button>
          </>
        ) : (
          /* =========================================================
             PLAN BUILDER & SESSION ROUTE EVALUATIONS
             ========================================================= */
          <>
            {/* Intro + Romanian Natural Language Plan Input */}
            <section
              id="fan-nl-section"
              data-testid="fan-nl-section"
              className="rounded-2xl border border-white/10 bg-[#111622] p-4"
            >
              <h1 className="text-lg font-semibold tracking-[-0.025em] text-[#F8FAFC]">
                Filmează videoclipul găștii fără să pierzi concertul
              </h1>
              <p className="mt-1 text-xs leading-relaxed text-[#94A3B8]">
                Scrie planul vostru în română sau ajustează direct opțiunile. Verificăm timpii de mers pe jos și check-in-ul la fiecare stand.
              </p>

              <div className="mt-3.5 space-y-2.5">
                <label htmlFor="fan-nl-textarea" className="sr-only">
                  Descrie planul grupului în limba română
                </label>
                <textarea
                  id="fan-nl-textarea"
                  data-testid="fan-nl-textarea"
                  rows={3}
                  value={promptText}
                  onChange={(e) => setPromptText(e.target.value)}
                  placeholder="Ex: Suntem patru. Stăm până la final la Side Stage și vrem să fim la Main cu 15 minute înainte de concertul de la 20:30."
                  className="block min-h-[84px] w-full resize-none rounded-xl border border-white/10 bg-[#080A10] px-3.5 py-2.5 text-sm leading-relaxed text-[#F8FAFC] placeholder:text-[#64748B] focus:border-[#3B82F6] focus:outline-none"
                />

                <div className="flex flex-col gap-2">
                  <button
                    id="fan-example-prompt-btn"
                    data-testid="fan-example-prompt-btn"
                    type="button"
                    disabled={parsing}
                    onClick={handleExamplePrompt}
                    className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-white/10 bg-[#171E2E] px-3.5 py-2 text-left text-xs font-medium text-[#F8FAFC] transition-colors hover:border-[#3B82F6]/50 hover:bg-[#1C2538] active:scale-[0.99] cursor-pointer"
                  >
                    <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#3B82F6]" strokeWidth={2} />
                    <span className="line-clamp-2">
                      Exemplu rapid: „{EXAMPLE_ROMANIAN_PROMPT}”
                    </span>
                  </button>

                  <button
                    id="fan-nl-submit-btn"
                    data-testid="fan-nl-submit-btn"
                    type="button"
                    disabled={parsing || !promptText.trim()}
                    onClick={() => void runParsePrompt(promptText)}
                    className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#3B82F6] px-4 py-2.5 text-sm font-semibold text-white transition-transform hover:bg-[#2563EB] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
                  >
                    <Compass className="h-4 w-4" strokeWidth={2} />
                    <span>{parsing ? 'Se extrage traseul...' : 'Extrage planul din mesaj'}</span>
                  </button>
                </div>

                {parsedNotice ? (
                  <p
                    data-testid="fan-parsed-notice"
                    className="flex items-center gap-1.5 text-xs text-[#10B981]"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
                    <span>{parsedNotice}</span>
                  </p>
                ) : null}
              </div>
            </section>

            {/* Editable Extracted Chips / Controls */}
            <section
              id="fan-plan-controls"
              data-testid="fan-plan-controls"
              className="space-y-4 rounded-2xl border border-white/10 bg-[#111622] p-4"
            >
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold tracking-[-0.02em] text-[#F8FAFC]">
                  Detalii grup și traseu
                </h2>
                {evaluating ? (
                  <span className="font-mono text-[11px] tabular-nums text-[#94A3B8]">
                    Recalculare...
                  </span>
                ) : null}
              </div>

              {/* 1. Numele grupului */}
              <div>
                <label
                  htmlFor="plan-group-name"
                  className="block text-xs font-medium text-[#94A3B8]"
                >
                  Numele grupului
                </label>
                <input
                  id="plan-group-name"
                  data-testid="plan-group-name"
                  type="text"
                  maxLength={48}
                  value={plan.groupName}
                  onChange={(e) =>
                    setPlan((prev) => ({
                      ...prev,
                      groupName: e.target.value,
                    }))
                  }
                  placeholder="Gașca lui Edi"
                  className="mt-1.5 block min-h-[44px] w-full rounded-xl border border-white/10 bg-[#080A10] px-3.5 text-sm font-medium text-[#F8FAFC] placeholder:text-[#64748B] focus:border-[#3B82F6] focus:outline-none"
                />
              </div>

              {/* 2. Mărime grup (1..6) */}
              <div>
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#94A3B8]">
                    <Users className="h-3.5 w-3.5 text-[#64748B]" strokeWidth={2} />
                    Mărime grup
                  </span>
                  <span className="font-mono text-xs tabular-nums text-[#64748B]">
                    max. 4 / stand
                  </span>
                </div>
                <div className="mt-1.5 grid grid-cols-6 gap-1.5">
                  {GROUP_SIZES.map((size) => {
                    const active = effectivePlan.groupSize === size;
                    const overCap = size > 4;
                    return (
                      <button
                        key={size}
                        id={`plan-group-size-${size}`}
                        data-testid={`plan-group-size-${size}`}
                        type="button"
                        aria-pressed={active}
                        onClick={() =>
                          setPlan((prev) => ({
                            ...prev,
                            groupSize: size,
                          }))
                        }
                        className={`inline-flex min-h-[44px] items-center justify-center rounded-xl border font-mono text-sm font-semibold tabular-nums transition-colors cursor-pointer ${
                          active
                            ? overCap
                              ? 'border-[#EF4444] bg-[#EF4444]/20 text-[#FCA5A5]'
                              : 'border-[#3B82F6] bg-[#3B82F6] text-white'
                            : 'border-white/10 bg-[#171E2E] text-[#F8FAFC] hover:border-white/20'
                        }`}
                      >
                        {size}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 3. Unde sunteți acum */}
              <div>
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#94A3B8]">
                  <MapPin className="h-3.5 w-3.5 text-[#64748B]" strokeWidth={2} />
                  Unde sunteți acum
                </span>
                <div className="mt-1.5 grid grid-cols-3 gap-2">
                  {originOptions.map((zone) => {
                    const active = effectivePlan.originZone === zone;
                    const slug = zone.toLowerCase().replace(/\s+/g, '-');
                    return (
                      <button
                        key={zone}
                        id={`plan-origin-${slug}`}
                        data-testid={`plan-origin-${slug}`}
                        type="button"
                        aria-pressed={active}
                        onClick={() =>
                          setPlan((prev) => ({
                            ...prev,
                            originZone: zone,
                          }))
                        }
                        className={`inline-flex min-h-[44px] items-center justify-center rounded-xl border px-2.5 text-xs font-semibold transition-colors cursor-pointer ${
                          active
                            ? 'border-[#3B82F6] bg-[#3B82F6]/20 text-[#F8FAFC]'
                            : 'border-white/10 bg-[#171E2E] text-[#94A3B8] hover:border-white/20 hover:text-[#F8FAFC]'
                        }`}
                      >
                        {zone}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 4. Disponibili de la */}
              <div>
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#94A3B8]">
                  <Clock className="h-3.5 w-3.5 text-[#64748B]" strokeWidth={2} />
                  Disponibili de la
                </span>

                <div className="mt-1.5 flex flex-col gap-2">
                  <button
                    id="plan-stay-until-end-btn"
                    data-testid="plan-stay-until-end-btn"
                    type="button"
                    aria-pressed={effectivePlan.stayUntilEnd}
                    onClick={() =>
                      setPlan((prev) => ({
                        ...prev,
                        stayUntilEnd: true,
                        stayUntilShowId: 'show_side',
                        availableFrom: sideShowMinutes,
                      }))
                    }
                    className={`flex min-h-[44px] w-full items-center justify-between rounded-xl border px-3.5 py-2 text-left text-xs font-semibold transition-colors cursor-pointer ${
                      effectivePlan.stayUntilEnd
                        ? 'border-[#3B82F6] bg-[#3B82F6]/20 text-[#F8FAFC]'
                        : 'border-white/10 bg-[#171E2E] text-[#94A3B8] hover:border-white/20 hover:text-[#F8FAFC]'
                    }`}
                  >
                    <span>Stăm până la final la Side Stage</span>
                    <span className="font-mono font-semibold tabular-nums text-[#F8FAFC]">
                      {minutesToHHMM(sideShowMinutes)}
                    </span>
                  </button>

                  <div className="flex gap-2">
                    <button
                      id="plan-custom-time-btn"
                      data-testid="plan-custom-time-btn"
                      type="button"
                      aria-pressed={!effectivePlan.stayUntilEnd}
                      onClick={() =>
                        setPlan((prev) => ({
                          ...prev,
                          stayUntilEnd: false,
                          stayUntilShowId: null,
                          availableFrom: currentClock,
                        }))
                      }
                      className={`inline-flex min-h-[44px] flex-1 items-center justify-center rounded-xl border px-3 text-xs font-semibold transition-colors cursor-pointer ${
                        !effectivePlan.stayUntilEnd
                          ? 'border-[#3B82F6] bg-[#3B82F6]/20 text-[#F8FAFC]'
                          : 'border-white/10 bg-[#171E2E] text-[#94A3B8] hover:border-white/20 hover:text-[#F8FAFC]'
                      }`}
                    >
                      Plecare acum / Oră aleasă
                    </button>

                    {!effectivePlan.stayUntilEnd ? (
                      <input
                        id="plan-available-time-input"
                        data-testid="plan-available-time-input"
                        type="time"
                        aria-label="Ora de la care sunteți disponibili"
                        value={minutesToHHMM(effectivePlan.availableFrom)}
                        onChange={(e) => {
                          try {
                            const mins = hhmmToMinutes(e.target.value);
                            setPlan((prev) => ({
                              ...prev,
                              stayUntilEnd: false,
                              stayUntilShowId: null,
                              availableFrom: mins,
                            }));
                          } catch {
                            // Ignore partial time edits
                          }
                        }}
                        className="min-h-[44px] rounded-xl border border-white/15 bg-[#080A10] px-3 font-mono text-sm font-semibold tabular-nums text-[#F8FAFC] focus:border-[#3B82F6] focus:outline-none [color-scheme:dark]"
                      />
                    ) : null}
                  </div>
                </div>
              </div>

              {/* 5. Concert următor (MANDATORY REFINEMENT #5) */}
              <div>
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#94A3B8]">
                  <Music2 className="h-3.5 w-3.5 text-[#64748B]" strokeWidth={2} />
                  Concert următor
                </span>

                <div className="mt-1.5 flex flex-col gap-2">
                  <button
                    id="plan-next-main"
                    data-testid="plan-next-main"
                    type="button"
                    aria-pressed={selectedNextChoice === 'MAIN'}
                    onClick={() =>
                      setPlan((prev) => {
                        const buf = prev.bufferMinutes > 0 ? prev.bufferMinutes : 15;
                        return {
                          ...prev,
                          nextStage: 'Main Stage',
                          nextShowId: 'show_main',
                          nextShowTime: mainShowMinutes,
                          bufferMinutes: buf,
                          targetArrival: mainShowMinutes - buf,
                        };
                      })
                    }
                    className={`flex min-h-[44px] w-full items-center justify-between rounded-xl border px-3.5 py-2 text-left text-xs font-semibold transition-colors cursor-pointer ${
                      selectedNextChoice === 'MAIN'
                        ? 'border-[#3B82F6] bg-[#3B82F6]/20 text-[#F8FAFC]'
                        : 'border-white/10 bg-[#171E2E] text-[#94A3B8] hover:border-white/20 hover:text-[#F8FAFC]'
                    }`}
                  >
                    <span>
                      Main Stage Headliner (
                      <span className="font-mono tabular-nums">
                        {minutesToHHMM(mainShowMinutes)}
                      </span>
                      )
                    </span>
                    <span className="font-mono text-[11px] tabular-nums text-[#94A3B8]">
                      Main Stage
                    </span>
                  </button>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      id="plan-next-side"
                      data-testid="plan-next-side"
                      type="button"
                      aria-pressed={selectedNextChoice === 'SIDE'}
                      onClick={() =>
                        setPlan((prev) => {
                          const buf = prev.bufferMinutes > 0 ? prev.bufferMinutes : 15;
                          return {
                            ...prev,
                            nextStage: 'Side Stage',
                            nextShowId: 'show_side',
                            nextShowTime: sideShowMinutes,
                            bufferMinutes: buf,
                            targetArrival: sideShowMinutes - buf,
                          };
                        })
                      }
                      className={`inline-flex min-h-[44px] items-center justify-center rounded-xl border px-2.5 text-xs font-semibold transition-colors cursor-pointer ${
                        selectedNextChoice === 'SIDE'
                          ? 'border-[#3B82F6] bg-[#3B82F6]/20 text-[#F8FAFC]'
                          : 'border-white/10 bg-[#171E2E] text-[#94A3B8] hover:border-white/20 hover:text-[#F8FAFC]'
                      }`}
                    >
                      Side Stage ({minutesToHHMM(sideShowMinutes)})
                    </button>

                    <button
                      id="plan-next-none"
                      data-testid="plan-next-none"
                      type="button"
                      aria-pressed={selectedNextChoice === 'NONE'}
                      onClick={() =>
                        setPlan((prev) => ({
                          ...prev,
                          nextStage: null,
                          nextShowId: null,
                          nextShowTime: null,
                          targetArrival: null,
                        }))
                      }
                      className={`inline-flex min-h-[44px] items-center justify-center rounded-xl border px-2.5 text-xs font-semibold transition-colors cursor-pointer ${
                        selectedNextChoice === 'NONE'
                          ? 'border-[#3B82F6] bg-[#3B82F6]/20 text-[#F8FAFC]'
                          : 'border-white/10 bg-[#171E2E] text-[#94A3B8] hover:border-white/20 hover:text-[#F8FAFC]'
                      }`}
                    >
                      Fără concert următor
                    </button>
                  </div>
                </div>
              </div>

              {/* 6. Rezervă înainte de concert (hidden when "Fără concert următor" is active) */}
              {effectivePlan.nextStage !== null ? (
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[#94A3B8]">
                      Rezervă înainte de concert
                    </span>
                    {effectivePlan.targetArrival !== null ? (
                      <span
                        id="plan-target-arrival"
                        data-testid="plan-target-arrival"
                        className="font-mono text-xs font-semibold tabular-nums text-[#10B981]"
                      >
                        Țintă sosire: {minutesToHHMM(effectivePlan.targetArrival)}
                      </span>
                    ) : null}
                  </div>

                  <div className="mt-1.5 grid grid-cols-4 gap-2">
                    {BUFFER_OPTIONS.map((mins) => {
                      const active = effectivePlan.bufferMinutes === mins;
                      return (
                        <button
                          key={mins}
                          id={`plan-buffer-${mins}`}
                          data-testid={`plan-buffer-${mins}`}
                          type="button"
                          aria-pressed={active}
                          onClick={() =>
                            setPlan((prev) => ({
                              ...prev,
                              bufferMinutes: mins,
                              targetArrival:
                                prev.nextShowTime !== null ? prev.nextShowTime - mins : null,
                            }))
                          }
                          className={`inline-flex min-h-[44px] items-center justify-center rounded-xl border font-mono text-xs font-semibold tabular-nums transition-colors cursor-pointer ${
                            active
                              ? 'border-[#3B82F6] bg-[#3B82F6] text-white'
                              : 'border-white/10 bg-[#171E2E] text-[#F8FAFC] hover:border-white/20'
                          }`}
                        >
                          {mins} min
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : null}
            </section>

            {/* Primary Standby CTA when at least one session is eligible && !isOpen */}
            {hasEligibleFullSession ? (
              <section
                id="fan-standby-cta-box"
                data-testid="fan-standby-cta-box"
                className="rounded-2xl border border-[#3B82F6]/40 bg-[#111622] p-4"
              >
                <p className="text-xs leading-relaxed text-[#94A3B8]">
                  Există un interval compatibil cu traseul vostru, ocupat momentan. Vă anunțăm imediat ce se eliberează loc sau apare o rocadă voluntară pentru tot grupul.
                </p>
                <button
                  id="join-standby-btn"
                  data-testid="join-standby-btn"
                  type="button"
                  disabled={joiningStandby}
                  onClick={() => void handleJoinStandby()}
                  className="mt-3 inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#3B82F6] px-4 py-3 text-sm font-semibold text-white transition-transform hover:bg-[#2563EB] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer"
                >
                  <BellRing className="h-4 w-4" strokeWidth={2.1} />
                  <span>
                    {joiningStandby
                      ? 'Se înregistrează cererea...'
                      : `Anunță-mă când încăpem toți ${effectivePlan.groupSize}`}
                  </span>
                </button>
              </section>
            ) : null}

            {/* Backend-Evaluated Session Route Cards (West Booth & East Booth) */}
            <section
              id="fan-route-evaluations"
              data-testid="fan-route-evaluations"
              className="space-y-3"
              aria-label="Evaluare sesiuni disponibile"
            >
              <div className="flex items-center justify-between px-0.5">
                <h2 className="text-xs font-semibold tracking-wide uppercase text-[#94A3B8]">
                  Sesiuni video evaluate ({evaluations.length})
                </h2>
                <span className="font-mono text-[11px] tabular-nums text-[#64748B]">
                  Mers pe jos + check-in
                </span>
              </div>

              {evaluations.length === 0 ? (
                <div className="rounded-2xl border border-white/10 bg-[#111622] p-5 text-center text-xs text-[#94A3B8]">
                  Se încarcă sesiunile disponibile...
                </div>
              ) : (
                evaluations.map((ev) => (
                  <RouteEvaluationCard
                    key={ev.sessionId}
                    evaluation={ev}
                    groupSize={effectivePlan.groupSize}
                    mode="plan"
                    bookingInFlightId={bookingInFlightId}
                    onBookDirect={(sid) => void handleBookDirect(sid)}
                  />
                ))
              )}
            </section>
          </>
        )}

        {/* Subtle Realistic Footer Link */}
        <footer className="mt-2 border-t border-white/10 pt-4">
          <button
            id="open-pass-lookup-btn"
            data-testid="open-pass-lookup-btn"
            type="button"
            onClick={() => setPassLookupOpen(true)}
            className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-white/10 bg-[#111622] px-4 py-2.5 text-xs font-medium text-[#94A3B8] transition-colors hover:border-white/20 hover:text-[#F8FAFC] cursor-pointer"
          >
            <QrCode className="h-4 w-4 text-[#3B82F6]" strokeWidth={2} />
            <span>Ai deja o rezervare? Deschide Pass-ul</span>
          </button>
        </footer>
      </main>

      <PassLookupModal
        open={passLookupOpen}
        onClose={() => setPassLookupOpen(false)}
      />
    </div>
  );
}

export default FanAppPage;
