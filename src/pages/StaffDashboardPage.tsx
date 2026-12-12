import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Minus,
  Plus,
  Power,
  Radio,
  RotateCcw,
  Users,
} from 'lucide-react';
import {
  CATEGORY_META,
  CATEGORY_ORDER,
  type LiveVenue,
  type VenuePatchPayload,
  type VenueServiceMode,
} from '@/data/mockVenues';
import {
  patchLiveVenue,
  resetAllLiveVenues,
  useLiveVenues,
} from '@/hooks/useLiveVenues';
import { computeVenueTiming } from '@/utils/routeCalculator';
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

function StepperRow({
  id,
  label,
  hint,
  value,
  min,
  max,
  bigSteps = false,
  onChange,
}: StepperRowProps) {
  const clamp = (n: number) => Math.max(min, Math.min(max, Math.round(n)));

  return (
    <div className="rounded-2xl border border-white/10 bg-[#0A0E18] p-3.5">
      <div className="flex items-start justify-between gap-2">
        <div>
          <label htmlFor={id} className="text-xs font-semibold text-white">
            {label}
          </label>
          {hint ? (
            <p className="mt-0.5 text-[11px] text-night-secondary">{hint}</p>
          ) : null}
        </div>
        <span className="font-mono text-sm font-bold text-sky-300 tabular-nums">
          {value}
        </span>
      </div>

      <div className="mt-3 flex items-center gap-1.5">
        {bigSteps ? (
          <button
            type="button"
            id={`${id}-minus-5`}
            disabled={value <= min}
            onClick={() => onChange(clamp(value - 5))}
            className="inline-flex h-11 min-w-[44px] items-center justify-center rounded-xl border border-white/12 bg-[#141B2D] font-mono text-xs font-bold text-white hover:border-white/25 active:scale-95 disabled:opacity-35 cursor-pointer"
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
          className="inline-flex h-11 min-w-[46px] items-center justify-center rounded-xl border border-white/15 bg-[#161F34] text-white hover:border-white/30 active:scale-95 disabled:opacity-35 cursor-pointer"
        >
          <Minus className="h-4 w-4" strokeWidth={2.5} />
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
          className="h-11 flex-1 min-w-0 rounded-xl border border-white/14 bg-[#101522] px-3 text-center font-mono text-base font-bold text-white tabular-nums focus:border-night-cobalt focus:outline-none"
        />

        <button
          type="button"
          id={`${id}-plus`}
          aria-label={`Crește ${label}`}
          disabled={value >= max}
          onClick={() => onChange(clamp(value + 1))}
          className="inline-flex h-11 min-w-[46px] items-center justify-center rounded-xl border border-white/15 bg-[#161F34] text-white hover:border-white/30 active:scale-95 disabled:opacity-35 cursor-pointer"
        >
          <Plus className="h-4 w-4" strokeWidth={2.5} />
        </button>

        {bigSteps ? (
          <button
            type="button"
            id={`${id}-plus-5`}
            disabled={value >= max}
            onClick={() => onChange(clamp(value + 5))}
            className="inline-flex h-11 min-w-[44px] items-center justify-center rounded-xl border border-white/12 bg-[#141B2D] font-mono text-xs font-bold text-white hover:border-white/25 active:scale-95 disabled:opacity-35 cursor-pointer"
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

export function StaffDashboardPage() {
  const { venues, connected } = useLiveVenues();
  const [selectedVenueId, setSelectedVenueId] = useState<string | null>(null);
  const [draft, setDraft] = useState<DraftFields | null>(null);
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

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
  }, [
    selectedVenue?.id,
    selectedVenue?.updatedAtMs,
    selectedVenue?.virtualQueue,
    selectedVenue?.isLive,
  ]);

  const liveCount = useMemo(
    () => venues.filter((v) => v.isLive).length,
    [venues],
  );

  const handleSelectVenue = (venue: LiveVenue) => {
    setSelectedVenueId(venue.id);
    setDraft(toDraft(venue));
    setStatusNotice(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const applyFieldChange = (patch: Partial<DraftFields>) => {
    if (!selectedVenue || !draft) return;
    const next: DraftFields = {
      ...draft,
      ...patch,
    };
    if (next.availableSpotsNow > next.batchCapacity) {
      next.availableSpotsNow = next.batchCapacity;
    }
    setDraft(next);

    // If venue is ALREADY LIVE, push every single change immediately in real time via SSE!
    if (selectedVenue.isLive) {
      const payload: VenuePatchPayload = { ...patch };
      if (
        patch.batchCapacity !== undefined &&
        next.availableSpotsNow !== draft.availableSpotsNow
      ) {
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
      await patchLiveVenue(selectedVenue.id, {
        ...draft,
        isLive: true,
      });
      setStatusNotice(
        `${selectedVenue.name} este acum LIVE pe hartă! Fiecare modificare se sincronizează automat.`,
      );
    } catch (err) {
      setStatusNotice(
        err instanceof Error ? err.message : 'Nu am putut publica datele live.',
      );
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
      setStatusNotice(
        err instanceof Error ? err.message : 'Nu am putut opri datele live.',
      );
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
      setStatusNotice(
        err instanceof Error ? err.message : 'Resetarea a eșuat.',
      );
    } finally {
      setResetting(false);
    }
  };

  // --- SCREEN B: Selected Venue Live Control Panel ---
  if (selectedVenue && draft) {
    const cat = CATEGORY_META[selectedVenue.category];
    const preview1 = computeVenueTiming(draft, 1);
    const preview4 = computeVenueTiming(draft, 4);

    return (
      <div className="min-h-dvh bg-night-bg text-night-ink pb-14">
        <div className="mx-auto w-full max-w-2xl px-4 pt-4 space-y-4">
          {/* Header */}
          <header className="rounded-2xl border border-white/12 bg-[#101522] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                id="staff-back-picker-btn"
                onClick={() => {
                  setSelectedVenueId(null);
                  setStatusNotice(null);
                }}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-white/12 bg-white/[0.05] px-3 text-xs font-semibold text-white hover:bg-white/[0.1] cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Schimbă locația</span>
              </button>

              <div className="flex items-center gap-2">
                <span
                  className={cn(
                    'inline-flex items-center gap-1 rounded-full border px-2.5 py-1 font-mono text-[11px] font-semibold',
                    connected
                      ? 'border-emerald-400/35 bg-emerald-500/12 text-emerald-300'
                      : 'border-amber-400/35 bg-amber-500/12 text-amber-200',
                  )}
                >
                  <Radio className="h-3 w-3" />
                  <span>{connected ? 'SSE LIVE' : 'SYNC...'}</span>
                </span>

                <span
                  id="staff-venue-status-badge"
                  className={cn(
                    'inline-flex items-center rounded-full border px-3 py-1 font-mono text-[11px] font-bold',
                    selectedVenue.isLive
                      ? 'border-emerald-400/50 bg-emerald-500/20 text-emerald-200'
                      : 'border-white/15 bg-white/[0.06] text-night-secondary',
                  )}
                >
                  {selectedVenue.isLive ? '🟢 LIVE PE HARTĂ' : '⚪ Fără date'}
                </span>
              </div>
            </div>

            <div>
              <span
                className={cn(
                  'inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-medium',
                  cat.badgeClass,
                )}
              >
                {cat.pillLabel}
              </span>
              <h1 className="mt-2 text-2xl font-bold tracking-[-0.025em] text-white">
                {selectedVenue.name}
              </h1>
              <p className="text-xs text-night-secondary">
                {selectedVenue.tagline}
              </p>
            </div>
          </header>

          {statusNotice ? (
            <div
              id="staff-status-notice"
              className="rounded-xl border border-sky-400/35 bg-sky-500/12 px-3.5 py-2.5 text-xs font-medium text-sky-100"
            >
              {statusNotice}
            </div>
          ) : null}

          {/* 1. Mod de servire (2 Tabs) */}
          <section className="rounded-2xl border border-white/10 bg-[#101522] p-4 space-y-3">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-night-secondary">
              Mod de servire
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                id="mode-parallel-btn"
                onClick={() =>
                  applyFieldChange({ serviceMode: 'PARALLEL_STATIONS' })
                }
                className={cn(
                  'min-h-[52px] rounded-xl border px-3.5 py-2.5 text-left transition cursor-pointer',
                  draft.serviceMode === 'PARALLEL_STATIONS'
                    ? 'border-night-cobalt bg-night-cobalt/18 text-white'
                    : 'border-white/10 bg-[#0A0E18] text-night-secondary hover:text-white',
                )}
              >
                <p className="text-xs font-semibold">
                  👤 Pe rând / Stații sau Cabine paralele
                </p>
                <p className="mt-0.5 text-[11px] opacity-80">
                  Food, Bar, Toalete, Merch
                </p>
              </button>

              <button
                type="button"
                id="mode-batch-btn"
                onClick={() =>
                  applyFieldChange({ serviceMode: 'BATCH_SESSION' })
                }
                className={cn(
                  'min-h-[52px] rounded-xl border px-3.5 py-2.5 text-left transition cursor-pointer',
                  draft.serviceMode === 'BATCH_SESSION'
                    ? 'border-night-cobalt bg-night-cobalt/18 text-white'
                    : 'border-white/10 bg-[#0A0E18] text-night-secondary hover:text-white',
                )}
              >
                <p className="text-xs font-semibold">
                  👥 Sesiune pe tură (Locuri fixe)
                </p>
                <p className="mt-0.5 text-[11px] opacity-80">
                  Video Booth, Roata Panoramică, VR
                </p>
              </button>
            </div>

            {draft.serviceMode === 'PARALLEL_STATIONS' ? (
              <div className="space-y-3">
                <StepperRow
                  id="input-active-stations"
                  label="Stații / Cabine active simultan (S)"
                  hint="1 = o singură persoană pe rând; 6 = 6 cabine WC sau case deschise în paralel"
                  value={draft.activeStations}
                  min={1}
                  max={40}
                  onChange={(activeStations) =>
                    applyFieldChange({ activeStations })
                  }
                />

                <label
                  htmlFor="toggle-group-order-together"
                  className="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#0A0E18] px-3.5 py-3 cursor-pointer"
                >
                  <div>
                    <p className="text-xs font-semibold text-white">
                      Comandă comună pe grup
                    </p>
                    <p className="mt-0.5 text-[11px] text-night-secondary">
                      {draft.groupOrderTogether
                        ? 'Activ (Food/Bar/Merch): grupul comandă împreună la prima casă liberă.'
                        : 'Dezactivat (Toalete/Cabine): fiecare persoană ocupă o cabină/stație proprie.'}
                    </p>
                  </div>
                  <input
                    id="toggle-group-order-together"
                    type="checkbox"
                    checked={draft.groupOrderTogether}
                    onChange={(e) =>
                      applyFieldChange({ groupOrderTogether: e.target.checked })
                    }
                    className="h-5 w-5 shrink-0 accent-[#3B82F6] cursor-pointer"
                  />
                </label>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <StepperRow
                  id="input-batch-capacity"
                  label="Capacitate maximă pe tură (C)"
                  hint="Ex: 4 locuri (Booth) sau 12 (Roată)"
                  value={draft.batchCapacity}
                  min={1}
                  max={60}
                  onChange={(batchCapacity) =>
                    applyFieldChange({ batchCapacity })
                  }
                />
                <StepperRow
                  id="input-available-spots"
                  label="Locuri disponibile în tura următoare"
                  hint={`Între 0 (tură plină) și ${draft.batchCapacity}`}
                  value={draft.availableSpotsNow}
                  min={0}
                  max={draft.batchCapacity}
                  onChange={(availableSpotsNow) =>
                    applyFieldChange({ availableSpotsNow })
                  }
                />
              </div>
            )}
          </section>

          {/* 2. Cozi în timp real */}
          <section className="rounded-2xl border border-white/10 bg-[#101522] p-4 space-y-3">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-night-secondary">
              Cozi în timp real (persoane)
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <StepperRow
                id="input-physical-queue"
                label="Coadă fizică la locație (pers.)"
                hint="Oamenii aflați fizic la coadă acum"
                value={draft.physicalQueue}
                min={0}
                max={500}
                bigSteps
                onChange={(physicalQueue) =>
                  applyFieldChange({ physicalQueue })
                }
              />
              <StepperRow
                id="input-virtual-queue"
                label="În Queue virtual din aplicație (pers.)"
                hint="Crește automat cu +G când fanii pornesc ruta spre tine"
                value={draft.virtualQueue}
                min={0}
                max={500}
                bigSteps
                onChange={(virtualQueue) => applyFieldChange({ virtualQueue })}
              />
            </div>
          </section>

          {/* 3. Timpi de operare */}
          <section className="rounded-2xl border border-white/10 bg-[#101522] p-4 space-y-3">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-night-secondary">
              Timpi de operare (minute)
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <StepperRow
                id="input-service-minutes"
                label="Timp per comandă / persoană / tură (min)"
                hint="Ex: 3 min burger/WC, 10 min video booth"
                value={draft.serviceMinutes}
                min={1}
                max={90}
                onChange={(serviceMinutes) =>
                  applyFieldChange({ serviceMinutes })
                }
              />
              <StepperRow
                id="input-dwell-minutes"
                label="Timp extra la locație — mâncat / chill (min)"
                hint="Ex: 12 min la restaurant, 0 min la toaletă/takeaway"
                value={draft.dwellMinutes}
                min={0}
                max={120}
                onChange={(dwellMinutes) => applyFieldChange({ dwellMinutes })}
              />
            </div>
          </section>

          {/* 4. Live Preview Box (1 pers vs 4 pers) */}
          <section
            id="staff-live-preview-box"
            className="rounded-2xl border border-sky-400/30 bg-[#0D1A2B] p-4 space-y-2.5"
          >
            <div className="flex items-center gap-1.5 text-xs font-semibold text-sky-300">
              <Users className="h-4 w-4" />
              <span>Previzualizare timp estimat (fără drumul pe jos)</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 font-mono text-xs tabular-nums">
              <div className="rounded-xl border border-white/10 bg-[#080E1A] px-3 py-2.5">
                <p className="text-night-secondary">1 persoană:</p>
                <p className="mt-1 font-semibold text-white">
                  ⏳ Coadă {preview1.queueWaitMinutes}m + ⚡ Comandă/Intrare{' '}
                  {preview1.groupServiceMinutes}m
                  {preview1.dwellMinutes > 0
                    ? ` + 🍽️ Stat ${preview1.dwellMinutes}m`
                    : ''}{' '}
                  ={' '}
                  <span className="text-emerald-300">
                    {preview1.venueStayMinutes} min
                  </span>
                </p>
              </div>
              <div className="rounded-xl border border-white/10 bg-[#080E1A] px-3 py-2.5">
                <p className="text-night-secondary">Grup de 4 persoane:</p>
                <p className="mt-1 font-semibold text-white">
                  ⏳ Coadă {preview4.queueWaitMinutes}m + ⚡ Comandă/Intrare{' '}
                  {preview4.groupServiceMinutes}m
                  {preview4.dwellMinutes > 0
                    ? ` + 🍽️ Stat ${preview4.dwellMinutes}m`
                    : ''}{' '}
                  ={' '}
                  <span className="text-emerald-300">
                    {preview4.venueStayMinutes} min
                  </span>
                </p>
              </div>
            </div>
          </section>

          {/* 5. Primary Publish / Stop Live Action Bar */}
          <div className="flex flex-col sm:flex-row gap-2.5">
            {!selectedVenue.isLive ? (
              <button
                type="button"
                id="staff-publish-live-btn"
                disabled={saving}
                onClick={() => void handlePublishLive()}
                className="inline-flex min-h-[52px] flex-1 items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-5 text-sm font-bold text-white shadow-[0_0_28px_-6px_rgba(16,185,129,0.75)] hover:bg-emerald-500 active:scale-[0.985] disabled:opacity-50 cursor-pointer"
              >
                <CheckCircle2 className="h-5 w-5" />
                <span>
                  {saving
                    ? 'Se publică...'
                    : 'Publică Datele Live pe Hartă'}
                </span>
              </button>
            ) : (
              <>
                <div className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-2xl border border-emerald-400/40 bg-emerald-500/15 px-4 text-xs font-semibold text-emerald-200">
                  <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                  <span>LIVE — Modificările se transmit instant clienților</span>
                </div>
                <button
                  type="button"
                  id="staff-unpublish-btn"
                  disabled={saving}
                  onClick={() => void handleStopLive()}
                  className="inline-flex min-h-[48px] items-center justify-center gap-1.5 rounded-2xl border border-red-400/35 bg-red-500/14 px-4 text-xs font-semibold text-red-200 hover:bg-red-500/22 active:scale-[0.98] cursor-pointer"
                >
                  <Power className="h-4 w-4" />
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
    <div className="min-h-dvh bg-night-bg text-night-ink pb-14">
      <div className="mx-auto w-full max-w-5xl px-4 pt-5 space-y-6">
        <header className="rounded-2xl border border-white/12 bg-[#101522] p-4 sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center rounded-full border border-white/14 bg-[#171E2E] px-3 py-0.5 font-mono text-[11px] font-semibold tracking-wider text-emerald-300 uppercase">
                  NIBIRU • VENUE MANAGER
                </span>
                <span
                  data-testid="staff-sse-indicator"
                  className={cn(
                    'inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-semibold',
                    connected
                      ? 'border-emerald-400/35 bg-emerald-500/12 text-emerald-300'
                      : 'border-amber-400/35 bg-amber-500/12 text-amber-200',
                  )}
                >
                  <Radio className="h-3 w-3" />
                  <span>{connected ? 'SSE LIVE' : 'SYNC...'}</span>
                </span>
              </div>

              <h1 className="mt-2.5 text-2xl font-bold tracking-[-0.025em] text-white">
                Panou Locații &amp; Coadă Live
              </h1>
              <p className="mt-1 text-xs sm:text-sm text-night-secondary">
                Selectează locația ta din festival pentru a publica timpii și
                coada în timp real pe telefoanele clienților ({liveCount}/
                {venues.length} locații LIVE).
              </p>
            </div>

            <button
              type="button"
              id="staff-reset-all-btn"
              disabled={resetting}
              onClick={() => void handleResetAll()}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-red-400/30 bg-red-500/12 px-3.5 text-xs font-semibold text-red-200 hover:bg-red-500/20 active:scale-[0.97] disabled:opacity-50 cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>
                {resetting
                  ? 'Se resetează...'
                  : 'Reset toate locațiile la 0 date'}
              </span>
            </button>
          </div>
        </header>

        {statusNotice ? (
          <div className="rounded-xl border border-sky-400/35 bg-sky-500/12 px-4 py-2.5 text-xs font-medium text-sky-100">
            {statusNotice}
          </div>
        ) : null}

        {/* Grouped Venue Picker Grid */}
        <div className="space-y-6">
          {CATEGORY_ORDER.map((catId) => {
            const meta = CATEGORY_META[catId];
            const catVenues = venues.filter((v) => v.category === catId);

            return (
              <section key={catId} className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-white">
                    {meta.emoji} {meta.labelRo}
                  </h2>
                  <span className="font-mono text-[11px] text-night-muted tabular-nums">
                    {catVenues.filter((v) => v.isLive).length}/
                    {catVenues.length} LIVE
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {catVenues.map((venue) => {
                    const totalQ = venue.physicalQueue + venue.virtualQueue;
                    return (
                      <button
                        key={venue.id}
                        type="button"
                        id={`staff-pick-${venue.id}`}
                        onClick={() => handleSelectVenue(venue)}
                        className={cn(
                          'flex flex-col justify-between rounded-2xl border p-4 text-left transition active:scale-[0.985] cursor-pointer',
                          venue.isLive
                            ? 'border-emerald-400/40 bg-[#0E1E22] hover:border-emerald-300/70'
                            : 'border-white/10 bg-[#101522] hover:border-white/25 hover:bg-[#141B2D]',
                        )}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="text-[15px] font-semibold text-white leading-snug">
                            {venue.name}
                          </h3>
                          <span
                            className={cn(
                              'shrink-0 rounded-full border px-2 py-0.5 font-mono text-[10px] font-bold tabular-nums',
                              venue.isLive
                                ? 'border-emerald-400/45 bg-emerald-500/20 text-emerald-200'
                                : 'border-white/12 bg-white/[0.05] text-night-muted',
                            )}
                          >
                            {venue.isLive
                              ? `🟢 LIVE (${totalQ} la coadă)`
                              : '⚪ Fără date (Offline)'}
                          </span>
                        </div>

                        <p className="mt-1.5 text-xs text-night-secondary">
                          {venue.tagline}
                        </p>

                        <div className="mt-3 flex flex-wrap items-center gap-1.5 font-mono text-[10px] text-night-secondary tabular-nums">
                          <span className="rounded-md bg-white/[0.05] px-2 py-0.5">
                            {venue.serviceMode === 'PARALLEL_STATIONS'
                              ? `S=${venue.activeStations} stații`
                              : `C=${venue.batchCapacity} loc/tură`}
                          </span>
                          <span className="rounded-md bg-white/[0.05] px-2 py-0.5">
                            {venue.serviceMinutes}m serv
                          </span>
                          {venue.virtualQueue > 0 ? (
                            <span className="rounded-md border border-sky-400/30 bg-sky-500/15 px-2 py-0.5 text-sky-200">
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
