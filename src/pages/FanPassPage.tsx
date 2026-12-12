import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clock,
  Footprints,
  Lock,
  MapPin,
  ShieldCheck,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import {
  apiGetPass,
  apiRespondOffer,
  apiUpdatePass,
  navigateTo,
  ROLE_SEED_STORAGE_KEY,
  STANDBY_ID_STORAGE_KEY,
  useFestivalSnapshot,
} from '@/api/client';
import { FanHeader } from '@/components/fan/FanHeader';
import { OfferCard } from '@/components/fan/OfferCard';
import type {
  ActivitySession,
  BookingRecord,
  FestivalSnapshot,
  FestivalZone,
  PassDetailResponse,
  SwapOfferRecord,
} from '@/shared/types';
import { FESTIVAL_ZONES, getWalkMinutes, minutesToHHMM } from '@/shared/types';

const SWAP_TOAST_STORAGE_KEY = 'setroute_swap_toast';
const PASS_EPOCH_STORAGE_KEY = 'setroute_pass_epoch';

interface SwapToastPayload {
  fromCode: string;
  toCode: string;
}

function readStoredRoleSeed(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.sessionStorage.getItem(ROLE_SEED_STORAGE_KEY);
  } catch {
    return null;
  }
}

function readStoredPassEpoch(): number | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(PASS_EPOCH_STORAGE_KEY);
    if (raw === null) return null;
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function writeStoredPassEpoch(epoch: number): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(PASS_EPOCH_STORAGE_KEY, String(epoch));
  } catch {
    // Ignore storage errors
  }
}

function redirectAfterStaleReset(currentEpoch?: number): void {
  if (typeof currentEpoch === 'number' && Number.isFinite(currentEpoch)) {
    writeStoredPassEpoch(currentEpoch);
  }
  const roleSeed = readStoredRoleSeed();
  if (roleSeed === 'E892') {
    navigateTo('/app/pass/E892', { replace: true });
    return;
  }
  try {
    window.sessionStorage.removeItem(STANDBY_ID_STORAGE_KEY);
  } catch {
    // Ignore
  }
  navigateTo('/app', { replace: true });
}

function readAndConsumeSwapToast(targetCode: string): SwapToastPayload | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(SWAP_TOAST_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SwapToastPayload;
    if (parsed && parsed.toCode?.toUpperCase() === targetCode.toUpperCase()) {
      window.sessionStorage.removeItem(SWAP_TOAST_STORAGE_KEY);
      return parsed;
    }
  } catch {
    // Ignore parse/storage errors
  }
  return null;
}

export interface FanPassPageProps {
  code: string;
}

