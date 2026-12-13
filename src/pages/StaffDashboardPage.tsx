import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { CheckCircle2, Minus, Plus, Power, RotateCcw } from 'lucide-react';
import {
  CATEGORY_META,
  CATEGORY_ORDER,
  type LiveVenue,
  type VenuePatchPayload,
  type VenueServiceMode,
} from '@/data/mockVenues';
import { patchLiveVenue, resetAllLiveVenues, useLiveVenues } from '@/hooks/useLiveVenues';
import { computeVenueTiming } from '@/utils/routeCalculator';
import { BubbleText, FlipNumber, LogoSticker } from '@/components/brand/Brand';
import { PaperBurst, PaperTicker } from '@/components/brand/PaperEffects';
import {
  CATEGORY_ICON,
  IconClock,
  IconQueue,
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

export function StaffDashboardPage() {
  const motionKit = useBrandMotion();
  const { venues, connected } = useLiveVenues();
  const [selectedVenueId, setSelectedVenueId] = useState<string | null>(null);
  const [draft, setDraft] = useState<DraftFields | null>(null);
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [publishBurst, setPublishBurst] = useState(0);

  const selectedVenue = useMemo(
    () => venues.find((v) => v.id === selectedVenueId) ?? null,
    [venues, selectedVenueId],
  );

  // Keep draft synchronized with live SSE updates (e.g., when a client joins virtualQueue on /app!)
  useEffect(() => {
    if (!selectedVenue) {
      setDraft(null);
      return;
    }
    setDraft(toDraft(selectedVenue));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedVenue?.id, selectedVenue?.updatedAtMs, selectedVenue?.virtualQueue, selectedVenue?.isLive]);

  const liveCount = useMemo(() => venues.filter((v) => v.isLive).length, [venues]);

  const handleSelectVenue = (venue: LiveVenue) => {
    setSelectedVenueId(venue.id);
    setDraft(toDraft(venue));
    setStatusNotice(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const applyFieldChange = (patch: Partial<DraftFields>) => {
    if (!selectedVenue || !draft) return;
    const next: DraftFields = { ...draft, ...patch };
    if (next.availableSpotsNow > next.batchCapacity) {
      next.availableSpotsNow = next.batchCapacity;
    }
    setDraft(next);

    // If venue is ALREADY LIVE, push every single change immediately in real time via SSE!
    if (selectedVenue.isLive) {
      const payload: VenuePatchPayload = { ...patch };
      if (patch.batchCapacity !== undefined && next.availableSpotsNow !== draft.availableSpotsNow) {
        payload.availableSpotsNow = next.availableSpotsNow;
      }
      void patchLiveVenue(selectedVenue.id, payload)
        .then(() => {
          setStatusNotice('Actualizat instant pe toate telefoanele (SSE).');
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
              <h1 className="mt-2 font-display text-[34px] leading-[1.04] text-ink">{selectedVenue.name}</h1>
              <p className="mt-1 text-[14px] font-medium text-ink-2">{selectedVenue.tagline}</p>
            </div>
          </header>

          {notice}

          {/* 1. Mod de servire */}
          <Panel title="Mod de servire">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {(
                [
                  {
                    id: 'mode-parallel-btn',
                    mode: 'PARALLEL_STATIONS' as const,
                    title: 'Pe rând / stații sau cabine paralele',
                    sub: 'Food, Bar, Toalete, Merch',
                    icon: <IconQueue size={18} />,
                  },
                  {
                    id: 'mode-batch-btn',
                    mode: 'BATCH_SESSION' as const,
                    title: 'Sesiune pe tură (locuri fixe)',
                    sub: 'Video Booth, Roata Panoramică, VR',
                    icon: <IconUsers size={18} />,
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
                      'min-h-[60px] rounded-[12px] px-3.5 py-3 text-left transition cursor-pointer',
                      active ? 'bg-ultramarine text-white ring-[3px] ring-ink' : 'bg-paper-dim text-ink hover:bg-white',
                    )}
                  >
                    <p className="flex items-center gap-2 text-[14px] font-extrabold">
                      {opt.icon}
                      {opt.title}
                    </p>
                    <p className="mt-0.5 text-[12px] font-semibold opacity-80">{opt.sub}</p>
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
            ) : (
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
            )}
          </Panel>

          {/* 2. Cozi în timp real */}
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

          {/* 3. Timpi de operare */}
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

          {/* 4. Live preview (1 pers vs 4 pers) */}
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

  // --- SCREEN A: Venue Picker Grid ---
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
              Alege locația ta din festival ca să publici timpii și coada în timp real pe
              telefoanele fanilor ·{' '}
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
                  <h2 className={cn('road-sign inline-flex items-center gap-2 px-3 py-1.5 text-[14px] font-extrabold', `sign-${brand.tone}`)}>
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
                            {venue.isLive ? `LIVE · ${totalQ} la coadă` : 'Fără date'}
                          </span>
                        </div>

                        <p className="mt-1.5 text-[13px] font-medium text-ink-2">{venue.tagline}</p>

                        <div className="mt-3 flex flex-wrap items-center gap-1.5 font-mono text-[12px] font-bold text-ink-2 tabular-nums">
                          <span className="rounded-[6px] border border-ink/15 bg-paper-bg px-2 py-0.5 text-ink">
                            {venue.serviceMode === 'PARALLEL_STATIONS'
                              ? `S=${venue.activeStations} stații`
                              : `C=${venue.batchCapacity} loc/tură`}
                          </span>
                          <span className="rounded-[6px] border border-ink/15 bg-paper-bg px-2 py-0.5 text-ink">
                            {venue.serviceMinutes}m serv
                          </span>
                          {venue.virtualQueue > 0 ? (
                            <span className="rounded-[6px] border border-ink bg-ultramarine px-2 py-0.5 text-paper">
                              +{venue.virtualQueue} din app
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
