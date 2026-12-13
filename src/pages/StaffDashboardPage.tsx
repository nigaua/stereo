import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { CheckCircle2, Minus, Plus, Power, RotateCcw, Trash2 } from 'lucide-react';
import {
  CATEGORY_META,
  CATEGORY_ORDER,
  formatFestivalMinutes,
  getZoneAnchor,
  type LiveVenue,
  type SlotBooking,
  type VenuePatchPayload,
  type VenueServiceMode,
} from '@/data/mockVenues';
import {
  addVenueSlot,
  cancelSlotBooking,
  deleteVenueSlot,
  occupySlotWalkIn,
  patchLiveVenue,
  resetAllLiveVenues,
  useLiveVenues,
  verifyCheckIn,
} from '@/hooks/useLiveVenues';
import { computeVenueTiming } from '@/utils/routeCalculator';
import { BubbleText, FlipNumber, LogoSticker } from '@/components/brand/Brand';
import { PaperBurst, PaperTicker } from '@/components/brand/PaperEffects';
import {
  CATEGORY_ICON,
  IconBell,
  IconCalendar,
  IconCheck,
  IconClock,
  IconLock,
  IconQueue,
  IconShield,
  IconStop,
  IconSwap,
  IconTicket,
  IconUTurn,
  IconUsers,
  LiveBeacon,
} from '@/components/brand/RoadIcons';
import { CATEGORY_BRAND } from '@/design/brand';
import { useBrandMotion } from '@/design/motion';
import { cn } from '@/lib/cn';

interface StepperRowProps {
  id: string;
  label: string;
  hint?: string;
  value: number;
  min: number;
  max: number;
  bigSteps?: boolean;
  onChange: (next: number) => void;
}

function StepperRow({ id, label, hint, value, min, max, bigSteps = false, onChange }: StepperRowProps) {
  const clamp = (n: number) => Math.max(min, Math.min(max, Math.round(n)));

  return (
    <div className="rounded-[14px] bg-paper-dim p-3.5 text-ink">
      <div className="flex items-start justify-between gap-2">
        <div>
          <label htmlFor={id} className="text-[14px] font-extrabold">
            {label}
          </label>
          {hint ? <p className="mt-0.5 text-[12px] font-medium text-ink/65">{hint}</p> : null}
        </div>
        <span className="font-mono text-[22px] leading-none font-bold">
          <FlipNumber value={value} />
        </span>
      </div>

      <div className="mt-3 flex items-center gap-1">
        {bigSteps ? (
          <button
            type="button"
            id={`${id}-minus-5`}
            disabled={value <= min}
            onClick={() => onChange(clamp(value - 5))}
            className="inline-flex h-11 min-w-[38px] shrink-0 items-center justify-center rounded-[10px] border border-ink/25 bg-paper font-mono text-[13px] font-bold hover:bg-white active:scale-95 disabled:opacity-35 cursor-pointer"
          >
            -5
          </button>
        ) : null}

        <button
          type="button"
          id={`${id}-minus`}
          aria-label={`Scade ${label}`}
          disabled={value <= min}
          onClick={() => onChange(clamp(value - 1))}
          className="inline-flex h-11 min-w-[44px] shrink-0 items-center justify-center rounded-[10px] bg-ink text-paper hover:bg-asphalt-raised active:scale-95 disabled:opacity-35 cursor-pointer"
        >
          <Minus className="h-5 w-5" strokeWidth={3} />
        </button>

        <input
          id={id}
          type="number"
          inputMode="numeric"
          min={min}
          max={max}
          value={value}
          onChange={(e) => {
            const parsed = Number(e.target.value);
            if (Number.isFinite(parsed)) {
              onChange(clamp(parsed));
            }
          }}
          className="h-11 min-w-[54px] flex-1 rounded-[10px] border-2 border-ink bg-white px-1.5 text-center font-mono text-[17px] font-bold text-ink tabular-nums focus:outline-none focus-visible:outline-[3px] focus-visible:outline-ultramarine"
        />

        <button
          type="button"
          id={`${id}-plus`}
          aria-label={`Crește ${label}`}
          disabled={value >= max}
          onClick={() => onChange(clamp(value + 1))}
          className="inline-flex h-11 min-w-[44px] shrink-0 items-center justify-center rounded-[10px] bg-ink text-paper hover:bg-asphalt-raised active:scale-95 disabled:opacity-35 cursor-pointer"
        >
          <Plus className="h-5 w-5" strokeWidth={3} />
        </button>

        {bigSteps ? (
          <button
            type="button"
            id={`${id}-plus-5`}
            disabled={value >= max}
            onClick={() => onChange(clamp(value + 5))}
            className="inline-flex h-11 min-w-[38px] shrink-0 items-center justify-center rounded-[10px] border border-ink/25 bg-paper font-mono text-[13px] font-bold hover:bg-white active:scale-95 disabled:opacity-35 cursor-pointer"
          >
            +5
          </button>
        ) : null}
      </div>
    </div>
  );
}

interface DraftFields {
  serviceMode: VenueServiceMode;
  activeStations: number;
  groupOrderTogether: boolean;
  batchCapacity: number;
  availableSpotsNow: number;
  slotCapacity: number;
  slotDurationMinutes: number;
  physicalQueue: number;
  virtualQueue: number;
  serviceMinutes: number;
  dwellMinutes: number;
}

function toDraft(v: LiveVenue): DraftFields {
  return {
    serviceMode: v.serviceMode,
    activeStations: v.activeStations,
    groupOrderTogether: v.groupOrderTogether,
    batchCapacity: v.batchCapacity,
    availableSpotsNow: v.availableSpotsNow,
    slotCapacity: v.slotCapacity,
    slotDurationMinutes: v.slotDurationMinutes,
    physicalQueue: v.physicalQueue,
    virtualQueue: v.virtualQueue,
    serviceMinutes: v.serviceMinutes,
    dwellMinutes: v.dwellMinutes,
  };
}

function SseBadge({ connected, testId }: { connected: boolean; testId?: string }) {
  return (
    <span
      role="status"
      data-testid={testId}
      className={cn(
        'stamp text-[12px]',
        connected ? 'stamp-green' : 'bg-pink-soft text-ink border-ink',
      )}
    >
      <LiveBeacon live={connected} className={connected ? 'bg-ink' : 'bg-pink-deep'} />
      <span>{connected ? 'LIVE' : 'SYNC...'}</span>
    </span>
  );
}

function Panel({ title, children, id }: { title: string; children: React.ReactNode; id?: string }) {
  return (
    <section id={id} className="sticker space-y-3 bg-paper p-4 text-ink">
      <h2 className="text-[13px] font-extrabold tracking-[0.1em] uppercase text-ink/70">{title}</h2>
      {children}
    </section>
  );
}

