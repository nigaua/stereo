import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Clock,
  Music,
  RotateCcw,
  TimerOff,
  X,
  CheckCircle2,
} from 'lucide-react';
import {
  hhmmToMinutes,
  minutesToHHMM,
  type FestivalSnapshot,
} from '@/shared/types';
import {
  apiOpsExpireOffers,
  apiOpsReset,
  apiOpsSetClock,
  apiOpsUpdateShow,
} from '@/api/client';
import { cn } from '@/lib/cn';

export interface StageOpsDrawerProps {
  snapshot: FestivalSnapshot | null;
  mode?: 'drawer' | 'standalone';
  open?: boolean;
  onClose?: () => void;
}

const CLOCK_PRESETS = ['19:05', '19:14', '19:43'] as const;

export function StageOpsDrawer({
  snapshot,
  mode = 'drawer',
  open = true,
  onClose,
}: StageOpsDrawerProps) {
  const currentClockHHMM = snapshot ? minutesToHHMM(snapshot.festivalClock) : '19:05';
  const sideShow = snapshot?.shows.find((s) => s.id === 'show_side');
  const mainShow = snapshot?.shows.find((s) => s.id === 'show_main');
  const sideHHMM = sideShow ? minutesToHHMM(sideShow.timeMinutes) : '19:30';
  const mainHHMM = mainShow ? minutesToHHMM(mainShow.timeMinutes) : '20:30';
  const pendingOffersCount =
    snapshot?.swapOffers.filter((o) => o.status === 'PENDING').length ?? 0;

  const [customClock, setCustomClock] = useState(currentClockHHMM);
  const [customSideTime, setCustomSideTime] = useState(sideHHMM);
  const [customMainTime, setCustomMainTime] = useState(mainHHMM);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    tone: 'ok' | 'err';
    text: string;
  } | null>(null);

  useEffect(() => {
    setCustomClock(currentClockHHMM);
  }, [currentClockHHMM]);

  useEffect(() => {
    setCustomSideTime(sideHHMM);
  }, [sideHHMM]);

  useEffect(() => {
    setCustomMainTime(mainHHMM);
  }, [mainHHMM]);

  useEffect(() => {
    if (mode !== 'drawer' || !open || !onClose) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mode, open, onClose]);

  if (mode === 'drawer' && !open) {
    return null;
  }

  const runAction = async (key: string, fn: () => Promise<string>) => {
    setBusyAction(key);
    setFeedback(null);
    try {
      const msg = await fn();
      setFeedback({ tone: 'ok', text: msg });
    } catch (err) {
      setFeedback({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Operațiunea Stage Ops a eșuat.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleSetClock = (hhmm: string) => {
    const trimmed = hhmm.trim();
    try {
      hhmmToMinutes(trimmed);
    } catch (err) {
      setFeedback({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Format de oră invalid (folosiți HH:MM).',
      });
      return;
    }
    void runAction(`clock-${trimmed}`, async () => {
      const res = await apiOpsSetClock(trimmed);
      return `Ceasul festivalului a fost setat la ${minutesToHHMM(res.snapshot.festivalClock)}.`;
    });
  };

  const handleCustomClockSubmit = (e: FormEvent) => {
    e.preventDefault();
    handleSetClock(customClock);
  };

  const handleUpdateShow = (showId: 'show_side' | 'show_main', hhmm: string, label: string) => {
    const trimmed = hhmm.trim();
    try {
      hhmmToMinutes(trimmed);
    } catch (err) {
      setFeedback({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Format de oră invalid (folosiți HH:MM).',
      });
      return;
    }
    void runAction(`${showId}-${trimmed}`, async () => {
      await apiOpsUpdateShow(showId, trimmed);
      return `${label} actualizat la ${trimmed}. Toate rutele și ofertele au fost recalculate.`;
    });
  };

  const handleForceExpire = () => {
    void runAction('expire-offers', async () => {
      const res = await apiOpsExpireOffers();
      if (res.expiredCount > 0) {
        return `Expirare forțată aplicată (${res.expiredCount} ofertă). Rezervarea E892 rămâne activă și protejată.`;
      }
      return 'Nicio ofertă PENDING activă de expirat în acest moment.';
    });
  };

  const handleHardReset = () => {
    void runAction('hard-reset', async () => {
      const res = await apiOpsReset();
      return `Hard Reset aplicat la 19:05 (Epoch #${res.snapshot.resetEpoch}) · 8/8 locuri rezervate.`;
    });
  };

  const panelBody = (
    <div
      className={cn(
        'flex flex-col gap-5 text-night-ink',
        mode === 'drawer'
          ? 'h-full overflow-y-auto p-5 sm:p-6'
          : 'rounded-2xl border border-white/12 bg-night-surface p-5 sm:p-7 shadow-2xl',
      )}
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-4 border-b border-white/10 pb-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h2 className="text-lg font-semibold tracking-[-0.02em] text-night-ink">
              Festival Stage Ops
            </h2>
            <span className="rounded-md border border-white/12 bg-night-elevated px-2 py-0.5 font-mono text-xs font-medium text-night-secondary tabular-nums">
              Epoch #{snapshot?.resetEpoch ?? 1}
            </span>
          </div>
          <p className="mt-1 text-xs text-night-secondary">
            Control live ceas festival, program scene, expirare oferte 120s și resetare sincronizată SSE.
          </p>
        </div>

        {mode === 'drawer' && onClose ? (
          <button
            type="button"
            id="stage-ops-close-btn"
            onClick={onClose}
            aria-label="Închide Stage Ops"
            className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg border border-white/10 bg-night-elevated text-night-secondary transition hover:border-white/20 hover:text-night-ink active:scale-[0.97] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        ) : null}
      </div>

      {/* Status Feedback Banner */}
      {feedback ? (
        <div
          role="status"
          data-testid="stage-ops-feedback"
          className={cn(
            'flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs leading-relaxed',
            feedback.tone === 'ok'
              ? 'border-night-emerald/35 bg-night-emerald/12 text-emerald-200'
              : 'border-night-coral/40 bg-night-coral/12 text-red-200',
          )}
        >
          {feedback.tone === 'ok' ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-night-emerald" />
          ) : (
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-night-coral" />
          )}
          <span>{feedback.text}</span>
        </div>
      ) : null}

      {/* a) Set Festival Clock */}
      <section className="rounded-xl border border-white/10 bg-night-elevated/70 p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-night-ink">
            <Clock className="h-4 w-4 text-night-cobalt" />
            <span>Ceasul Festivalului</span>
          </div>
          <span className="rounded-md border border-night-cobalt/30 bg-night-cobalt/15 px-2.5 py-0.5 font-mono text-sm font-semibold text-blue-200 tabular-nums">
            {currentClockHHMM}
          </span>
        </div>

        <div className="mt-3 grid grid-cols-3 gap-2">
          {CLOCK_PRESETS.map((preset) => {
            const isActive = currentClockHHMM === preset;
            return (
              <button
                key={preset}
                type="button"
                id={`ops-clock-${preset.replace(':', '')}`}
                disabled={busyAction !== null}
                onClick={() => handleSetClock(preset)}
                className={cn(
                  'min-h-[44px] rounded-lg border px-3 font-mono text-sm font-semibold tabular-nums transition active:scale-[0.97] cursor-pointer disabled:opacity-50',
                  isActive
                    ? 'border-night-cobalt bg-night-cobalt text-white shadow-sm'
                    : 'border-white/12 bg-night-surface text-night-ink hover:border-white/25 hover:bg-white/[0.06]',
                )}
              >
                {preset}
              </button>
            );
          })}
        </div>

        <form onSubmit={handleCustomClockSubmit} className="mt-2.5 flex items-center gap-2">
          <input
            id="ops-clock-custom-input"
            type="text"
            inputMode="numeric"
            value={customClock}
            onChange={(e) => setCustomClock(e.target.value)}
            placeholder="HH:MM"
            aria-label="Oră personalizată festival (HH:MM)"
            className="min-h-[44px] w-28 rounded-lg border border-white/15 bg-night-bg px-3 font-mono text-sm text-night-ink tabular-nums placeholder:text-night-muted focus:border-night-cobalt focus:outline-none"
          />
          <button
            type="submit"
            id="ops-clock-submit-btn"
            disabled={busyAction !== null}
            className="min-h-[44px] flex-1 rounded-lg border border-white/15 bg-night-surface px-3.5 text-xs font-semibold text-night-ink transition hover:border-night-cobalt/50 hover:bg-night-cobalt/15 active:scale-[0.97] cursor-pointer disabled:opacity-50"
          >
            Setează ora
          </button>
        </form>
      </section>

      {/* b) Edit Live Stage Schedule */}
      <section className="rounded-xl border border-white/10 bg-night-elevated/70 p-4 space-y-4">
        <div className="flex items-center gap-2 text-sm font-semibold text-night-ink">
          <Music className="h-4 w-4 text-night-amber" />
          <span>Program Live Scene</span>
        </div>

        {/* Side Stage Live Set */}
        <div className="rounded-lg border border-white/10 bg-night-surface/90 p-3.5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-xs font-semibold text-night-ink">Side Stage Live Set</div>
              <div className="text-[11px] text-night-secondary">Final set (show_side · END)</div>
            </div>
            <span className="rounded border border-white/12 bg-night-bg px-2 py-0.5 font-mono text-xs font-semibold text-night-ink tabular-nums">
              Final: {sideHHMM}
            </span>
          </div>

          <div className="mt-2.5 grid grid-cols-1 sm:grid-cols-2 gap-2">
            <button
              type="button"
              id="ops-show-side-1930"
              disabled={busyAction !== null}
              onClick={() => handleUpdateShow('show_side', '19:30', 'Side Stage Live Set')}
              className={cn(
                'min-h-[44px] rounded-lg border px-2.5 text-xs font-semibold transition active:scale-[0.97] cursor-pointer disabled:opacity-50',
                sideHHMM === '19:30'
                  ? 'border-night-emerald/60 bg-night-emerald/15 text-emerald-200'
                  : 'border-white/12 bg-night-elevated text-night-ink hover:border-white/25',
              )}
            >
              <span className="font-mono tabular-nums">19:30</span> (Normal)
            </button>
            <button
              type="button"
              id="ops-show-side-1945"
              disabled={busyAction !== null}
              onClick={() => handleUpdateShow('show_side', '19:45', 'Side Stage Live Set')}
              className={cn(
                'min-h-[44px] rounded-lg border px-2.5 text-xs font-semibold transition active:scale-[0.97] cursor-pointer disabled:opacity-50',
                sideHHMM === '19:45'
                  ? 'border-night-amber/70 bg-night-amber/18 text-amber-200'
                  : 'border-white/12 bg-night-elevated text-night-ink hover:border-white/25',
              )}
            >
              <span className="font-mono tabular-nums">19:45</span> (+15m Întârziere)
            </button>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleUpdateShow('show_side', customSideTime, 'Side Stage Live Set');
            }}
            className="mt-2 flex items-center gap-2"
          >
            <input
              id="ops-show-side-input"
              type="text"
              inputMode="numeric"
              value={customSideTime}
              onChange={(e) => setCustomSideTime(e.target.value)}
              placeholder="19:30"
              aria-label="Oră final Side Stage Live Set"
              className="min-h-[42px] w-24 rounded-lg border border-white/15 bg-night-bg px-2.5 font-mono text-xs text-night-ink tabular-nums focus:border-night-cobalt focus:outline-none"
            />
            <button
              type="submit"
              id="ops-show-side-submit"
              disabled={busyAction !== null}
              className="min-h-[42px] flex-1 rounded-lg border border-white/12 bg-night-elevated px-3 text-xs font-medium text-night-ink transition hover:border-white/25 active:scale-[0.97] cursor-pointer disabled:opacity-50"
            >
              Setează final Side Stage
            </button>
          </form>
        </div>

        {/* Main Stage Headliner */}
        <div className="rounded-lg border border-white/10 bg-night-surface/90 p-3.5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-xs font-semibold text-night-ink">Main Stage Headliner</div>
              <div className="text-[11px] text-night-secondary">Start concert (show_main · START)</div>
            </div>
            <span className="rounded border border-white/12 bg-night-bg px-2 py-0.5 font-mono text-xs font-semibold text-night-ink tabular-nums">
              Start: {mainHHMM}
            </span>
          </div>

          <div className="mt-2.5 grid grid-cols-1 sm:grid-cols-2 gap-2">
            <button
              type="button"
              id="ops-show-main-2030"
              disabled={busyAction !== null}
              onClick={() => handleUpdateShow('show_main', '20:30', 'Main Stage Headliner')}
              className={cn(
                'min-h-[44px] rounded-lg border px-2.5 text-xs font-semibold transition active:scale-[0.97] cursor-pointer disabled:opacity-50',
                mainHHMM === '20:30'
                  ? 'border-night-emerald/60 bg-night-emerald/15 text-emerald-200'
                  : 'border-white/12 bg-night-elevated text-night-ink hover:border-white/25',
              )}
            >
              <span className="font-mono tabular-nums">20:30</span> (Normal)
            </button>
            <button
              type="button"
              id="ops-show-main-2015"
              disabled={busyAction !== null}
              onClick={() => handleUpdateShow('show_main', '20:15', 'Main Stage Headliner')}
              className={cn(
                'min-h-[44px] rounded-lg border px-2.5 text-xs font-semibold transition active:scale-[0.97] cursor-pointer disabled:opacity-50',
                mainHHMM === '20:15'
                  ? 'border-night-amber/70 bg-night-amber/18 text-amber-200'
                  : 'border-white/12 bg-night-elevated text-night-ink hover:border-white/25',
              )}
            >
              <span className="font-mono tabular-nums">20:15</span> (-15m Devansat)
            </button>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleUpdateShow('show_main', customMainTime, 'Main Stage Headliner');
            }}
            className="mt-2 flex items-center gap-2"
          >
            <input
              id="ops-show-main-input"
              type="text"
              inputMode="numeric"
              value={customMainTime}
              onChange={(e) => setCustomMainTime(e.target.value)}
              placeholder="20:30"
              aria-label="Oră start Main Stage Headliner"
              className="min-h-[42px] w-24 rounded-lg border border-white/15 bg-night-bg px-2.5 font-mono text-xs text-night-ink tabular-nums focus:border-night-cobalt focus:outline-none"
            />
            <button
              type="submit"
              id="ops-show-main-submit"
              disabled={busyAction !== null}
              className="min-h-[42px] flex-1 rounded-lg border border-white/12 bg-night-elevated px-3 text-xs font-medium text-night-ink transition hover:border-white/25 active:scale-[0.97] cursor-pointer disabled:opacity-50"
            >
              Setează start Main Stage
            </button>
          </form>
        </div>
      </section>

      {/* c) 1-Click Offer Expiry */}
      <section className="rounded-xl border border-night-amber/30 bg-night-amber/[0.07] p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-amber-200">
            <TimerOff className="h-4 w-4 text-night-amber" />
            <span>Timeout Ofertă Dual-Consent</span>
          </div>
          <span className="rounded border border-night-amber/30 bg-night-bg/80 px-2 py-0.5 font-mono text-xs text-amber-200 tabular-nums">
            {pendingOffersCount} {pendingOffersCount === 1 ? 'ofertă activă' : 'oferte active'}
          </span>
        </div>
        <p className="mt-1.5 text-xs text-night-secondary">
          Demonstrează instant expirarea ferestrei de 120s și protecția rezervării E892 fără așteptare pe scenă.
        </p>
        <button
          type="button"
          id="ops-force-expire-btn"
          disabled={busyAction !== null}
          onClick={handleForceExpire}
          className="mt-3 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg border border-night-amber/50 bg-night-amber/20 px-4 text-xs font-semibold text-amber-100 transition hover:bg-night-amber/30 active:scale-[0.98] cursor-pointer disabled:opacity-50"
        >
          <TimerOff className="h-4 w-4" />
          <span>Forțează expirarea ofertei (120s)</span>
        </button>
      </section>

      {/* d) 1-Click Hard Reset */}
      <section className="rounded-xl border border-night-coral/35 bg-night-coral/[0.08] p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="text-sm font-semibold text-red-200">Resetare Scenariu Demo</div>
          <span className="font-mono text-xs text-red-300/90 tabular-nums">
            Seed 19:05 · 8/8
          </span>
        </div>
        <p className="mt-1 text-xs text-night-secondary">
          Incrementează <code className="text-night-ink">resetEpoch</code> și resetează toate telefoanele și tableta la starea inițială 19:05.
        </p>
        <button
          type="button"
          id="ops-hard-reset-btn"
          disabled={busyAction !== null}
          onClick={handleHardReset}
          className="mt-3 inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-lg bg-night-coral px-4 text-sm font-semibold text-white shadow-md transition hover:bg-red-500 active:scale-[0.98] cursor-pointer disabled:opacity-50"
        >
          <RotateCcw className="h-4 w-4" />
          <span>1-Click Hard Reset (19:05)</span>
        </button>
      </section>
    </div>
  );

  if (mode === 'standalone') {
    return panelBody;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/65 backdrop-blur-xs"
      onClick={onClose}
      data-testid="stage-ops-drawer-backdrop"
    >
      <aside
        aria-label="Festival Stage Ops"
        onClick={(e) => e.stopPropagation()}
        className="h-full w-full max-w-md border-l border-white/12 bg-night-surface shadow-2xl"
      >
        {panelBody}
      </aside>
    </div>
  );
}