export function FanPassPage({ code }: FanPassPageProps) {
  const normalizedCode = code.trim().toUpperCase();

  const [passDetail, setPassDetail] = useState<PassDetailResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [notFoundError, setNotFoundError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [updatingField, setUpdatingField] = useState<'zone' | 'flexible' | null>(null);
  const [respondingOffer, setRespondingOffer] = useState<boolean>(false);
  const [dismissedResolvedOfferId, setDismissedResolvedOfferId] = useState<string | null>(null);
  const [swapToast, setSwapToast] = useState<SwapToastPayload | null>(() =>
    readAndConsumeSwapToast(normalizedCode),
  );

  const loadReqCounterRef = useRef<number>(0);
  const snapshotRef = useRef<FestivalSnapshot | null>(null);

  const loadPass = useCallback(async (targetCode: string, showSpinner = false) => {
    if (!targetCode) return;
    const reqId = ++loadReqCounterRef.current;
    if (showSpinner) {
      setLoading(true);
    }
    try {
      const detail = await apiGetPass(targetCode);
      if (reqId !== loadReqCounterRef.current) return;
      writeStoredPassEpoch(detail.snapshot.resetEpoch);
      setPassDetail(detail);
      setNotFoundError(null);
    } catch (err) {
      if (reqId !== loadReqCounterRef.current) return;
      const roleSeed = readStoredRoleSeed();
      const storedPassEpoch = readStoredPassEpoch();
      const snap = snapshotRef.current;

      if (
        (roleSeed === 'E892' && targetCode !== 'E892') ||
        (storedPassEpoch !== null && snap !== null && storedPassEpoch < snap.resetEpoch)
      ) {
        redirectAfterStaleReset(snap?.resetEpoch);
        return;
      }

      setNotFoundError(
        err instanceof Error
          ? err.message
          : `Pass-ul ${targetCode} nu a fost găsit în sistem.`,
      );
    } finally {
      if (reqId === loadReqCounterRef.current) {
        setLoading(false);
      }
    }
  }, []);

  // Mandatory Refinement #2: persist E892 role seed on mount/code change
  useEffect(() => {
    if (normalizedCode === 'E892') {
      try {
        window.sessionStorage.setItem(ROLE_SEED_STORAGE_KEY, 'E892');
      } catch {
        // Ignore storage errors
      }
    }

    const pendingToast = readAndConsumeSwapToast(normalizedCode);
    if (pendingToast) {
      setSwapToast(pendingToast);
    }

    setActionError(null);
    void loadPass(normalizedCode, true);
  }, [normalizedCode, loadPass]);

  const handleResetEpochChange = useCallback(
    (_newEpoch: number, nextSnapshot: FestivalSnapshot) => {
      writeStoredPassEpoch(nextSnapshot.resetEpoch);
      setPassDetail(null);
      setSwapToast(null);
      setDismissedResolvedOfferId(null);
      setActionError(null);

      const roleSeed = readStoredRoleSeed();
      if (roleSeed === 'E892') {
        if (window.location.pathname.toUpperCase() !== '/APP/PASS/E892') {
          navigateTo('/app/pass/E892', { replace: true });
        } else {
          void loadPass('E892', false);
        }
        return;
      }

      try {
        window.sessionStorage.removeItem(STANDBY_ID_STORAGE_KEY);
      } catch {
        // Ignore
      }
      navigateTo('/app', { replace: true });
    },
    [loadPass],
  );

  const { snapshot, connected, error: sseError } = useFestivalSnapshot({
    onResetEpochChange: handleResetEpochChange,
  });
  snapshotRef.current = snapshot;

  // Overlay live SSE snapshot entities on top of fetched PassDetailResponse for 0ms updates
  const booking: BookingRecord | null = useMemo(() => {
    const fromSnapshot =
      snapshot?.bookings.find((b) => b.passCode.toUpperCase() === normalizedCode) ?? null;
    if (fromSnapshot) return fromSnapshot;
    if (!snapshot && passDetail?.booking.passCode.toUpperCase() === normalizedCode) {
      return passDetail.booking;
    }
    return null;
  }, [snapshot, passDetail, normalizedCode]);

  const session: ActivitySession | null = useMemo(() => {
    if (!booking) return null;
    const fromSnapshot =
      snapshot?.sessions.find((s) => s.id === booking.sessionId) ?? null;
    if (fromSnapshot) return fromSnapshot;
    if (passDetail?.session.id === booking.sessionId) {
      return passDetail.session;
    }
    return null;
  }, [booking, snapshot?.sessions, passDetail]);

  const flexOffersForThisPass = useMemo<SwapOfferRecord[]>(() => {
    if (!booking) return [];
    const offers = snapshot?.swapOffers ?? [];
    return offers.filter(
      (o) =>
        o.flexBookingId === booking.id ||
        (o.flexPassCode !== null && o.flexPassCode.toUpperCase() === booking.passCode.toUpperCase()),
    );
  }, [booking, snapshot?.swapOffers]);

  const pendingOffer: SwapOfferRecord | null = useMemo(() => {
    const fromSnapshot = flexOffersForThisPass.find((o) => o.status === 'PENDING') ?? null;
    if (fromSnapshot) return fromSnapshot;
    if (
      !snapshot &&
      passDetail?.pendingOffer &&
      passDetail.pendingOffer.status === 'PENDING' &&
      (passDetail.pendingOffer.flexBookingId === booking?.id ||
        passDetail.pendingOffer.flexPassCode?.toUpperCase() === normalizedCode)
    ) {
      return passDetail.pendingOffer;
    }
    return null;
  }, [flexOffersForThisPass, snapshot, passDetail, booking?.id, normalizedCode]);

  const completedFlexOffer: SwapOfferRecord | null = useMemo(() => {
    return flexOffersForThisPass.find((o) => o.status === 'COMPLETED') ?? null;
  }, [flexOffersForThisPass]);

  const latestWithdrawnOrDeclinedOffer: SwapOfferRecord | null = useMemo(() => {
    const resolved = flexOffersForThisPass.filter(
      (o) => o.status === 'WITHDRAWN' || o.status === 'DECLINED',
    );
    if (resolved.length > 0) {
      return [...resolved].sort((a, b) => b.createdAtMs - a.createdAtMs)[0] ?? null;
    }
    const fallback = passDetail?.latestResolvedOffer ?? null;
    if (
      !snapshot &&
      fallback &&
      (fallback.status === 'WITHDRAWN' || fallback.status === 'DECLINED') &&
      (fallback.flexBookingId === booking?.id ||
        fallback.flexPassCode?.toUpperCase() === normalizedCode)
    ) {
      return fallback;
    }
    return null;
  }, [flexOffersForThisPass, snapshot, passDetail, booking?.id, normalizedCode]);

  // Keep PassDetailResponse synchronized when show schedule or clock changes over SSE
  const showsSignature = useMemo(
    () => snapshot?.shows.map((s) => `${s.id}:${s.timeMinutes}`).join('|') ?? '',
    [snapshot?.shows],
  );

  useEffect(() => {
    if (!snapshot || !normalizedCode) return;
    const existsInSnapshot = snapshot.bookings.some(
      (b) => b.passCode.toUpperCase() === normalizedCode,
    );
    if (existsInSnapshot) {
      writeStoredPassEpoch(snapshot.resetEpoch);
      setNotFoundError(null);
      setLoading(false);
      return;
    }

    const roleSeed = readStoredRoleSeed();
    const storedPassEpoch = readStoredPassEpoch();
    if (
      (roleSeed === 'E892' && normalizedCode !== 'E892') ||
      (storedPassEpoch !== null && storedPassEpoch < snapshot.resetEpoch)
    ) {
      redirectAfterStaleReset(snapshot.resetEpoch);
    }
  }, [snapshot, normalizedCode, notFoundError]);

  useEffect(() => {
    const snap = snapshotRef.current;
    if (!snap || !normalizedCode) return;
    const existsInSnapshot = snap.bookings.some(
      (b) => b.passCode.toUpperCase() === normalizedCode,
    );
    if (!existsInSnapshot) return;
    void loadPass(normalizedCode, false);
  }, [showsSignature, normalizedCode, loadPass, snapshot?.resetEpoch]);

  // Atomic Swap Auto-Redirect to newly issued West Booth pass
  useEffect(() => {
    if (!booking) return;
    const nextCode =
      (booking.status === 'SWAPPED_OUT' && booking.replacedByPassCode
        ? booking.replacedByPassCode
        : null) ||
      (completedFlexOffer?.newFlexPassCode ?? null);

    if (nextCode && nextCode.toUpperCase() !== normalizedCode) {
      const toastPayload: SwapToastPayload = {
        fromCode: booking.passCode,
        toCode: nextCode.toUpperCase(),
      };
      try {
        window.sessionStorage.setItem(SWAP_TOAST_STORAGE_KEY, JSON.stringify(toastPayload));
      } catch {
        // Ignore
      }
      setSwapToast(toastPayload);
      navigateTo(`/app/pass/${encodeURIComponent(nextCode.toUpperCase())}`, {
        replace: true,
      });
    }
  }, [booking, completedFlexOffer, normalizedCode]);

  // Compute live Onward Route math (dynamic against live shows + fallback to PassDetailResponse)
  const onwardRouteInfo = useMemo(() => {
    if (!booking || !session || !booking.onwardStage) return null;

    const walkMins =
      getWalkMinutes(session.boothZone, booking.onwardStage) ??
      passDetail?.onwardWalkMinutes ??
      0;
    const arrivalMins = session.endTime + walkMins;

    const activeShows = snapshot?.shows ?? passDetail?.snapshot.shows ?? [];
    const matchedShow = booking.onwardShowId
      ? activeShows.find((s) => s.id === booking.onwardShowId)
      : activeShows.find((s) => s.stage === booking.onwardStage);

    const targetMins = matchedShow
      ? matchedShow.timeMinutes - (booking.bufferMinutes ?? 0)
      : (passDetail?.onwardTargetMinutes ?? null);

    const reserveMins =
      targetMins !== null
        ? targetMins - arrivalMins
        : (passDetail?.onwardReserveMinutes ?? null);

    return {
      walkMins,
      arrivalMins,
      targetMins,
      reserveMins,
      showTitle: matchedShow?.title ?? null,
    };
  }, [booking, session, snapshot?.shows, passDetail]);

  const handleZoneChange = async (nextZone: FestivalZone) => {
    if (!booking) return;
    setUpdatingField('zone');
    setActionError(null);
    try {
      const updated = await apiUpdatePass(booking.passCode, { currentZone: nextZone });
      setPassDetail(updated);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Zona actuală nu a putut fi actualizată.',
      );
    } finally {
      setUpdatingField(null);
    }
  };

  const handleFlexibleToggle = async () => {
    if (!booking) return;
    setUpdatingField('flexible');
    setActionError(null);
    try {
      const updated = await apiUpdatePass(booking.passCode, {
        flexible: !booking.flexible,
      });
      setPassDetail(updated);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Opțiunea de flexibilitate nu a putut fi salvată.',
      );
    } finally {
      setUpdatingField(null);
    }
  };

  const handleRespondFlexOffer = async (offerId: string, accept: boolean) => {
    setRespondingOffer(true);
    setActionError(null);
    try {
      const res = await apiRespondOffer(offerId, { actor: 'FLEX', accept });
      if (res.offer.status === 'COMPLETED' && res.offer.newFlexPassCode && booking) {
        const nextCode = res.offer.newFlexPassCode.toUpperCase();
        const toastPayload: SwapToastPayload = {
          fromCode: booking.passCode,
          toCode: nextCode,
        };
        try {
          window.sessionStorage.setItem(
            SWAP_TOAST_STORAGE_KEY,
            JSON.stringify(toastPayload),
          );
        } catch {
          // Ignore
        }
        setSwapToast(toastPayload);
        navigateTo(`/app/pass/${encodeURIComponent(nextCode)}`, { replace: true });
      }
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Răspunsul la ofertă nu a putut fi procesat.',
      );
    } finally {
      setRespondingOffer(false);
    }
  };

  // Status Pill Computation
  const statusMeta = useMemo(() => {
    if (!booking) return null;
    if (booking.status === 'CHECKED_IN') {
      const verified = booking.verifiedCount ?? booking.groupSize;
      return {
        label: `Check-in Verificat (${verified}/${booking.groupSize} pers.)`,
        tone: 'emerald' as const,
      };
    }
    if (booking.status === 'SWAPPED_OUT' || booking.status === 'CANCELLED') {
      return {
        label: 'Înlocuit / Anulat',
        tone: 'coral' as const,
      };
    }
    if (booking.lockedByOfferId !== null || pendingOffer !== null) {
      return {
        label: 'Blocat & Protejat — Ofertă în curs',
        tone: 'amber' as const,
      };
    }
    return {
      label: 'Pass Activ',
      tone: 'emerald' as const,
    };
  }, [booking, pendingOffer]);

  const storedRoleSeed = readStoredRoleSeed();
  const storedPassEpoch = readStoredPassEpoch();
  const awaitingStaleEpochRedirect =
    !booking &&
    ((storedRoleSeed === 'E892' && normalizedCode !== 'E892') ||
      (!snapshot && storedPassEpoch !== null && !sseError) ||
      (snapshot !== null &&
        storedPassEpoch !== null &&
        storedPassEpoch < snapshot.resetEpoch));

  return (
    <div className="min-h-dvh bg-[#080A10] text-[#F8FAFC]">
      <FanHeader
        festivalClock={snapshot?.festivalClock ?? passDetail?.snapshot.festivalClock ?? null}
        connected={connected}
      />

      <main className="mx-auto flex w-full max-w-md flex-col gap-4 px-4 pt-5 pb-10">
        {/* Global Error Banner */}
        {actionError || sseError ? (
          <div
            role="alert"
            data-testid="pass-error-banner"
            className="flex items-start justify-between gap-3 rounded-2xl border border-[#EF4444]/40 bg-[#EF4444]/12 px-4 py-3 text-xs leading-relaxed text-[#FECACA]"
          >
            <div className="flex items-start gap-2.5">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#EF4444]" strokeWidth={2} />
              <span>{actionError || sseError}</span>
            </div>
            {actionError ? (
              <button
                id="dismiss-pass-error-btn"
                data-testid="dismiss-pass-error-btn"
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

        {/* Swap Success Confirmation Toast / Banner */}
        {swapToast ? (
          <section
            id="pass-swap-confirmed-banner"
            data-testid="pass-swap-confirmed-banner"
            role="status"
            className="flex items-start justify-between gap-3 rounded-2xl border border-[#10B981]/40 bg-[#10B981]/12 p-4 text-[#D1FAE5]"
          >
            <div className="flex items-start gap-2.5">
              <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-[#10B981]" strokeWidth={2} />
              <div>
                <h2 className="text-sm font-semibold text-[#F8FAFC]">
                  Mutare mai devreme confirmată!
                </h2>
                <p className="mt-0.5 text-xs leading-relaxed text-[#D1FAE5]">
                  Ambele grupuri au acceptat. Noul vostru Pass{' '}
                  <span className="font-mono font-semibold tabular-nums">
                    {swapToast.toCode}
                  </span>{' '}
                  a înlocuit automat rezervarea anterioară{' '}
                  <span className="font-mono font-semibold tabular-nums">
                    {swapToast.fromCode}
                  </span>
                  .
                </p>
              </div>
            </div>
            <button
              id="dismiss-swap-toast-btn"
              data-testid="dismiss-swap-toast-btn"
              type="button"
              onClick={() => setSwapToast(null)}
              aria-label="Închide confirmarea"
              className="inline-flex min-h-[44px] min-w-[44px] -my-1 -mr-1 shrink-0 items-center justify-center rounded-xl text-[#D1FAE5]/80 hover:bg-white/5 hover:text-white cursor-pointer"
            >
              <X className="h-4 w-4" strokeWidth={2} />
            </button>
          </section>
        ) : null}

        {(loading && !booking) || awaitingStaleEpochRedirect ? (
          <div className="rounded-2xl border border-white/10 bg-[#111622] p-8 text-center text-sm text-[#94A3B8]">
            Se încarcă Pass-ul <span className="font-mono">{normalizedCode}</span>...
          </div>
        ) : !booking || !session ? (
          <section
            id="pass-not-found-card"
            data-testid="pass-not-found-card"
            className="rounded-2xl border border-white/10 bg-[#111622] p-6 text-center"
          >
            <h1 className="text-lg font-semibold tracking-[-0.02em] text-[#F8FAFC]">
              Pass-ul {normalizedCode} nu a fost găsit
            </h1>
            <p className="mt-2 text-xs leading-relaxed text-[#94A3B8]">
              {notFoundError ||
                'Verifică cele 4 caractere ale codului de rezervare sau creează un plan nou.'}
            </p>
            <button
              id="pass-back-to-app-btn"
              data-testid="pass-back-to-app-btn"
              type="button"
              onClick={() => navigateTo('/app')}
              className="mt-5 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#3B82F6] px-4 py-2.5 text-sm font-semibold text-white transition-transform hover:bg-[#2563EB] active:scale-[0.98] cursor-pointer"
            >
              <ArrowLeft className="h-4 w-4" strokeWidth={2} />
              <span>Înapoi la planificare</span>
            </button>
          </section>
        ) : (
          <>
            {/* Real-Time Early-Move Offer Card (PENDING) */}
            {pendingOffer && booking.status === 'ACTIVE' ? (
              <OfferCard
                offer={pendingOffer}
                actor="FLEX"
                passCode={booking.passCode}
                submitting={respondingOffer}
                onRespond={handleRespondFlexOffer}
              />
            ) : null}

            {/* Withdrawn / Declined Offer Protection Explanation Banner */}
            {!pendingOffer &&
            latestWithdrawnOrDeclinedOffer &&
            dismissedResolvedOfferId !== latestWithdrawnOrDeclinedOffer.id &&
            booking.status === 'ACTIVE' ? (
              <section
                id="flex-offer-resolved-banner"
                data-testid="flex-offer-resolved-banner"
                role="alert"
                className="rounded-2xl border border-[#F59E0B]/40 bg-[#111622] p-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    <ShieldCheck
                      className="mt-0.5 h-4 w-4 shrink-0 text-[#10B981]"
                      strokeWidth={2}
                    />
                    <div>
                      <h2 className="text-sm font-semibold text-[#F8FAFC]">
                        Rezervarea {booking.passCode} a rămas 100% activă
                      </h2>
                      <p className="mt-1 text-xs leading-relaxed text-[#94A3B8]">
                        {latestWithdrawnOrDeclinedOffer.explanationRo ||
                          `Oferta de mutare mai devreme s-a închis. Locul vostru la ${session.boothZone} (${minutesToHHMM(session.startTime)}) este neschimbat.`}
                      </p>
                      <p className="mt-2 font-mono text-[11px] font-semibold tabular-nums text-[#10B981]">
                         Protejat pe {session.boothZone} · {minutesToHHMM(session.startTime)} –{' '}
                        {minutesToHHMM(session.endTime)}
                      </p>
                    </div>
                  </div>
                  <button
                    id="dismiss-flex-resolved-btn"
                    data-testid="dismiss-flex-resolved-btn"
                    type="button"
                    onClick={() =>
                      setDismissedResolvedOfferId(latestWithdrawnOrDeclinedOffer.id)
                    }
                    aria-label="Închide notificarea"
                    className="inline-flex min-h-[44px] min-w-[44px] -my-1 -mr-1 shrink-0 items-center justify-center rounded-xl text-[#94A3B8] hover:bg-white/5 hover:text-white cursor-pointer"
                  >
                    <X className="h-4 w-4" strokeWidth={2} />
                  </button>
                </div>
              </section>
            ) : null}

            {/* APPLE-WALLET-STYLE DIGITAL PASS CARD */}
            <article
              id="digital-wallet-pass"
              data-testid="digital-wallet-pass"
              className="overflow-hidden rounded-3xl border border-white/15 bg-[#111622] shadow-[0_20px_54px_rgba(0,0,0,0.65)]"
            >
              {/* Top Pass Header */}
              <div className="border-b border-white/10 bg-[#171E2E] px-5 pt-5 pb-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  {statusMeta ? (
                    <span
                      id="pass-status-pill"
                      data-testid="pass-status-pill"
                      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${
                        statusMeta.tone === 'emerald'
                          ? 'border-[#10B981]/35 bg-[#10B981]/15 text-[#10B981]'
                          : statusMeta.tone === 'amber'
                            ? 'border-[#F59E0B]/40 bg-[#F59E0B]/15 text-[#F59E0B]'
                            : 'border-[#EF4444]/40 bg-[#EF4444]/15 text-[#EF4444]'
                      }`}
                    >
                      {statusMeta.tone === 'amber' ? (
                        <Lock className="h-3.5 w-3.5" strokeWidth={2} />
                      ) : statusMeta.tone === 'emerald' ? (
                        <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={2} />
                      ) : (
                        <AlertCircle className="h-3.5 w-3.5" strokeWidth={2} />
                      )}
                      <span>{statusMeta.label}</span>
                    </span>
                  ) : null}

                  <span className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-[#080A10]/60 px-2.5 py-1 text-xs font-medium text-[#F8FAFC]">
                    <Users className="h-3.5 w-3.5 text-[#3B82F6]" strokeWidth={2} />
                    <span>{booking.groupSize} persoane</span>
                  </span>
                </div>

                <div className="mt-4">
                  <p className="text-xs font-medium text-[#94A3B8]">{session.title}</p>
                  <h1 className="mt-0.5 text-2xl font-bold tracking-[-0.03em] text-[#F8FAFC]">
                    {session.boothZone}
                  </h1>
                </div>

                <div className="mt-3 flex flex-wrap items-baseline justify-between gap-2">
                  <div
                    data-testid="pass-session-interval"
                    className="font-mono text-2xl font-semibold tabular-nums text-[#F8FAFC]"
                  >
                    {minutesToHHMM(session.startTime)} – {minutesToHHMM(session.endTime)}
                  </div>
                  <div
                    data-testid="pass-cutoff-time"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#080A10]/70 px-2.5 py-1 font-mono text-xs font-semibold tabular-nums text-[#F8FAFC]"
                  >
                    <Clock className="h-3.5 w-3.5 text-[#3B82F6]" strokeWidth={2} />
                    <span>Check-in până la {minutesToHHMM(session.cutoffTime)}</span>
                  </div>
                </div>

                <div className="mt-3.5 flex items-center justify-between border-t border-white/10 pt-3 text-xs">
                  <div>
                    <span className="text-[#64748B]">Titular grup</span>
                    <p
                      data-testid="pass-group-name"
                      className="mt-0.5 text-sm font-semibold text-[#F8FAFC]"
                    >
                      {booking.groupName}
                    </p>
                  </div>
                  <div className="text-right">
                    <span className="text-[#64748B]">Zonă curentă</span>
                    <p className="mt-0.5 text-sm font-medium text-[#F8FAFC]">
                      {booking.currentZone}
                    </p>
                  </div>
                </div>
              </div>

              {/* Ticket Notch Divider */}
              <div className="relative flex items-center justify-between bg-[#111622] py-1">
                <span className="-ml-3 h-6 w-6 rounded-full border-r border-white/15 bg-[#080A10]" />
                <div className="mx-2 flex-1 border-t border-dashed border-white/15" />
                <span className="-mr-3 h-6 w-6 rounded-full border-l border-white/15 bg-[#080A10]" />
              </div>

              {/* Pure-White High-Contrast QR Block + Code + Onward Route */}
              <div className="flex flex-col items-center px-5 pt-3 pb-5">
                <div
                  data-testid="pass-qr-container"
                  className={`flex flex-col items-center rounded-2xl bg-white p-4 shadow-inner ${
                    booking.status === 'CANCELLED' || booking.status === 'SWAPPED_OUT'
                      ? 'opacity-45'
                      : ''
                  }`}
                >
                  <QRCodeSVG
                    value={booking.passCode}
                    size={172}
                    bgColor="#FFFFFF"
                    fgColor="#080A10"
                    level="M"
                  />
                  <div
                    id="pass-checkin-code"
                    data-testid="pass-checkin-code"
                    className="mt-2.5 font-mono text-2xl font-bold tracking-[0.22em] tabular-nums text-[#080A10]"
                  >
                    {booking.passCode}
                  </div>
                </div>

                {booking.status === 'SWAPPED_OUT' && booking.replacedByPassCode ? (
                  <button
                    id="pass-go-to-replacement-btn"
                    data-testid="pass-go-to-replacement-btn"
                    type="button"
                    onClick={() =>
                      navigateTo(
                        `/app/pass/${encodeURIComponent(booking.replacedByPassCode!)}`,
                        { replace: true },
                      )
                    }
                    className="mt-4 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#3B82F6] px-4 py-2.5 text-sm font-semibold text-white cursor-pointer"
                  >
                    <span>Deschide noul Pass ({booking.replacedByPassCode})</span>
                    <ArrowRight className="h-4 w-4" strokeWidth={2} />
                  </button>
                ) : null}

                {/* Onward Route Block vs Clean Informational Walking Strip */}
                <div
                  id="pass-onward-route-block"
                  data-testid="pass-onward-route-block"
                  className="mt-4 w-full rounded-xl border border-white/10 bg-[#080A10] px-3.5 py-3"
                >
                  {booking.onwardStage && onwardRouteInfo ? (
                    <div>
                      <div className="flex items-center justify-between text-[11px] text-[#94A3B8]">
                        <span className="inline-flex items-center gap-1.5 font-medium">
                          <Footprints className="h-3.5 w-3.5 text-[#3B82F6]" strokeWidth={2} />
                          Traseu după filmare
                        </span>
                        {onwardRouteInfo.targetMins !== null ? (
                          <span className="font-mono tabular-nums">
                            Țintă {minutesToHHMM(onwardRouteInfo.targetMins)}
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-1 font-mono text-xs font-semibold leading-relaxed tabular-nums text-[#F8FAFC]">
                        {minutesToHHMM(session.endTime)} {session.boothZone} {'->'}{' '}
                        {minutesToHHMM(onwardRouteInfo.arrivalMins)} {booking.onwardStage}
                        {onwardRouteInfo.reserveMins !== null ? (
                          <span
                            className={
                              onwardRouteInfo.reserveMins >= 0
                                ? 'text-[#10B981]'
                                : 'text-[#EF4444]'
                            }
                          >
                            {' '}
                            ·{' '}
                            {onwardRouteInfo.reserveMins >= 0
                              ? `${onwardRouteInfo.reserveMins} min rezervă`
                              : `${Math.abs(onwardRouteInfo.reserveMins)} min după țintă`}
                          </span>
                        ) : null}
                      </p>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2 text-xs text-[#94A3B8]">
                      <Footprints
                        className="h-4 w-4 shrink-0 text-[#3B82F6]"
                        strokeWidth={2}
                      />
                      <span className="font-mono tabular-nums text-[#F8FAFC]">
                        Distanță pietonală:{' '}
                        {getWalkMinutes(session.boothZone, 'Main Stage')} min până la Main Stage
                      </span>
                    </div>
                  )}
                </div>
              </div>
            </article>

            {/* Interactive Real-World Controls (Live SQLite Sync) */}
            {booking.status === 'ACTIVE' ? (
              <section
                id="pass-live-preferences"
                data-testid="pass-live-preferences"
                className="space-y-3.5 rounded-2xl border border-white/10 bg-[#111622] p-4"
              >
                <h2 className="text-xs font-semibold tracking-wide uppercase text-[#94A3B8]">
                  Preferințe în timp real
                </h2>

                {/* Dropdown "Zona ta actuală" */}
                <div>
                  <label
                    htmlFor="pass-current-zone-select"
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-[#F8FAFC]"
                  >
                    <MapPin className="h-3.5 w-3.5 text-[#3B82F6]" strokeWidth={2} />
                    Zona ta actuală
                  </label>
                  <select
                    id="pass-current-zone-select"
                    data-testid="pass-current-zone-select"
                    disabled={updatingField === 'zone'}
                    value={booking.currentZone}
                    onChange={(e) => void handleZoneChange(e.target.value as FestivalZone)}
                    className="mt-1.5 block min-h-[44px] w-full rounded-xl border border-white/15 bg-[#171E2E] px-3.5 text-sm font-medium text-[#F8FAFC] focus:border-[#3B82F6] focus:outline-none disabled:opacity-60 cursor-pointer"
                  >
                    {FESTIVAL_ZONES.map((zone) => (
                      <option key={zone} value={zone} className="bg-[#111622] text-[#F8FAFC]">
                        {zone}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Toggle "Deschis să intrăm mai devreme" */}
                <button
                  id="pass-flexible-toggle"
                  data-testid="pass-flexible-toggle"
                  type="button"
                  role="switch"
                  aria-checked={booking.flexible}
                  disabled={updatingField === 'flexible'}
                  onClick={() => void handleFlexibleToggle()}
                  className="flex min-h-[52px] w-full items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#171E2E] px-3.5 py-2.5 text-left transition-colors hover:border-white/20 disabled:opacity-60 cursor-pointer"
                >
                  <div>
                    <div className="text-sm font-semibold text-[#F8FAFC]">
                      Deschis să intrăm mai devreme
                    </div>
                    <p className="mt-0.5 text-xs text-[#94A3B8]">
                      Primești o ofertă protejată dacă se eliberează un interval anterior compatibil.
                    </p>
                  </div>

                  <span
                    aria-hidden="true"
                    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                      booking.flexible ? 'bg-[#3B82F6]' : 'bg-[#080A10]'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 rounded-full bg-white transition-transform ${
                        booking.flexible ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </span>
                </button>
              </section>
            ) : null}
          </>
        )}
      </main>
    </div>
  );
}

export default FanPassPage;