function sourceLabelRo(source: SlotBooking['source']): string {
  switch (source) {
    case 'WALK_IN':
      return 'Walk-in';
    case 'STANDBY_SWAP':
      return 'Standby Swap';
    case 'STANDBY_DIRECT':
      return 'Standby Direct';
    case 'SWAP_FLEX_MOVED':
      return 'Mutat prin Swap';
    default:
      return 'Rezervare Directă';
  }
}

export function StaffDashboardPage() {
  const motionKit = useBrandMotion();
  const {
    venues,
    staffRoutes,
    staffSlotBookings,
    staffStandbyRequests,
    staffSwapOffers,
    lockedSwapSlotIds,
    connected,
  } = useLiveVenues({ role: 'staff' });

  const [selectedVenueId, setSelectedVenueId] = useState<string | null>(null);
  const [draft, setDraft] = useState<DraftFields | null>(null);
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [publishBurst, setPublishBurst] = useState(0);

  // Slot creator form state
  const [newSlotTime, setNewSlotTime] = useState('19:20');
  const [slotBusyId, setSlotBusyId] = useState<string | null>(null);
  const [walkInSizeBySlot, setWalkInSizeBySlot] = useState<Record<string, number>>({});
  const [slotCheckInCountByBooking, setSlotCheckInCountByBooking] = useState<
    Record<string, number>
  >({});

  // Unified Check-in panel state
  const [checkInCode, setCheckInCode] = useState('');
  const [checkInPresentCount, setCheckInPresentCount] = useState(2);
  const [checkInSubmitting, setCheckInSubmitting] = useState(false);
  const [checkInFeedback, setCheckInFeedback] = useState<{
    kind: 'ok' | 'err';
    status: number;
    text: string;
  } | null>(null);

  const selectedVenue = useMemo(
    () => venues.find((v) => v.id === selectedVenueId) ?? null,
    [venues, selectedVenueId],
  );

  // Keep draft synchronized with live SSE updates
  useEffect(() => {
    if (!selectedVenue) {
      setDraft(null);
      return;
    }
    setDraft(toDraft(selectedVenue));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    selectedVenue?.id,
    selectedVenue?.updatedAtMs,
    selectedVenue?.virtualQueue,
    selectedVenue?.isLive,
    selectedVenue?.serviceMode,
  ]);

  const liveCount = useMemo(() => venues.filter((v) => v.isLive).length, [venues]);
  const lockedSwapSet = useMemo(() => new Set(lockedSwapSlotIds), [lockedSwapSlotIds]);

  const venueBookings = useMemo(
    () =>
      selectedVenue
        ? staffSlotBookings.filter((b) => b.venueId === selectedVenue.id)
        : [],
    [staffSlotBookings, selectedVenue],
  );

  const venueStandby = useMemo(
    () =>
      selectedVenue
        ? staffStandbyRequests.filter((r) => r.venueId === selectedVenue.id)
        : [],
    [staffStandbyRequests, selectedVenue],
  );

  const venueOffers = useMemo(
    () =>
      selectedVenue
        ? staffSwapOffers.filter(
            (o) => o.venueId === selectedVenue.id && o.status === 'PENDING',
          )
        : [],
    [staffSwapOffers, selectedVenue],
  );

  const venueActiveRoutes = useMemo(
    () =>
      selectedVenue
        ? staffRoutes.filter((r) =>
            r.stops.some((s) => s.venueId === selectedVenue.id),
          )
        : [],
    [staffRoutes, selectedVenue],
  );

  const handleSelectVenue = (venue: LiveVenue) => {
    setSelectedVenueId(venue.id);
    setDraft(toDraft(venue));
    setStatusNotice(null);
    setCheckInFeedback(null);
    setCheckInCode('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const applyFieldChange = (patch: Partial<DraftFields>) => {
    if (!selectedVenue || !draft) return;
    const next: DraftFields = { ...draft, ...patch };
    if (next.availableSpotsNow > next.batchCapacity) {
      next.availableSpotsNow = next.batchCapacity;
    }
    setDraft(next);

    // Push changes immediately when venue is LIVE or when configuring serviceMode/slot settings
    if (
      selectedVenue.isLive ||
      patch.serviceMode !== undefined ||
      patch.slotCapacity !== undefined ||
      patch.slotDurationMinutes !== undefined
    ) {
      const payload: VenuePatchPayload = { ...patch };
      if (patch.batchCapacity !== undefined && next.availableSpotsNow !== draft.availableSpotsNow) {
        payload.availableSpotsNow = next.availableSpotsNow;
      }
      void patchLiveVenue(selectedVenue.id, payload)
        .then(() => {
          if (selectedVenue.isLive) {
            setStatusNotice('Actualizat instant pe toate telefoanele (SSE).');
          }
        })
        .catch(() => {
          setStatusNotice('Eroare de conexiune la actualizare.');
        });
    }
  };

  const handlePublishLive = async () => {
    if (!selectedVenue || !draft || saving) return;
    setSaving(true);
    setStatusNotice(null);
    try {
      await patchLiveVenue(selectedVenue.id, { ...draft, isLive: true });
      setPublishBurst((c) => c + 1);
      setStatusNotice(
        `${selectedVenue.name} este acum LIVE pe hartă! Fiecare modificare se sincronizează automat.`,
      );
    } catch (err) {
      setStatusNotice(err instanceof Error ? err.message : 'Nu am putut publica datele live.');
    } finally {
      setSaving(false);
    }
  };

  const handleStopLive = async () => {
    if (!selectedVenue || saving) return;
    setSaving(true);
    setStatusNotice(null);
    try {
      await patchLiveVenue(selectedVenue.id, { isLive: false });
      setStatusNotice(`${selectedVenue.name} a fost trecut în Offline (Fără date).`);
    } catch (err) {
      setStatusNotice(err instanceof Error ? err.message : 'Nu am putut opri datele live.');
    } finally {
      setSaving(false);
    }
  };

  const handleResetAll = async () => {
    if (resetting) return;
    setResetting(true);
    setStatusNotice(null);
    setCheckInFeedback(null);
    try {
      await resetAllLiveVenues();
      setSelectedVenueId(null);
      setDraft(null);
      setStatusNotice('Toate locațiile au fost resetate la Cold Start (0 date live).');
    } catch (err) {
      setStatusNotice(err instanceof Error ? err.message : 'Resetarea a eșuat.');
    } finally {
      setResetting(false);
    }
  };

  const handleAddSlot = async () => {
    if (!selectedVenue || !draft || slotBusyId) return;
    setSlotBusyId('add-slot');
    setStatusNotice(null);
    try {
      const res = await addVenueSlot(selectedVenue.id, {
        startHHMM: newSlotTime,
        capacity: draft.slotCapacity,
        durationMinutes: draft.slotDurationMinutes,
      });
      setStatusNotice(
        `Slot ${res.slot.startHHMM} – ${res.slot.endHHMM} adăugat (cutoff ${res.slot.cutoffHHMM}, max ${res.slot.capacity} pers.).`,
      );
      // Suggest next convenient time (+30 min) without hardcoding presets
      const nextMins = res.slot.startMinutes + 30;
      if (nextMins <= 1620) {
        setNewSlotTime(formatFestivalMinutes(nextMins));
      }
    } catch (err) {
      setStatusNotice(err instanceof Error ? err.message : 'Nu am putut adăuga slotul.');
    } finally {
      setSlotBusyId(null);
    }
  };

  const handleDeleteSlot = async (slotId: string) => {
    if (!selectedVenue || slotBusyId) return;
    setSlotBusyId(`del:${slotId}`);
    setStatusNotice(null);
    try {
      await deleteVenueSlot(selectedVenue.id, slotId);
      setStatusNotice('Slot eliminat.');
    } catch (err) {
      setStatusNotice(err instanceof Error ? err.message : 'Nu am putut șterge slotul.');
    } finally {
      setSlotBusyId(null);
    }
  };

  const handleWalkInSlot = async (slotId: string, capacity: number) => {
    if (!selectedVenue || slotBusyId) return;
    setSlotBusyId(`walkin:${slotId}`);
    setStatusNotice(null);
    const size = walkInSizeBySlot[slotId] ?? capacity;
    try {
      const res = await occupySlotWalkIn(selectedVenue.id, slotId, size);
      setStatusNotice(
        `Walk-in înregistrat pe ${res.booking.startHHMM} (${res.booking.groupSize} pers., cod #${res.booking.passCode}).`,
      );
    } catch (err) {
      setStatusNotice(err instanceof Error ? err.message : 'Nu am putut înregistra walk-in.');
    } finally {
      setSlotBusyId(null);
    }
  };

  const handleCancelNoShow = async (booking: SlotBooking) => {
    if (slotBusyId) return;
    setSlotBusyId(`cancel:${booking.id}`);
    setStatusNotice(null);
    try {
      const res = await cancelSlotBooking(booking.id, { role: 'staff' });
      if (res.triggeredOffers.length > 0) {
        const offer = res.triggeredOffers[0];
        setStatusNotice(
          offer.kind === 'ONE_HOP_SWAP'
            ? `Slotul ${booking.startHHMM} s-a eliberat! Ofertă Smart Swap trimisă instant către #${offer.flexOldPassCode} și grupul din Standby.`
            : `Slotul ${booking.startHHMM} s-a eliberat! Ofertă directă trimisă primului grup din Standby.`,
        );
      } else {
        setStatusNotice(`Rezervarea #${booking.passCode} (${booking.startHHMM}) a fost anulată.`);
      }
    } catch (err) {
      setStatusNotice(err instanceof Error ? err.message : 'Anularea a eșuat.');
    } finally {
      setSlotBusyId(null);
    }
  };

  const handleRunCheckIn = async (codeOverride?: string, presentOverride?: number) => {
    if (!selectedVenue || checkInSubmitting) return;
    const targetCode = (codeOverride ?? checkInCode).trim().toUpperCase().replace(/^#/, '');
    const targetPresent = presentOverride ?? checkInPresentCount;
    if (!targetCode) {
      setCheckInFeedback({
        kind: 'err',
        status: 400,
        text: 'Introdu codul de 4 caractere (ex. K7M4).',
      });
      return;
    }

    setCheckInSubmitting(true);
    setCheckInFeedback(null);
    try {
      const res = await verifyCheckIn({
        venueId: selectedVenue.id,
        passCode: targetCode,
        presentCount: targetPresent,
      });
      if (res.ok) {
        setCheckInFeedback({
          kind: 'ok',
          status: res.status,
          text: res.messageRo ?? `Check-in validat pentru #${targetCode}.`,
        });
      } else {
        setCheckInFeedback({
          kind: 'err',
          status: res.status,
          text: res.error ?? 'Check-in respins.',
        });
      }
    } catch (err) {
      setCheckInFeedback({
        kind: 'err',
        status: 500,
        text: err instanceof Error ? err.message : 'Eroare de conexiune la check-in.',
      });
    } finally {
      setCheckInSubmitting(false);
    }
  };

  const notice = (
    <AnimatePresence>
      {statusNotice ? (
        <motion.div
          key={statusNotice}
          id={selectedVenue ? 'staff-status-notice' : undefined}
          role="status"
          aria-live="polite"
          initial={motionKit.reduced ? { opacity: 0 } : { opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0 }}
          transition={motionKit.glide}
          className="road-sign sign-blue px-4 py-3 text-[14px] font-bold"
        >
          {statusNotice}
        </motion.div>
      ) : null}
    </AnimatePresence>
  );

  // --- SCREEN B: Selected Venue Live Control Panel ---
  if (selectedVenue && draft) {
    const cat = CATEGORY_META[selectedVenue.category];
    const brand = CATEGORY_BRAND[selectedVenue.category];
    const CatIcon = CATEGORY_ICON[selectedVenue.category];
    const preview1 = computeVenueTiming(draft, 1);
    const preview4 = computeVenueTiming(draft, 4);

    // Quick-select pass chips for this venue (routes + slot bookings)
    const quickPassChips: Array<{
      code: string;
      label: string;
      groupSize: number;
      checkedIn: boolean;
    }> = [];
    for (const bk of venueBookings) {
      quickPassChips.push({
        code: bk.passCode,
        label: `Slot ${bk.startHHMM}`,
        groupSize: bk.groupSize,
        checkedIn: bk.status === 'CHECKED_IN',
      });
    }
    for (const rt of venueActiveRoutes) {
      const stop = rt.stops.find((s) => s.venueId === selectedVenue.id);
      if (!stop) continue;
      quickPassChips.push({
        code: rt.passCode,
        label: 'Rută App',
        groupSize: rt.groupSize,
        checkedIn: stop.status === 'CHECKED_IN',
      });
    }

    return (
      <div className="min-h-dvh overflow-x-clip pb-16 text-ink">
        <PaperTicker />
        <div className="mx-auto w-full max-w-2xl space-y-5 px-4 pt-5">
          {/* Header */}
          <header className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                id="staff-back-picker-btn"
                onClick={() => {
                  setSelectedVenueId(null);
                  setStatusNotice(null);
                  setCheckInFeedback(null);
                }}
                className="road-sign sign-paper inline-flex min-h-[44px] items-center gap-2 px-3.5 text-[13px] font-extrabold cursor-pointer active:scale-95"
              >
                <IconUTurn size={18} />
                <span>Schimbă locația</span>
              </button>

              <div className="relative flex items-center gap-2">
                <SseBadge connected={connected} />
                <span className="relative inline-flex">
                  <PaperBurst trigger={publishBurst} />
                  <motion.span
                    key={selectedVenue.isLive ? 'live' : 'off'}
                    id="staff-venue-status-badge"
                    initial={motionKit.reduced ? false : { scale: 1.4, rotate: -10, opacity: 0 }}
                    animate={{ scale: 1, rotate: -3, opacity: 1 }}
                    transition={motionKit.slap}
                    className={cn(
                      'stamp text-[12px]',
                      selectedVenue.isLive ? 'stamp-green' : '',
                    )}
                  >
                    <LiveBeacon live={selectedVenue.isLive} className={selectedVenue.isLive ? 'bg-ink' : ''} />
                    {selectedVenue.isLive ? 'LIVE pe hartă' : 'Fără date'}
                  </motion.span>
                </span>
              </div>
            </div>

            <div className="sticker bg-paper p-4 text-ink">
              <span
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-[5px] px-2 py-1 text-[12px] font-extrabold tracking-[0.06em] uppercase ring-[1.5px] ring-ink',
                  brand.chip,
                )}
              >
                <CatIcon size={14} />
                {cat.labelRo}
              </span>
              <h1 className="mt-2 font-display text-[34px] leading-[1.04] text-ink">
                {selectedVenue.name}
              </h1>
              <p className="mt-1 text-[14px] font-medium text-ink-2">{selectedVenue.tagline}</p>
            </div>

            {/* Live Verified KPI Strip */}
            <div
              id="staff-venue-kpis"
              className="grid grid-cols-2 gap-2.5 sm:grid-cols-4"
            >
              <div className="road-sign sign-ink px-3 py-2.5">
                <p className="text-[10px] font-extrabold tracking-[0.08em] text-paper/75 uppercase">
                  Queue din App
                </p>
                <p
                  data-testid="kpi-virtual-queue"
                  className="mt-1 font-mono text-[24px] leading-none font-bold text-paper"
                >
                  <FlipNumber value={selectedVenue.virtualQueue} />
                </p>
              </div>
              <div className="road-sign sign-green px-3 py-2.5">
                <p className="text-[10px] font-extrabold tracking-[0.08em] text-ink/80 uppercase">
                  Prezență Verificată
                </p>
                <p
                  data-testid="kpi-verified-attendance"
                  className="mt-1 font-mono text-[24px] leading-none font-bold text-ink"
                >
                  <FlipNumber value={selectedVenue.kpis.verifiedAttendance} />
                </p>
              </div>
              <div className="road-sign sign-blue px-3 py-2.5">
                <p className="text-[10px] font-extrabold tracking-[0.08em] text-paper/85 uppercase">
                  Recuperate Swap
                </p>
                <p
                  data-testid="kpi-swap-recovered"
                  className="mt-1 font-mono text-[24px] leading-none font-bold text-paper"
                >
                  <FlipNumber value={selectedVenue.kpis.standbySwapRecovered} />
                </p>
              </div>
              <div className="road-sign sign-stop px-3 py-2.5">
                <p className="text-[10px] font-extrabold tracking-[0.08em] text-paper/85 uppercase">
                  Duplicate Blocate
                </p>
                <p
                  data-testid="kpi-duplicate-blocked"
                  className="mt-1 font-mono text-[24px] leading-none font-bold text-paper"
                >
                  <FlipNumber value={selectedVenue.kpis.duplicateScansBlocked} />
                </p>
              </div>
            </div>
          </header>

          {notice}

          {/* 1. Mod de servire (3 real operational modes) */}
          <Panel title="Mod de servire">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {(
                [
                  {
                    id: 'mode-parallel-btn',
                    mode: 'PARALLEL_STATIONS' as const,
                    title: 'Flux continuu / stații paralele',
                    sub: 'Food, Bar, Toalete, Merch',
                    icon: <IconQueue size={17} />,
                  },
                  {
                    id: 'mode-batch-btn',
                    mode: 'BATCH_SESSION' as const,
                    title: 'Sesiuni pe tură',
                    sub: 'Roată, ture continue',
                    icon: <IconUsers size={17} />,
                  },
                  {
                    id: 'mode-slots-btn',
                    mode: 'TIME_SLOTS' as const,
                    title: 'Sloturi cu rezervare (Smart Swap)',
                    sub: 'Video Booth, VR, programări',
                    icon: <IconCalendar size={17} />,
                  },
                ] as const
              ).map((opt) => {
                const active = draft.serviceMode === opt.mode;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    id={opt.id}
                    aria-pressed={active}
                    onClick={() => applyFieldChange({ serviceMode: opt.mode })}
                    className={cn(
                      'min-h-[68px] rounded-[12px] px-3 py-2.5 text-left transition cursor-pointer',
                      active
                        ? 'bg-ultramarine text-white ring-[3px] ring-ink'
                        : 'bg-paper-dim text-ink hover:bg-white',
                    )}
                  >
                    <p className="flex items-center gap-1.5 text-[13px] leading-snug font-extrabold">
                      {opt.icon}
                      <span>{opt.title}</span>
                    </p>
                    <p className="mt-1 text-[11px] font-semibold opacity-80">{opt.sub}</p>
                  </button>
                );
              })}
            </div>

            {draft.serviceMode === 'PARALLEL_STATIONS' ? (
              <div className="space-y-3">
                <StepperRow
                  id="input-active-stations"
                  label="Stații / cabine active simultan (S)"
                  hint="1 = o singură persoană pe rând; 6 = 6 cabine WC sau case deschise în paralel"
                  value={draft.activeStations}
                  min={1}
                  max={40}
                  onChange={(activeStations) => applyFieldChange({ activeStations })}
                />

                <label
                  htmlFor="toggle-group-order-together"
                  className="flex min-h-[60px] cursor-pointer items-center justify-between gap-3 rounded-[14px] bg-paper-dim px-3.5 py-3"
                >
                  <div>
                    <p className="text-[14px] font-extrabold">Comandă comună pe grup</p>
                    <p className="mt-0.5 text-[12px] font-medium text-ink/65">
                      {draft.groupOrderTogether
                        ? 'Activ (Food/Bar/Merch): grupul comandă împreună la prima casă liberă.'
                        : 'Dezactivat (Toalete/Cabine): fiecare persoană ocupă o cabină/stație proprie.'}
                    </p>
                  </div>
                  <input
                    id="toggle-group-order-together"
                    type="checkbox"
                    checked={draft.groupOrderTogether}
                    onChange={(e) => applyFieldChange({ groupOrderTogether: e.target.checked })}
                    className="h-6 w-6 shrink-0 cursor-pointer accent-[#2DBE4E]"
                  />
                </label>
              </div>
            ) : draft.serviceMode === 'BATCH_SESSION' ? (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <StepperRow
                  id="input-batch-capacity"
                  label="Capacitate maximă pe tură (C)"
                  hint="Ex: 4 locuri (Booth) sau 12 (Roată)"
                  value={draft.batchCapacity}
                  min={1}
                  max={60}
                  onChange={(batchCapacity) => applyFieldChange({ batchCapacity })}
                />
                <StepperRow
                  id="input-available-spots"
                  label="Locuri disponibile în tura următoare"
                  hint={`Între 0 (tură plină) și ${draft.batchCapacity}`}
                  value={draft.availableSpotsNow}
                  min={0}
                  max={draft.batchCapacity}
                  onChange={(availableSpotsNow) => applyFieldChange({ availableSpotsNow })}
                />
              </div>
            ) : (
              /* TIME_SLOTS configuration + creator + live slot cards */
              <div className="space-y-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <StepperRow
                    id="input-slot-capacity"
                    label="Capacitate / slot (pers.)"
                    hint="1 grup / slot; nu despărțim grupurile"
                    value={draft.slotCapacity}
                    min={1}
                    max={60}
                    onChange={(slotCapacity) => applyFieldChange({ slotCapacity })}
                  />
                  <StepperRow
                    id="input-slot-duration"
                    label="Durată sesiune (min)"
                    hint="Cutoff check-in automat = start - 3 min"
                    value={draft.slotDurationMinutes}
                    min={5}
                    max={90}
                    onChange={(slotDurationMinutes) => applyFieldChange({ slotDurationMinutes })}
                  />
                </div>

                {/* Slot Creator */}
                <div className="rounded-[14px] bg-paper-dim p-3.5">
                  <label
                    htmlFor="staff-new-slot-time"
                    className="block text-[13px] font-extrabold"
                  >
                    Adaugă slot orar real (16:00 – 03:00)
                  </label>
                  <div className="mt-2 flex items-center gap-2">
                    <input
                      id="staff-new-slot-time"
                      type="text"
                      value={newSlotTime}
                      onChange={(e) => setNewSlotTime(e.target.value)}
                      placeholder="19:20"
                      className="h-12 min-w-0 flex-1 rounded-[12px] bg-white px-3.5 font-mono text-[16px] font-bold text-ink ring-[1.5px] ring-ink/25 focus:outline-none focus-visible:outline-[3px] focus-visible:outline-ultramarine"
                    />
                    <button
                      type="button"
                      id="staff-add-slot-btn"
                      disabled={slotBusyId !== null}
                      onClick={() => void handleAddSlot()}
                      className="road-sign sign-green inline-flex min-h-[48px] shrink-0 items-center gap-1.5 px-4 text-[14px] font-extrabold cursor-pointer active:scale-[0.98] disabled:opacity-50"
                    >
                      <Plus className="h-4 w-4" strokeWidth={3} />
                      <span>Adaugă slot</span>
                    </button>
                  </div>
                </div>

                {/* Live Slot Cards */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <p className="text-[12px] font-extrabold tracking-[0.08em] text-ink/70 uppercase">
                      Sloturi configurate ({selectedVenue.slots.length})
                    </p>
                  </div>

                  {selectedVenue.slots.length === 0 ? (
                    <p className="rounded-[12px] bg-paper-dim p-4 text-center text-[13px] font-semibold text-ink/70">
                      Niciun slot adăugat încă. Adaugă orele reale (ex. 19:20, 19:50) și
                      publică locația LIVE.
                    </p>
                  ) : (
                    <div className="space-y-3">
                      {selectedVenue.slots.map((slot) => {
                        const booking =
                          venueBookings.find((b) => b.slotId === slot.id) ?? null;
                        const isLockedInSwap = lockedSwapSet.has(slot.id);
                        const walkInSize = walkInSizeBySlot[slot.id] ?? slot.capacity;
                        const presentCount = booking
                          ? (slotCheckInCountByBooking[booking.id] ?? booking.groupSize)
                          : 1;

                        return (
                          <article
                            key={slot.id}
                            data-testid={`staff-slot-card-${slot.startHHMM}`}
                            className={cn(
                              'space-y-2.5 rounded-[14px] p-3.5 ring-[2px]',
                              booking?.status === 'CHECKED_IN'
                                ? 'bg-arrow-soft ring-ink'
                                : booking
                                  ? 'bg-white ring-ink'
                                  : 'bg-paper-dim ring-ink/25',
                            )}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-mono text-[17px] font-bold tabular-nums">
                                  {slot.startHHMM} – {slot.endHHMM}
                                </span>
                                <span className="rounded-[6px] bg-ink/8 px-2 py-0.5 font-mono text-[11px] font-semibold text-ink/75 tabular-nums">
                                  cutoff {slot.cutoffHHMM} · max {slot.capacity}p
                                </span>
                              </div>

                              <div className="flex flex-wrap items-center gap-1.5">
                                {isLockedInSwap ? (
                                  <span
                                    data-testid={`staff-slot-locked-${slot.startHHMM}`}
                                    className="inline-flex items-center gap-1 rounded-[6px] bg-signal px-2 py-0.5 font-mono text-[11px] font-bold text-ink ring-[1.5px] ring-ink uppercase"
                                  >
                                    <IconLock size={12} />
                                    Protejat în Swap
                                  </span>
                                ) : null}

                                {booking ? (
                                  <span className="rounded-[6px] bg-ink px-2 py-0.5 font-mono text-[12px] font-bold text-arrow">
                                    #{booking.passCode}
                                  </span>
                                ) : (
                                  <span className="rounded-[6px] bg-arrow px-2 py-0.5 font-mono text-[11px] font-bold text-ink uppercase">
                                    Liber
                                  </span>
                                )}
                              </div>
                            </div>

                            {booking ? (
                              <div className="space-y-2.5">
                                <div className="flex flex-wrap items-center gap-2 text-[13px] font-bold">
                                  <span className="rounded-[6px] bg-pink px-2 py-0.5 text-[11px] font-extrabold text-ink">
                                    {sourceLabelRo(booking.source)}
                                  </span>
                                  <span>{booking.groupSize} pers.</span>
                                  {booking.openToEarlier ? (
                                    <span className="rounded-[6px] bg-ultramarine px-2 py-0.5 text-[11px] font-bold text-white">
                                      Deschis mai devreme
                                    </span>
                                  ) : null}
                                  {booking.status === 'CHECKED_IN' ? (
                                    <span className="inline-flex items-center gap-1 text-arrow-deep">
                                      <IconCheck size={14} />
                                      Validat ({booking.verifiedCount}/{booking.groupSize} pers.)
                                    </span>
                                  ) : null}
                                </div>

                                {booking.status === 'ACTIVE' ? (
                                  <div className="flex flex-wrap items-center gap-2">
                                    <select
                                      aria-label={`Persoane prezente pentru #${booking.passCode}`}
                                      value={presentCount}
                                      onChange={(e) =>
                                        setSlotCheckInCountByBooking((prev) => ({
                                          ...prev,
                                          [booking.id]: Number(e.target.value),
                                        }))
                                      }
                                      className="h-11 rounded-[10px] bg-paper-dim px-2.5 font-mono text-[13px] font-bold text-ink ring-[1.5px] ring-ink/25"
                                    >
                                      {Array.from(
                                        { length: booking.groupSize },
                                        (_, i) => i + 1,
                                      ).map((n) => (
                                        <option key={n} value={n}>
                                          {n}/{booking.groupSize} pers.
                                        </option>
                                      ))}
                                    </select>

                                    <button
                                      type="button"
                                      data-testid={`staff-slot-checkin-${slot.startHHMM}`}
                                      disabled={checkInSubmitting}
                                      onClick={() =>
                                        void handleRunCheckIn(booking.passCode, presentCount)
                                      }
                                      className="road-sign sign-green inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 px-3 text-[13px] font-extrabold cursor-pointer active:scale-[0.98]"
                                    >
                                      <IconCheck size={15} />
                                      Check-in ({presentCount} pers.)
                                    </button>

                                    <button
                                      type="button"
                                      data-testid={`staff-slot-cancel-${slot.startHHMM}`}
                                      disabled={slotBusyId !== null}
                                      onClick={() => void handleCancelNoShow(booking)}
                                      className="road-sign sign-stop inline-flex min-h-[44px] items-center justify-center px-3 text-[13px] font-extrabold cursor-pointer active:scale-[0.98] disabled:opacity-50"
                                    >
                                      Anulează / No-Show
                                    </button>
                                  </div>
                                ) : null}
                              </div>
                            ) : (
                              <div className="flex flex-wrap items-center gap-2">
                                <select
                                  aria-label={`Număr persoane walk-in pentru ${slot.startHHMM}`}
                                  value={walkInSize}
                                  onChange={(e) =>
                                    setWalkInSizeBySlot((prev) => ({
                                      ...prev,
                                      [slot.id]: Number(e.target.value),
                                    }))
                                  }
                                  className="h-11 rounded-[10px] bg-white px-2.5 font-mono text-[13px] font-bold text-ink ring-[1.5px] ring-ink/25"
                                >
                                  {Array.from(
                                    { length: slot.capacity },
                                    (_, i) => i + 1,
                                  ).map((n) => (
                                    <option key={n} value={n}>
                                      {n} pers.
                                    </option>
                                  ))}
                                </select>

                                <button
                                  type="button"
                                  data-testid={`staff-slot-walkin-${slot.startHHMM}`}
                                  disabled={slotBusyId !== null}
                                  onClick={() => void handleWalkInSlot(slot.id, slot.capacity)}
                                  className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-[10px] bg-ink px-3 text-[13px] font-extrabold text-paper cursor-pointer active:scale-[0.98] disabled:opacity-50"
                                >
                                  <Plus className="h-4 w-4" strokeWidth={3} />
                                  Ocupă Walk-in ({walkInSize}p)
                                </button>

                                <button
                                  type="button"
                                  aria-label={`Șterge slotul ${slot.startHHMM}`}
                                  disabled={slotBusyId !== null}
                                  onClick={() => void handleDeleteSlot(slot.id)}
                                  className="inline-flex h-11 w-11 items-center justify-center rounded-[10px] bg-ink/10 text-ink hover:bg-stop hover:text-ink cursor-pointer disabled:opacity-50"
                                >
                                  <Trash2 className="h-4 w-4" />
                                </button>
                              </div>
                            )}
                          </article>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Live Standby & Active Swap Offers for this venue */}
                {venueStandby.length > 0 || venueOffers.length > 0 ? (
                  <div className="space-y-2.5 rounded-[14px] bg-ink p-3.5 text-paper">
                    <p className="flex items-center gap-1.5 text-[12px] font-extrabold tracking-[0.08em] text-signal uppercase">
                      <IconSwap size={15} />
                      Standby &amp; Smart Swap Live
                    </p>

                    {venueOffers.map((o) => (
                      <div
                        key={o.id}
                        data-testid="staff-pending-swap"
                        className="rounded-[10px] bg-ultramarine p-3 text-[13px] font-bold text-white"
                      >
                        <p>
                          {o.kind === 'ONE_HOP_SWAP'
                            ? `Rocadă în curs: #${o.flexOldPassCode} (${o.laterSlotStartHHMM} → ${o.openSlotStartHHMM}) + Standby (→ ${o.laterSlotStartHHMM})`
                            : `Ofertă directă Standby → ${o.openSlotStartHHMM}`}
                        </p>
                        <p className="mt-1 font-mono text-[11px] text-white/85">
                          {o.kind === 'ONE_HOP_SWAP'
                            ? `Confirmare grup flexibil: ${o.flexAccepted ? 'DA' : 'în așteptare'} · Confirmare Standby: ${o.standbyAccepted ? 'DA' : 'în așteptare'}`
                            : `Confirmare Standby: ${o.standbyAccepted ? 'DA' : 'în așteptare'}`}
                        </p>
                      </div>
                    ))}

                    {venueStandby.map((req, idx) => (
                      <div
                        key={req.id}
                        className="flex items-center justify-between gap-2 rounded-[10px] bg-white/10 px-3 py-2 text-[12px] font-bold"
                      >
                        <span className="flex items-center gap-1.5">
                          <IconBell size={13} className="text-pink" />
                          FIFO #{idx + 1} · {req.groupSize} pers. · după{' '}
                          {formatFestivalMinutes(req.availableFromMinutes)} din{' '}
                          {getZoneAnchor(req.originZone).shortLabel}
                          {req.nextStage ? ` → ${req.nextStage}` : ''}
                        </span>
                        <span className="rounded-[5px] bg-paper px-1.5 py-0.5 font-mono text-[10px] font-bold text-ink uppercase">
                          {req.status === 'OFFERED' ? 'Ofertă' : 'Standby'}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            )}
          </Panel>

          {/* Continuous / Batch panels only when NOT in TIME_SLOTS mode */}
          {draft.serviceMode !== 'TIME_SLOTS' ? (
            <>
              <Panel title="Cozi în timp real (persoane)">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <StepperRow
                    id="input-physical-queue"
                    label="Coadă fizică la locație"
                    hint="Oamenii aflați fizic la coadă acum"
                    value={draft.physicalQueue}
                    min={0}
                    max={500}
                    bigSteps
                    onChange={(physicalQueue) => applyFieldChange({ physicalQueue })}
                  />
                  <StepperRow
                    id="input-virtual-queue"
                    label="În queue virtual din aplicație"
                    hint="Crește automat cu +G când fanii pornesc ruta spre tine"
                    value={draft.virtualQueue}
                    min={0}
                    max={500}
                    bigSteps
                    onChange={(virtualQueue) => applyFieldChange({ virtualQueue })}
                  />
                </div>
              </Panel>

              <Panel title="Timpi de operare (minute)">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <StepperRow
                    id="input-service-minutes"
                    label="Timp per comandă / persoană / tură"
                    hint="Ex: 3 min burger/WC, 10 min video booth"
                    value={draft.serviceMinutes}
                    min={1}
                    max={90}
                    onChange={(serviceMinutes) => applyFieldChange({ serviceMinutes })}
                  />
                  <StepperRow
                    id="input-dwell-minutes"
                    label="Timp extra la locație (mâncat / chill)"
                    hint="Ex: 12 min la restaurant, 0 min la toaletă/takeaway"
                    value={draft.dwellMinutes}
                    min={0}
                    max={120}
                    onChange={(dwellMinutes) => applyFieldChange({ dwellMinutes })}
                  />
                </div>
              </Panel>

              <section id="staff-live-preview-box" className="road-sign sign-pink-soft space-y-3 p-4">
                <p className="flex items-center gap-2 text-[13px] font-extrabold tracking-[0.08em] text-ink uppercase">
                  <IconClock size={16} />
                  Timp estimat la locație (fără drumul pe jos)
                </p>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {[
                    { label: '1 persoană', t: preview1 },
                    { label: 'Grup de 4 persoane', t: preview4 },
                  ].map(({ label, t }) => (
                    <div key={label} className="rounded-[12px] border-2 border-ink bg-ink px-3.5 py-3 text-paper">
                      <p className="text-[12px] font-bold text-paper/75">{label}</p>
                      <p className="mt-1 font-mono text-[34px] leading-none font-bold text-pink">
                        <FlipNumber value={t.venueStayMinutes} />
                        <span className="ml-1 font-sans text-[15px] font-extrabold text-paper">min</span>
                      </p>
                      <p className="mt-1.5 font-mono text-[12px] font-semibold text-paper/80 tabular-nums">
                        Coadă {t.queueWaitMinutes}m + Comandă/Intrare {t.groupServiceMinutes}m
                        {t.dwellMinutes > 0 ? ` + Stat ${t.dwellMinutes}m` : ''}
                      </p>
                    </div>
                  ))}
                </div>
              </section>
            </>
          ) : null}

          {/* Unified Check-in Verificat & Anti-Duplicat Panel */}
          <Panel id="staff-checkin-panel" title="Check-in Verificat & Anti-Duplicat">
            <p className="text-[13px] font-medium text-ink/75">
              Validează codul unic de 4 caractere (atât pentru rute multi-stop cât și pentru
              rezervări pe slot). Re-scanarea unui cod validat este blocată automat (HTTP 409).
            </p>

            {quickPassChips.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-extrabold tracking-[0.06em] text-ink/65 uppercase">
                  Coduri aici:
                </span>
                {quickPassChips.map((chip) => (
                  <button
                    key={chip.code}
                    type="button"
                    onClick={() => {
                      setCheckInCode(chip.code);
                      setCheckInPresentCount(chip.groupSize);
                    }}
                    className={cn(
                      'inline-flex min-h-[34px] items-center gap-1.5 rounded-[8px] px-2.5 font-mono text-[12px] font-bold cursor-pointer active:scale-95',
                      chip.checkedIn
                        ? 'bg-arrow-soft text-ink ring-[1.5px] ring-ink'
                        : 'bg-ink text-paper',
                    )}
                  >
                    <IconTicket size={13} />
                    <span>#{chip.code}</span>
                    <span className="opacity-70">
                      ({chip.label}{chip.checkedIn ? ' · validat' : ''})
                    </span>
                  </button>
                ))}
              </div>
            ) : null}

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_auto_auto]">
              <input
                id="staff-checkin-code-input"
                type="text"
                maxLength={6}
                value={checkInCode}
                onChange={(e) => setCheckInCode(e.target.value.toUpperCase())}
                placeholder="Cod pass (ex. K7M4)"
                aria-label="Cod pass de 4 caractere"
                className="h-12 rounded-[12px] bg-white px-3.5 font-mono text-[16px] font-bold tracking-[0.08em] text-ink uppercase ring-[1.5px] ring-ink/25 focus:outline-none focus-visible:outline-[3px] focus-visible:outline-ultramarine"
              />

              <select
                id="staff-checkin-present-select"
                aria-label="Număr persoane prezente"
                value={checkInPresentCount}
                onChange={(e) => setCheckInPresentCount(Number(e.target.value))}
                className="h-12 rounded-[12px] bg-paper-dim px-3 font-mono text-[14px] font-bold text-ink ring-[1.5px] ring-ink/25"
              >
                {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
                  <option key={n} value={n}>
                    {n} {n === 1 ? 'persoană' : 'pers.'} prez.
                  </option>
                ))}
              </select>

              <button
                type="button"
                id="staff-checkin-submit-btn"
                disabled={checkInSubmitting}
                onClick={() => void handleRunCheckIn()}
                className="road-sign sign-green inline-flex min-h-[48px] items-center justify-center gap-1.5 px-4 text-[14px] font-extrabold cursor-pointer active:scale-[0.98] disabled:opacity-50"
              >
                <IconShield size={16} />
                <span>{checkInSubmitting ? 'Verific...' : 'Validează Check-in'}</span>
              </button>
            </div>

            {checkInFeedback ? (
              <div
                data-testid="staff-checkin-feedback"
                data-status={checkInFeedback.status}
                role={checkInFeedback.kind === 'err' ? 'alert' : 'status'}
                className={cn(
                  'flex items-start gap-2 rounded-[12px] px-3.5 py-3 text-[14px] font-bold',
                  checkInFeedback.kind === 'ok'
                    ? 'bg-arrow-soft text-ink ring-[2px] ring-ink'
                    : 'bg-stop text-ink ring-[2px] ring-ink',
                )}
              >
                {checkInFeedback.kind === 'ok' ? (
                  <IconCheck size={18} className="mt-0.5 shrink-0" />
                ) : (
                  <IconStop size={18} className="mt-0.5 shrink-0" />
                )}
                <span>{checkInFeedback.text}</span>
              </div>
            ) : null}
          </Panel>

          {/* 5. Publish / stop live */}
          <div className="flex flex-col gap-3 sm:flex-row">
            {!selectedVenue.isLive ? (
              <button
                type="button"
                id="staff-publish-live-btn"
                disabled={saving}
                onClick={() => void handlePublishLive()}
                className="road-sign sign-green inline-flex min-h-[58px] flex-1 items-center justify-center gap-2 px-5 text-[16px] font-extrabold transition-transform hover:-translate-y-0.5 active:scale-[0.985] disabled:opacity-50 cursor-pointer"
              >
                <CheckCircle2 className="h-5 w-5" strokeWidth={2.6} />
                <span>{saving ? 'Se publică...' : 'Publică datele live pe hartă'}</span>
              </button>
            ) : (
              <>
                <div className="inline-flex min-h-[54px] flex-1 items-center justify-center gap-2 rounded-[12px] border-2 border-ink bg-arrow-soft px-4 text-[14px] font-extrabold text-ink">
                  <LiveBeacon live className="bg-arrow-deep" />
                  <span>LIVE: modificările ajung instant la clienți</span>
                </div>
                <button
                  type="button"
                  id="staff-unpublish-btn"
                  disabled={saving}
                  onClick={() => void handleStopLive()}
                  className="road-sign sign-stop inline-flex min-h-[54px] items-center justify-center gap-2 px-4 text-[14px] font-extrabold active:scale-[0.98] cursor-pointer"
                >
                  <Power className="h-5 w-5" strokeWidth={2.6} />
                  <span>Oprește datele live</span>
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    );
  }

  // --- SCREEN A: Venue Picker Grid (Strict Cold Start, ZERO Demo Buttons) ---
  return (
    <div className="min-h-dvh overflow-x-clip pb-16 text-ink">
      <PaperTicker />
      <div className="mx-auto w-full max-w-5xl space-y-7 px-4 pt-6">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-3">
              <LogoSticker width={150} />
              <SseBadge connected={connected} testId="staff-sse-indicator" />
            </div>
            <BubbleText as="h1" className="mt-4 text-[38px] leading-[1.04] sm:text-[46px]">
              Panou locații & coadă live
            </BubbleText>
            <p className="mt-2 max-w-[56ch] text-[15px] leading-relaxed font-medium text-ink-2">
              Alege locația ta din festival ca să publici timpii, coada sau sloturile cu
              rezervare în timp real pe telefoanele fanilor ·{' '}
              <span className="font-mono font-bold text-ultramarine">
                <FlipNumber value={liveCount} />/{venues.length}
              </span>{' '}
              locații LIVE.
            </p>
          </div>

          <button
            type="button"
            id="staff-reset-all-btn"
            disabled={resetting}
            onClick={() => void handleResetAll()}
            className="road-sign sign-stop inline-flex min-h-[48px] items-center gap-2 px-4 text-[14px] font-extrabold active:scale-[0.97] disabled:opacity-50 cursor-pointer"
          >
            <RotateCcw className="h-4 w-4" strokeWidth={2.6} />
            <span>{resetting ? 'Se resetează...' : 'Reset toate locațiile la 0 date'}</span>
          </button>
        </header>

        {notice}

        <div className="space-y-8">
          {CATEGORY_ORDER.map((catId) => {
            const meta = CATEGORY_META[catId];
            const brand = CATEGORY_BRAND[catId];
            const Icon = CATEGORY_ICON[catId];
            const catVenues = venues.filter((v) => v.category === catId);

            return (
              <section key={catId} className="space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <h2
                    className={cn(
                      'road-sign inline-flex items-center gap-2 px-3 py-1.5 text-[14px] font-extrabold',
                      `sign-${brand.tone}`,
                    )}
                  >
                    <Icon size={18} />
                    {meta.labelRo}
                  </h2>
                  <span className="font-mono text-[13px] font-bold text-ink-2 tabular-nums">
                    {catVenues.filter((v) => v.isLive).length}/{catVenues.length} LIVE
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {catVenues.map((venue) => {
                    const totalQ = venue.physicalQueue + venue.virtualQueue;
                    const modePill =
                      venue.serviceMode === 'TIME_SLOTS'
                        ? `${venue.slots.length} sloturi · max ${venue.slotCapacity}p`
                        : venue.serviceMode === 'PARALLEL_STATIONS'
                          ? `S=${venue.activeStations} stații`
                          : `C=${venue.batchCapacity} loc/tură`;

                    return (
                      <button
                        key={venue.id}
                        type="button"
                        id={`staff-pick-${venue.id}`}
                        onClick={() => handleSelectVenue(venue)}
                        className={cn(
                          'sticker flex flex-col justify-between p-4 text-left text-ink transition-transform hover:-translate-y-0.5 active:scale-[0.985] cursor-pointer',
                          venue.isLive ? 'bg-paper' : 'bg-paper-dim',
                        )}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="text-[17px] leading-snug font-extrabold text-ink">{venue.name}</h3>
                          <span
                            className={cn(
                              'inline-flex shrink-0 items-center gap-1.5 rounded-full border border-ink/25 px-2 py-1 font-mono text-[11px] font-bold tabular-nums',
                              venue.isLive ? 'border-ink bg-arrow text-ink' : 'bg-paper text-ink-2',
                            )}
                          >
                            <LiveBeacon live={venue.isLive} className={venue.isLive ? 'bg-ink' : ''} />
                            {venue.isLive
                              ? venue.serviceMode === 'TIME_SLOTS'
                                ? `LIVE · ${venue.slots.length} slot.`
                                : `LIVE · ${totalQ} la coadă`
                              : 'Fără date'}
                          </span>
                        </div>

                        <p className="mt-1.5 text-[13px] font-medium text-ink-2">{venue.tagline}</p>

                        <div className="mt-3 flex flex-wrap items-center gap-1.5 font-mono text-[12px] font-bold text-ink-2 tabular-nums">
                          <span className="rounded-[6px] border border-ink/15 bg-paper-bg px-2 py-0.5 text-ink">
                            {modePill}
                          </span>
                          {venue.serviceMode !== 'TIME_SLOTS' ? (
                            <span className="rounded-[6px] border border-ink/15 bg-paper-bg px-2 py-0.5 text-ink">
                              {venue.serviceMinutes}m serv
                            </span>
                          ) : null}
                          {venue.virtualQueue > 0 ? (
                            <span className="rounded-[6px] border border-ink bg-ultramarine px-2 py-0.5 text-paper">
                              +{venue.virtualQueue} din app
                            </span>
                          ) : null}
                          {venue.kpis.verifiedAttendance > 0 ? (
                            <span className="rounded-[6px] bg-arrow px-2 py-0.5 text-ink">
                              {venue.kpis.verifiedAttendance} valid.
                            </span>
                          ) : null}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
}
