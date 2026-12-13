import { useMemo, useState } from 'react';
import { Minus, Plus, Power, RotateCcw } from 'lucide-react';
import type { FestivalStage } from '@/data/mockLineup';
import {
  CATEGORY_META,
  CATEGORY_ORDER,
  parseFestivalHHMMToMinutes,
} from '@/data/mockVenues';
import { getRemainingSessionSeats } from '@/core/solver/feasibility';
import { sendFestivalCommand, useFestivalStore } from '@/hooks/useFestivalStore';
import { computeVenueTiming } from '@/utils/routeCalculator';
import { BubbleText, FlipNumber, LogoSticker } from '@/components/brand/Brand';
import { PaperBurst, PaperTicker } from '@/components/brand/PaperEffects';
import {
  CATEGORY_ICON,
  IconCalendar,
  IconCheck,
  IconClock,
  IconQueue,
  IconShield,
  IconSwap,
  IconTicket,
  IconUTurn,
  LiveBeacon,
} from '@/components/brand/RoadIcons';
import { CATEGORY_BRAND } from '@/design/brand';
import { cn } from '@/lib/cn';

function DemoNote({ text }: { text: string }) {
  return (
    <p className="mt-2 rounded-[8px] border border-dashed border-ink/30 bg-paper-bg px-2.5 py-1.5 text-[11.5px] leading-snug font-semibold text-ink-2">
      <strong className="font-extrabold text-ink">Pentru demo:</strong> {text}
    </p>
  );
}

function Panel({
  title,
  children,
  id,
}: {
  title: string;
  children: React.ReactNode;
  id?: string;
}) {
  return (
    <section id={id} className="sticker space-y-3 bg-paper p-4 text-ink">
      <h2 className="text-[12px] font-extrabold tracking-[0.09em] text-ink-2 uppercase">
        {title}
      </h2>
      {children}
    </section>
  );
}

interface StepperRowProps {
  id: string;
  label: string;
  hint?: string;
  value: number;
  min: number;
  max: number;
  onChange: (next: number) => void;
}

function StepperRow({
  id,
  label,
  hint,
  value,
  min,
  max,
  onChange,
}: StepperRowProps) {
  const clamp = (n: number) => Math.max(min, Math.min(max, Math.round(n)));
  return (
    <div className="rounded-[12px] bg-paper-dim p-3 text-ink">
      <div className="flex items-start justify-between gap-2">
        <div>
          <label htmlFor={id} className="text-[13px] font-extrabold">
            {label}
          </label>
          {hint ? (
            <p className="mt-0.5 text-[11px] font-medium text-ink-2">{hint}</p>
          ) : null}
        </div>
        <span className="font-mono text-[20px] leading-none font-bold">
          <FlipNumber value={value} />
        </span>
      </div>
      <div className="mt-2.5 flex items-center gap-1.5">
        <button
          type="button"
          disabled={value <= min}
          onClick={() => onChange(clamp(value - 1))}
          className="inline-flex h-11 min-w-[44px] items-center justify-center rounded-[10px] bg-ink text-paper hover:bg-asphalt-raised active:scale-95 disabled:opacity-35 cursor-pointer"
        >
          <Minus className="h-4 w-4" strokeWidth={3} />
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
            if (Number.isFinite(parsed)) onChange(clamp(parsed));
          }}
          className="h-11 min-w-[54px] flex-1 rounded-[10px] border-2 border-ink bg-white px-2 text-center font-mono text-[16px] font-bold text-ink tabular-nums"
        />
        <button
          type="button"
          disabled={value >= max}
          onClick={() => onChange(clamp(value + 1))}
          className="inline-flex h-11 min-w-[44px] items-center justify-center rounded-[10px] bg-ink text-paper hover:bg-asphalt-raised active:scale-95 disabled:opacity-35 cursor-pointer"
        >
          <Plus className="h-4 w-4" strokeWidth={3} />
        </button>
      </div>
    </div>
  );
}

export function StaffDashboardPage() {
  const { snapshot, connected, liveClock } = useFestivalStore();

  const [selectedVenueId, setSelectedVenueId] = useState<string | null>(
    'music-video-booth-west',
  );
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [opsFeedback, setOpsFeedback] = useState<{
    kind: 'ok' | 'err';
    text: string;
  } | null>(null);
  const [publishBurst, setPublishBurst] = useState(0);

  // Manual clock input
  const [manualClockInput, setManualClockInput] = useState('19:05');

  // Custom stage delay state
  const [delayStage, setDelayStage] = useState<FestivalStage>('Side Stage');
  const [delayMinutesInput, setDelayMinutesInput] = useState(15);

  // Walk-in size per session
  const [walkInSizeBySession, setWalkInSizeBySession] = useState<
    Record<string, number>
  >({});

  // Check-in verifier state
  const [checkInCode, setCheckInCode] = useState('');
  const [checkInArrivedCount, setCheckInArrivedCount] = useState(4);
  const [checkInFeedback, setCheckInFeedback] = useState<{
    kind: 'ok' | 'err';
    status: number;
    text: string;
  } | null>(null);

  const venues = snapshot.venues;
  const selectedVenue = useMemo(
    () => venues.find((v) => v.id === selectedVenueId) ?? null,
    [venues, selectedVenueId],
  );

  const liveCount = useMemo(
    () => venues.filter((v) => v.isLive).length,
    [venues],
  );

  const venueSessions = useMemo(() => {
    if (!selectedVenue) return [];
    return Object.values(snapshot.sessions)
      .filter((s) => s.venueId === selectedVenue.id)
      .sort((a, b) => a.startMin - b.startMin);
  }, [snapshot.sessions, selectedVenue]);

  const upcomingOrRecentVenueSessions = useMemo(() => {
    if (venueSessions.length === 0) return [];
    const filtered = venueSessions.filter(
      (s) =>
        s.endMin >= snapshot.effectiveClockMin - 20 &&
        s.startMin <= snapshot.effectiveClockMin + 135,
    );
    return filtered.length > 0 ? filtered : venueSessions.slice(0, 10);
  }, [venueSessions, snapshot.effectiveClockMin]);

  const venueBookings = useMemo(() => {
    if (!selectedVenue) return [];
    return Object.values(snapshot.bookings)
      .filter((b) => b.venueId === selectedVenue.id)
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
  }, [snapshot.bookings, selectedVenue]);

  const activeVenueStandby = useMemo(() => {
    if (!selectedVenue?.equivalenceGroup) return [];
    return Object.values(snapshot.standbyRequests)
      .filter(
        (r) =>
          r.equivalenceGroup === selectedVenue.equivalenceGroup &&
          (r.status === 'WAITING' || r.status === 'OFFER_PENDING'),
      )
      .sort((a, b) => a.createdAtMs - b.createdAtMs);
  }, [snapshot.standbyRequests, selectedVenue]);

  const pendingEscrows = useMemo(
    () =>
      Object.values(snapshot.swapEscrows)
        .filter((e) => e.status === 'PENDING')
        .sort((a, b) => b.createdAtMs - a.createdAtMs),
    [snapshot.swapEscrows],
  );

  const recentCheckIns = useMemo(
    () =>
      Object.values(snapshot.checkIns)
        .sort((a, b) => b.checkedInAtMs - a.checkedInAtMs)
        .slice(0, 8),
    [snapshot.checkIns],
  );

  const runOpsCommand = async (
    key: string,
    fn: () => Promise<{ messageRo?: string }>,
  ) => {
    if (busyAction) return;
    setBusyAction(key);
    setOpsFeedback(null);
    try {
      const res = await fn();
      if (res.messageRo) {
        setOpsFeedback({ kind: 'ok', text: res.messageRo });
      }
    } catch (err) {
      setOpsFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Comanda a eșuat.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleSetManualHHMM = () => {
    const mins = parseFestivalHHMMToMinutes(manualClockInput);
    if (mins === null) {
      setOpsFeedback({
        kind: 'err',
        text: 'Introdu o oră validă între 16:00 și 03:00 (ex: 19:05 sau 00:30).',
      });
      return;
    }
    void runOpsCommand('clock:manual', async () => {
      const res = await sendFestivalCommand({
        type: 'SET_CLOCK',
        mode: 'FESTIVAL_ANCHOR',
        setFestivalMinutes: mins,
      });
      return { messageRo: res.ok ? res.messageRo : '' };
    });
  };

  const handleVerifyCheckIn = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = checkInCode.trim();
    if (!code || busyAction) return;
    setBusyAction('checkin');
    setCheckInFeedback(null);
    try {
      const res = await sendFestivalCommand({
        type: 'VERIFY_CHECK_IN',
        passCode: code,
        verifiedArrivedCount: checkInArrivedCount,
      });
      if (res.ok) {
        setCheckInFeedback({
          kind: 'ok',
          status: 200,
          text: res.messageRo,
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Cod respins.';
      const isDup = msg.toLowerCase().includes('duplicat');
      setCheckInFeedback({
        kind: 'err',
        status: isDup ? 409 : 400,
        text: msg,
      });
    } finally {
      setBusyAction(null);
    }
  };

  const kpi = snapshot.kpiSummary;
  const geminiReady = Boolean(snapshot.opsConfig.geminiConfigured);

  return (
    <div className="min-h-dvh overflow-x-clip pb-16 text-ink">
      <PaperTicker />

      <main className="mx-auto w-full max-w-5xl space-y-5 px-4 pt-4">
        {/* Top Brand & Sync Header */}
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <LogoSticker width={128} />
            <div>
              <BubbleText as="h1" className="text-[28px] leading-none sm:text-[34px]">
                Consolă Operațională &amp; Solver
              </BubbleText>
              <p className="mt-1 font-mono text-[12px] font-bold text-ink-2">
                {liveCount}/{venues.length} LOCAȚII LIVE · CEAS {liveClock.hhmmss}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span
              className={cn(
                'stamp text-[11px]',
                geminiReady
                  ? 'stamp-green'
                  : 'border-ink bg-paper-dim text-ink',
              )}
            >
              {geminiReady
                ? 'GEMINI 3.8 FLASH ACTIV'
                : 'AI: MOD LOCAL DETERMINIST'}
            </span>
            <span
              data-testid="staff-sse-badge"
              className={cn(
                'stamp text-[12px]',
                connected ? 'stamp-green' : 'border-ink bg-pink-soft text-ink',
              )}
            >
              <LiveBeacon
                live={connected}
                className={connected ? 'bg-ink' : 'bg-pink-deep'}
              />
              <span>{connected ? 'LIVE SYNC' : 'SYNC...'}</span>
            </span>
          </div>
        </header>

        {!geminiReady ? (
          <div
            data-testid="staff-gemini-demo-setup-note"
            className="rounded-[12px] border-2 border-dashed border-ink/40 bg-paper px-4 py-2.5 text-[12.5px] leading-snug font-semibold text-ink-2"
          >
            <strong className="font-extrabold text-ink">
              Pentru demo (cheie Gemini API):
            </strong>{' '}
            adaugă <code className="font-mono font-bold text-ink">GEMINI_API_KEY=cheia_ta</code> în fișierul{' '}
            <code className="font-mono font-bold text-ink">.env.local</code> din rădăcina proiectului (fișierul este deja inclus în{' '}
            <code className="font-mono font-bold text-ink">.gitignore</code> și nu se urcă pe GitHub). Serverul detectează cheia automat fără restart și comută din modul local determinist pe{' '}
            <strong className="text-ink">Gemini 3.8 Flash</strong>.
          </div>
        ) : null}

        {opsFeedback ? (
          <div
            role={opsFeedback.kind === 'err' ? 'alert' : 'status'}
            className={cn(
              'rounded-[12px] border-2 border-ink px-4 py-2.5 text-[13px] font-extrabold',
              opsFeedback.kind === 'ok'
                ? 'bg-arrow-soft text-ink'
                : 'bg-pink-soft text-ink',
            )}
          >
            {opsFeedback.text}
          </div>
        ) : null}

        {/* 1. Sponsor Attribution & Redistribution KPI Strip */}
        <section
          aria-label="Indicatori Live Redistribuire și Prezență"
          className="grid grid-cols-2 gap-2.5 sm:grid-cols-5"
        >
          <div className="road-sign sign-paper p-3">
            <p className="text-[11px] font-extrabold text-ink-2 uppercase">
              Locuri Rezervate
            </p>
            <p
              data-testid="kpi-booked-seats"
              className="mt-1 font-mono text-[26px] leading-none font-bold"
            >
              <FlipNumber value={kpi.totalBookedSeats} />
            </p>
            <p className="mt-1 text-[10.5px] font-semibold text-ink-3">
              Total în rezervări active
            </p>
          </div>

          <div className="road-sign sign-blue p-3">
            <p className="text-[11px] font-extrabold uppercase opacity-90">
              Prezență Verificată
            </p>
            <p
              data-testid="kpi-verified-arrived"
              className="mt-1 font-mono text-[26px] leading-none font-bold"
            >
              <FlipNumber value={kpi.verifiedArrivedHeadcount} />
            </p>
            <p className="mt-1 text-[10.5px] font-semibold opacity-80">
              Sosiri reale (cod scanat)
            </p>
          </div>

          <div className="road-sign sign-paper p-3">
            <p className="text-[11px] font-extrabold text-ink-2 uppercase">
              Walk-In Direct
            </p>
            <p
              data-testid="kpi-walkin-seats"
              className="mt-1 font-mono text-[26px] leading-none font-bold"
            >
              <FlipNumber value={kpi.walkInDirectSeats} />
            </p>
            <p className="mt-1 text-[10.5px] font-semibold text-ink-3">
              Prioritate la intrare (0 swap)
            </p>
          </div>

          <div className="road-sign sign-green p-3">
            <p className="text-[11px] font-extrabold uppercase">
              Recuperate Swap
            </p>
            <p
              data-testid="kpi-swap-recovered"
              className="mt-1 font-mono text-[26px] leading-none font-bold"
            >
              <FlipNumber value={kpi.recoveredByDynamicSwapSeats} />
            </p>
            <p className="mt-1 text-[10.5px] font-semibold text-ink/80">
              Strict prin rocadă dinamică
            </p>
          </div>

          <div className="road-sign sign-pink-soft col-span-2 p-3 sm:col-span-1">
            <p className="text-[11px] font-extrabold uppercase">
              Scanări Dublate Blocate
            </p>
            <p
              data-testid="kpi-duplicates-blocked"
              className="mt-1 font-mono text-[26px] leading-none font-bold"
            >
              <FlipNumber value={kpi.duplicateScansBlocked} />
            </p>
            <p className="mt-1 text-[10.5px] font-semibold text-ink-2">
              Protecție anti-duplicat
            </p>
          </div>
        </section>

        {/* 2. Global Ops & Manual Demo Controls (with explicit helper notes underneath each!) */}
        <div className="grid gap-4 md:grid-cols-2">
          {/* Clock & Seed Modes */}
          <Panel title="Ceasul Festivalului &amp; Stare Inițială" id="ops-clock-panel">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] bg-paper-dim p-3">
              <div>
                <p className="text-[11px] font-extrabold text-ink-2 uppercase">
                  Ora activă în festival
                </p>
                <p
                  data-testid="staff-clock-readout"
                  className="font-mono text-[26px] leading-none font-bold tabular-nums"
                >
                  {liveClock.hhmmss}
                </p>
              </div>
              <span className="rounded-[8px] border-[1.5px] border-ink bg-paper px-2.5 py-1 font-mono text-[11px] font-bold">
                {snapshot.clock.mode === 'WALL_CLOCK'
                  ? 'ORA REALĂ BUCUREȘTI'
                  : 'ANCORĂ DEMO LIVE'}
              </span>
            </div>

            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() =>
                  void runOpsCommand('clk:-15', async () => {
                    const r = await sendFestivalCommand({
                      type: 'SET_CLOCK',
                      deltaMinutes: -15,
                    });
                    return { messageRo: r.ok ? r.messageRo : '' };
                  })
                }
                className="road-sign sign-paper min-h-[40px] px-2.5 font-mono text-[12px] font-bold cursor-pointer"
              >
                -15m
              </button>
              <button
                type="button"
                onClick={() =>
                  void runOpsCommand('clk:+5', async () => {
                    const r = await sendFestivalCommand({
                      type: 'SET_CLOCK',
                      deltaMinutes: 5,
                    });
                    return { messageRo: r.ok ? r.messageRo : '' };
                  })
                }
                className="road-sign sign-paper min-h-[40px] px-2.5 font-mono text-[12px] font-bold cursor-pointer"
              >
                +5m
              </button>
              <button
                type="button"
                onClick={() =>
                  void runOpsCommand('clk:+15', async () => {
                    const r = await sendFestivalCommand({
                      type: 'SET_CLOCK',
                      deltaMinutes: 15,
                    });
                    return { messageRo: r.ok ? r.messageRo : '' };
                  })
                }
                className="road-sign sign-paper min-h-[40px] px-2.5 font-mono text-[12px] font-bold cursor-pointer"
              >
                +15m
              </button>
              <button
                type="button"
                onClick={() =>
                  void runOpsCommand('clk:1905', async () => {
                    const r = await sendFestivalCommand({
                      type: 'SET_CLOCK',
                      mode: 'FESTIVAL_ANCHOR',
                      setFestivalMinutes: 1145,
                    });
                    return { messageRo: r.ok ? r.messageRo : '' };
                  })
                }
                className="road-sign sign-blue min-h-[40px] px-3 font-mono text-[12px] font-bold cursor-pointer"
              >
                19:05 (Prime-Time)
              </button>
              <button
                type="button"
                onClick={() =>
                  void runOpsCommand('clk:wall', async () => {
                    const r = await sendFestivalCommand({
                      type: 'SET_CLOCK',
                      mode: 'WALL_CLOCK',
                    });
                    return { messageRo: r.ok ? r.messageRo : '' };
                  })
                }
                className="road-sign sign-paper min-h-[40px] px-3 text-[12px] font-extrabold cursor-pointer"
              >
                Ora Reală București
              </button>
            </div>

            <div className="flex items-center gap-2">
              <input
                type="text"
                value={manualClockInput}
                onChange={(e) => setManualClockInput(e.target.value)}
                placeholder="19:05"
                aria-label="Setează manual ora festivalului HH:MM"
                className="h-11 w-28 rounded-[10px] border-2 border-ink bg-white px-3 font-mono text-[16px] font-bold text-ink"
              />
              <button
                type="button"
                onClick={handleSetManualHHMM}
                className="road-sign sign-paper inline-flex h-11 items-center gap-1.5 px-3 text-[13px] font-extrabold cursor-pointer"
              >
                <IconClock size={15} />
                Setează ora HH:MM
              </button>
            </div>
            <DemoNote text="În afara orelor de seară, ceasul pornește automat la 19:05 și avansează secundă cu secundă. Îl poți muta manual aici pentru a testa fereastra de check-in (T−3 min) în orice moment al zilei." />

            {/* Ambient Auto-Response Toggle */}
            <div className="pt-2">
              <div className="flex items-center justify-between gap-3 rounded-[12px] bg-paper-dim p-3">
                <div>
                  <p className="text-[13px] font-extrabold">
                    Răspuns automat grupuri ambientale
                  </p>
                  <p className="text-[11.5px] font-medium text-ink-2">
                    Grupurile nepreluate pe telefon răspund în ~4.5s
                  </p>
                </div>
                <button
                  type="button"
                  data-testid="toggle-ambient-auto-btn"
                  onClick={() =>
                    void runOpsCommand('ambient:toggle', async () => {
                      const r = await sendFestivalCommand({
                        type: 'SET_AMBIENT_AUTO_RESPONSE',
                        enabled: !snapshot.opsConfig.ambientAutoResponse,
                      });
                      return { messageRo: r.ok ? r.messageRo : '' };
                    })
                  }
                  className={cn(
                    'road-sign min-h-[42px] px-3.5 font-mono text-[12px] font-extrabold cursor-pointer',
                    snapshot.opsConfig.ambientAutoResponse
                      ? 'sign-green'
                      : 'sign-paper',
                  )}
                >
                  {snapshot.opsConfig.ambientAutoResponse ? 'PORNIT' : 'OPRIT'}
                </button>
              </div>
              <DemoNote text="Lasă-l PORNIT dacă demonstrezi singur (grupul deja rezervat din festival acceptă automat mutarea mai devreme după ~4.5s). Oprește-l dacă vrei să aprobi manual ambele grupuri pe două telefoane/tab-uri." />
            </div>

            {/* Reset Live vs Cold Start */}
            <div className="pt-2">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  data-testid="reseed-live-btn"
                  onClick={() =>
                    void runOpsCommand('reset:live', async () => {
                      const r = await sendFestivalCommand({
                        type: 'RESET_LIVE_FESTIVAL',
                      });
                      return { messageRo: r.ok ? r.messageRo : '' };
                    })
                  }
                  className="road-sign sign-green inline-flex min-h-[44px] items-center justify-center gap-1.5 px-3 text-[13px] font-extrabold cursor-pointer"
                >
                  <RotateCcw className="h-4 w-4" />
                  Re-Seed Live (19:05)
                </button>
                <button
                  type="button"
                  data-testid="cold-start-reset-btn"
                  onClick={() =>
                    void runOpsCommand('reset:cold', async () => {
                      const r = await sendFestivalCommand({
                        type: 'RESET_COLD_START',
                      });
                      return { messageRo: r.ok ? r.messageRo : '' };
                    })
                  }
                  className="road-sign sign-paper inline-flex min-h-[44px] items-center justify-center gap-1.5 px-3 text-[13px] font-extrabold cursor-pointer"
                >
                  <Power className="h-4 w-4" />
                  Cold Start (0 live)
                </button>
              </div>
              <DemoNote text="„Re-Seed Live (19:05)” readuce instant toate cele 14 locații și rezervările inițiale pentru o demonstrație nouă. De asemenea, adaugă `GEMINI_API_KEY=...` în `.env.local` înainte de pitch pentru modul Gemini 3.8 Flash." />
            </div>
          </Panel>

          {/* Stage Delays, Concert Shifts & Unified Check-In Verifier */}
          <div className="space-y-4">
            <Panel
              title="Întârzieri Scene &amp; Mutări Concerte (Break Tests)"
              id="ops-stage-delays-panel"
            >
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  data-testid="preset-side-delay-15"
                  onClick={() =>
                    void runOpsCommand('ov:side15', async () => {
                      const r = await sendFestivalCommand({
                        type: 'SET_STAGE_OVERRIDE',
                        kind: 'STAGE_DELAY',
                        stage: 'Side Stage',
                        delayMinutes: 15,
                      });
                      return { messageRo: r.ok ? r.messageRo : '' };
                    })
                  }
                  className="road-sign sign-pink-soft min-h-[42px] px-3 text-[12px] font-extrabold cursor-pointer"
                >
                  Side Stage +15 min întârziere
                </button>

                <button
                  type="button"
                  data-testid="preset-travis-earlier"
                  onClick={() =>
                    void runOpsCommand('ov:travis2015', async () => {
                      const r = await sendFestivalCommand({
                        type: 'SET_STAGE_OVERRIDE',
                        kind: 'SET_TIME',
                        setId: 'travis-wave',
                        startMinutes: 1215, // 20:15 instead of 20:30
                        noteRo: 'TRAVIS WAVE mutat la 20:15',
                      });
                      return { messageRo: r.ok ? r.messageRo : '' };
                    })
                  }
                  className="road-sign sign-pink-soft min-h-[42px] px-3 text-[12px] font-extrabold cursor-pointer"
                >
                  Mută TRAVIS WAVE la 20:15
                </button>

                {Object.keys(snapshot.stageOverrides).length > 0 ? (
                  <button
                    type="button"
                    data-testid="clear-stage-overrides-btn"
                    onClick={() =>
                      void runOpsCommand('ov:clear', async () => {
                        const r = await sendFestivalCommand({
                          type: 'SET_STAGE_OVERRIDE',
                          kind: 'CLEAR_ALL',
                        });
                        return { messageRo: r.ok ? r.messageRo : '' };
                      })
                    }
                    className="road-sign sign-paper min-h-[42px] px-3 text-[12px] font-extrabold cursor-pointer"
                  >
                    Șterge întârzierile
                  </button>
                ) : null}
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <select
                  value={delayStage}
                  onChange={(e) => setDelayStage(e.target.value as FestivalStage)}
                  className="h-11 rounded-[10px] border-2 border-ink bg-white px-2.5 text-[14px] font-bold"
                >
                  <option value="Side Stage">Side Stage</option>
                  <option value="Main Stage">Main Stage</option>
                  <option value="Pulse Stage">Pulse Stage</option>
                </select>
                <input
                  type="number"
                  value={delayMinutesInput}
                  min={-45}
                  max={90}
                  onChange={(e) =>
                    setDelayMinutesInput(Number(e.target.value) || 0)
                  }
                  className="h-11 w-20 rounded-[10px] border-2 border-ink bg-white px-2 text-center font-mono text-[16px] font-bold"
                />
                <button
                  type="button"
                  onClick={() =>
                    void runOpsCommand('ov:custom', async () => {
                      const r = await sendFestivalCommand({
                        type: 'SET_STAGE_OVERRIDE',
                        kind: 'STAGE_DELAY',
                        stage: delayStage,
                        delayMinutes: delayMinutesInput,
                      });
                      return { messageRo: r.ok ? r.messageRo : '' };
                    })
                  }
                  className="road-sign sign-blue h-11 px-3 text-[12px] font-extrabold cursor-pointer"
                >
                  Aplică decalaj (min)
                </button>
              </div>

              {Object.values(snapshot.stageOverrides).length > 0 ? (
                <ul className="space-y-1 rounded-[10px] bg-pink-soft p-2.5 text-[12px] font-bold">
                  {Object.values(snapshot.stageOverrides).map((ov) => (
                    <li key={ov.key}>• Activ: {ov.noteRo ?? ov.key}</li>
                  ))}
                </ul>
              ) : null}

              <DemoNote text="Folosește aceste butoane pentru break-tests: dacă muți TRAVIS WAVE mai devreme la 20:15 sau întârzii Side Stage cu +15 min în timpul unei oferte, oferta nesigură este retrasă automat, iar rezervările existente rămân intacte." />
            </Panel>

            {/* Unified Check-In Pass Code Verifier */}
            <Panel
              title="Verificare Cod Bilet &amp; Prezență Reală (Check-In)"
              id="ops-checkin-panel"
            >
              <form onSubmit={(e) => void handleVerifyCheckIn(e)} className="space-y-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    data-testid="staff-checkin-code-input"
                    value={checkInCode}
                    onChange={(e) => setCheckInCode(e.target.value)}
                    placeholder="Ex: SR-MVBE-XXXX sau ultimele 4 caractere"
                    className="h-11 min-w-[180px] flex-1 rounded-[10px] border-2 border-ink bg-white px-3 font-mono text-[16px] font-bold uppercase"
                  />
                  <div className="flex items-center gap-1 rounded-[10px] border-2 border-ink bg-paper-dim px-2 py-1">
                    <span className="text-[11px] font-extrabold text-ink-2">
                      Sosiți:
                    </span>
                    {[1, 2, 3, 4, 5, 6].map((n) => (
                      <button
                        key={n}
                        type="button"
                        data-testid={`checkin-count-btn-${n}`}
                        onClick={() => setCheckInArrivedCount(n)}
                        className={cn(
                          'h-8 w-8 rounded-[7px] font-mono text-[13px] font-bold cursor-pointer',
                          checkInArrivedCount === n
                            ? 'bg-ink text-arrow'
                            : 'bg-paper text-ink',
                        )}
                      >
                        {n}
                      </button>
                    ))}
                  </div>
                </div>

                <button
                  type="submit"
                  data-testid="staff-verify-checkin-btn"
                  disabled={!checkInCode.trim() || busyAction !== null}
                  className="road-sign sign-green inline-flex min-h-[46px] w-full items-center justify-center gap-2 px-4 text-[14px] font-extrabold cursor-pointer disabled:opacity-45"
                >
                  <IconShield size={17} />
                  <span>
                    Validează intrarea ({checkInArrivedCount} pers. prezente fizic)
                  </span>
                </button>
              </form>

              {checkInFeedback ? (
                <div
                  data-testid="staff-checkin-feedback"
                  className={cn(
                    'rounded-[10px] border-2 border-ink px-3 py-2 text-[13px] font-bold',
                    checkInFeedback.kind === 'ok'
                      ? 'bg-arrow-soft text-ink'
                      : 'bg-pink-soft text-ink',
                  )}
                >
                  [{checkInFeedback.status}] {checkInFeedback.text}
                </div>
              ) : null}

              {recentCheckIns.length > 0 ? (
                <div className="space-y-1 pt-1">
                  <p className="text-[11px] font-extrabold text-ink-2 uppercase">
                    Ultimele intrări verificate:
                  </p>
                  {recentCheckIns.map((ci) => (
                    <div
                      key={ci.id}
                      className="flex items-center justify-between rounded-[8px] bg-paper-dim px-2.5 py-1.5 font-mono text-[11.5px] font-bold"
                    >
                      <span>
                        {ci.passCode} · {ci.venueName}
                      </span>
                      <span>
                        {ci.verifiedArrivedCount} prezenți / {ci.bookedPartySize}{' '}
                        rezervați
                      </span>
                    </div>
                  ))}
                </div>
              ) : null}

              <DemoNote text="Introdu sau apasă pe oricare cod de rezervare de mai jos și alege câți oameni au ajuns fizic (ex: 3 prezenți din 4 rezervați). Sistemul raportează separat prezența reală față de locurile rezervate și respinge scanările repetate (409)." />
            </Panel>
          </div>
        </div>

        {/* 3. Active Multi-Party Swap Escrows (if any pending) */}
        {pendingEscrows.length > 0 ? (
          <Panel
            title={`Rocade / Propuneri Active în Escrow (${pendingEscrows.length})`}
            id="ops-escrows-panel"
          >
            <div className="space-y-3">
              {pendingEscrows.map((esc) => (
                <div
                  key={esc.id}
                  className="rounded-[12px] border-2 border-ink bg-arrow-soft p-3.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-[12px] font-extrabold uppercase">
                      {esc.kind === 'AUGMENTING_SWAP'
                        ? `Rocadă ${esc.relocatingHopCount}-Hop · ${esc.recoveredSeats} locuri recuperate`
                        : `Alocare Directă Standby · ${esc.recoveredSeats} locuri`}
                    </span>
                    <span className="font-mono text-[11px] font-bold text-ink-2">
                      Rezervările originale rămân CONFIRMED până la acordul tuturor
                    </span>
                  </div>

                  <div className="mt-2.5 space-y-2">
                    {esc.hops.map((hop) => (
                      <div
                        key={`${esc.id}:${hop.crewId}`}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] bg-paper p-2.5 text-[12.5px] font-bold"
                      >
                        <div>
                          <span className="font-extrabold">{hop.crewName}</span> (
                          {hop.partySize}p):{' '}
                          {hop.fromSessionLabel
                            ? `${hop.fromSessionLabel} → `
                            : 'Standby → '}
                          <span className="text-ultramarine">
                            {hop.toVenueName} {hop.toSessionStartHHMM}–
                            {hop.toSessionEndHHMM}
                          </span>{' '}
                          <span className="font-mono text-[11px] text-ink-3">
                            (ΔU +{hop.utilityDeltaScore})
                          </span>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <span
                            className={cn(
                              'rounded-[6px] px-2 py-0.5 font-mono text-[11px] font-bold',
                              hop.consent === 'ACCEPTED'
                                ? 'bg-arrow text-ink'
                                : 'bg-paper-dim text-ink',
                            )}
                          >
                            {hop.consent}
                          </span>
                          {hop.consent === 'PENDING' ? (
                            <>
                              <button
                                type="button"
                                onClick={() =>
                                  void runOpsCommand(
                                    `esc-acc:${esc.id}:${hop.crewId}`,
                                    async () => {
                                      const r = await sendFestivalCommand({
                                        type: 'RESPOND_ESCROW',
                                        escrowId: esc.id,
                                        crewId: hop.crewId,
                                        decision: 'ACCEPT',
                                      });
                                      return { messageRo: r.ok ? r.messageRo : '' };
                                    },
                                  )
                                }
                                className="rounded-[6px] border border-ink bg-arrow px-2 py-1 text-[11px] font-extrabold cursor-pointer"
                              >
                                Aprobă
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  void runOpsCommand(
                                    `esc-dec:${esc.id}:${hop.crewId}`,
                                    async () => {
                                      const r = await sendFestivalCommand({
                                        type: 'RESPOND_ESCROW',
                                        escrowId: esc.id,
                                        crewId: hop.crewId,
                                        decision: 'DECLINE',
                                      });
                                      return { messageRo: r.ok ? r.messageRo : '' };
                                    },
                                  )
                                }
                                className="rounded-[6px] border border-ink bg-paper px-2 py-1 text-[11px] font-extrabold cursor-pointer"
                              >
                                Refuză
                              </button>
                            </>
                          ) : null}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
            <DemoNote text="În festivalul real, fiecare grup apasă „Acceptă” sau „Refuză” de pe propriul telefon. Butoanele „Aprobă / Refuză” de aici îți permit să simulezi manual răspunsul oricărui grup direct din consola /staff în timpul demonstrației." />
          </Panel>
        ) : null}

        {/* 4. Venue Selector + Live Venue Management */}
        <div className="grid gap-4 lg:grid-cols-12">
          {/* Left column: 14-venue picker */}
          <div className="space-y-3 lg:col-span-5">
            <Panel title="Alege Locația (14 locații festival)" id="ops-venue-list">
              <div className="space-y-3">
                {CATEGORY_ORDER.map((catId) => {
                  const catVenues = venues.filter((v) => v.category === catId);
                  const CatIcon = CATEGORY_ICON[catId];
                  const brand = CATEGORY_BRAND[catId];
                  return (
                    <div key={catId} className="space-y-1.5">
                      <p className="inline-flex items-center gap-1.5 text-[11px] font-extrabold tracking-[0.06em] text-ink-2 uppercase">
                        <CatIcon size={13} />
                        {CATEGORY_META[catId].labelRo}
                      </p>
                      <div className="grid gap-1.5">
                        {catVenues.map((v) => {
                          const active = v.id === selectedVenueId;
                          return (
                            <button
                              key={v.id}
                              type="button"
                              data-testid={`staff-pick-venue-${v.id}`}
                              onClick={() => setSelectedVenueId(v.id)}
                              className={cn(
                                'flex min-h-[46px] items-center justify-between gap-2 rounded-[11px] border-2 px-3 py-2 text-left transition-transform active:scale-[0.99] cursor-pointer',
                                active
                                  ? 'border-ink bg-ultramarine text-paper'
                                  : 'border-ink/25 bg-paper-dim text-ink hover:border-ink',
                              )}
                            >
                              <div className="min-w-0">
                                <p className="truncate text-[13.5px] font-extrabold">
                                  {v.name}
                                </p>
                                <p
                                  className={cn(
                                    'font-mono text-[11px] font-semibold',
                                    active ? 'text-paper/85' : 'text-ink-2',
                                  )}
                                >
                                  {v.equivalenceGroup
                                    ? `Sesiuni pe oră · max ${v.batchCapacity}p`
                                    : `Coadă: ${v.physicalQueue + v.virtualQueue}p · ${v.activeStations} stații`}
                                </p>
                              </div>
                              <span
                                className={cn(
                                  'shrink-0 rounded-full px-2 py-0.5 font-mono text-[10px] font-bold',
                                  v.isLive
                                    ? `bg-arrow text-ink`
                                    : active
                                      ? 'bg-paper/20 text-paper'
                                      : `bg-paper text-ink ${brand.chip}`,
                                )}
                              >
                                {v.isLive ? 'LIVE' : 'OFF'}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </Panel>
          </div>

          {/* Right column: Selected Venue Operations */}
          <div className="space-y-4 lg:col-span-7">
            {selectedVenue ? (
              <Panel
                title={`Operare Locație · ${selectedVenue.name}`}
                id="ops-selected-venue-panel"
              >
                <div className="relative flex flex-wrap items-center justify-between gap-2 border-b border-ink/15 pb-3">
                  <PaperBurst trigger={publishBurst} />
                  <div>
                    <h3 className="text-[20px] leading-tight font-extrabold">
                      {selectedVenue.name}
                    </h3>
                    <p className="text-[12.5px] font-semibold text-ink-2">
                      {selectedVenue.tagline}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      void runOpsCommand(`live:${selectedVenue.id}`, async () => {
                        const nextLive = !selectedVenue.isLive;
                        const r = await sendFestivalCommand({
                          type: 'PATCH_VENUE',
                          venueId: selectedVenue.id,
                          patch: { isLive: nextLive },
                        });
                        if (nextLive) setPublishBurst((c) => c + 1);
                        return { messageRo: r.ok ? r.messageRo : '' };
                      })
                    }
                    className={cn(
                      'road-sign inline-flex min-h-[44px] items-center gap-1.5 px-3.5 text-[13px] font-extrabold cursor-pointer',
                      selectedVenue.isLive ? 'sign-green' : 'sign-paper',
                    )}
                  >
                    <LiveBeacon live={selectedVenue.isLive} />
                    <span>
                      {selectedVenue.isLive
                        ? 'LIVE (Oprește)'
                        : 'Publică LIVE'}
                    </span>
                  </button>
                </div>

                {/* A. Discrete Time-Slotted Experience View (BATCH_SESSION with equivalenceGroup) */}
                {selectedVenue.equivalenceGroup ? (
                  <div className="space-y-4">
                    <StepperRow
                      id="venue-slot-cap-stepper"
                      label="Capacitate maximă per sesiune (persoane)"
                      hint="Grupurile nu sunt niciodată despărțite peste această limită"
                      value={selectedVenue.batchCapacity}
                      min={1}
                      max={20}
                      onChange={(val) =>
                        void runOpsCommand('patch:cap', async () => {
                          const r = await sendFestivalCommand({
                            type: 'PATCH_VENUE',
                            venueId: selectedVenue.id,
                            patch: { batchCapacity: val },
                          });
                          return { messageRo: r.ok ? r.messageRo : '' };
                        })
                      }
                    />
                    <DemoNote text="Poți opri/porni locația din butonul LIVE de sus (pentru a testa publicarea din Cold Start) sau poți ajusta manual capacitatea maximă pe sesiune (ex: max 4 pers. la Video Booth respinge un grup de 5 fără a-l despărți)." />

                    {/* Session Timetable + Walk-In Intake + Active Bookings Release */}
                    <div className="space-y-2.5">
                      <h4 className="inline-flex items-center gap-1.5 text-[13px] font-extrabold uppercase">
                        <IconCalendar size={15} />
                        Orar Sesiuni, Walk-In &amp; Rezervări Active
                      </h4>

                      <div className="space-y-2.5">
                        {upcomingOrRecentVenueSessions.map((sess) => {
                          const remSeats = getRemainingSessionSeats({
                            session: sess,
                            bookings: snapshot.bookings,
                            swapEscrows: snapshot.swapEscrows,
                          });
                          const sessBookings = venueBookings.filter(
                            (b) =>
                              b.sessionId === sess.id &&
                              (b.status === 'CONFIRMED' ||
                                b.status === 'CHECKED_IN'),
                          );
                          const rawFreeSeats =
                            sess.status === 'OPEN'
                              ? Math.max(
                                  0,
                                  sess.capacity -
                                    sess.walkInSpotsTaken -
                                    sessBookings.reduce((s, b) => s + b.partySize, 0),
                                )
                              : 0;
                          const escrowHeldSeats = Math.max(0, rawFreeSeats - remSeats);
                          const walkInSize =
                            walkInSizeBySession[sess.id] ??
                            Math.min(4, Math.max(1, rawFreeSeats || 1));

                          return (
                            <div
                              key={sess.id}
                              data-testid={`staff-session-row-${sess.id}`}
                              className="rounded-[12px] border-[1.5px] border-ink/25 bg-paper-dim p-3 space-y-2"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div>
                                  <span className="font-mono text-[15px] font-extrabold">
                                    {sess.startHHMM} – {sess.endHHMM}
                                  </span>
                                  <span className="ml-2 font-mono text-[11.5px] font-semibold text-ink-2">
                                    cutoff {sess.cutoffHHMM} · {sess.status}
                                  </span>
                                </div>
                                <span
                                  className={cn(
                                    'rounded-[6px] px-2 py-0.5 font-mono text-[11px] font-bold',
                                    remSeats > 0
                                      ? 'bg-arrow text-ink'
                                      : 'bg-paper text-ink',
                                  )}
                                >
                                  {remSeats}/{sess.capacity} libere
                                  {escrowHeldSeats > 0
                                    ? ` (${escrowHeldSeats} în ofertă swap)`
                                    : ''}
                                  {sess.walkInSpotsTaken > 0
                                    ? ` (${sess.walkInSpotsTaken} walk-in)`
                                    : ''}
                                </span>
                              </div>

                              {/* Active bookings on this session */}
                              {sessBookings.length > 0 ? (
                                <div className="space-y-1.5">
                                  {sessBookings.map((bk) => {
                                    const crew = snapshot.crews[bk.crewId];
                                    return (
                                      <div
                                        key={bk.id}
                                        className="flex flex-wrap items-center justify-between gap-2 rounded-[9px] border border-ink/25 bg-paper px-2.5 py-2 text-[12px] font-bold"
                                      >
                                        <div>
                                          <button
                                            type="button"
                                            title="Copiază în verificatorul Check-In"
                                            onClick={() => {
                                              setCheckInCode(bk.passCode);
                                              setCheckInArrivedCount(bk.partySize);
                                            }}
                                            className="font-mono font-extrabold text-ultramarine underline cursor-pointer"
                                          >
                                            {bk.passCode}
                                          </button>{' '}
                                          · {crew?.name ?? bk.crewId} ({bk.partySize}
                                          p) ·{' '}
                                          <span className="font-mono text-[11px] text-ink-2">
                                            {bk.status}
                                            {bk.escrowLockId
                                              ? ' [PROTEJAT ÎN ESCROW]'
                                              : ''}
                                          </span>
                                        </div>

                                        {bk.status === 'CONFIRMED' ? (
                                          <button
                                            type="button"
                                            data-testid={`release-booking-btn-${bk.id}`}
                                            disabled={busyAction !== null}
                                            onClick={() =>
                                              void runOpsCommand(
                                                `rel:${bk.id}`,
                                                async () => {
                                                  const r =
                                                    await sendFestivalCommand({
                                                      type: 'CANCEL_BOOKING',
                                                      bookingId: bk.id,
                                                      asStaff: true,
                                                    });
                                                  return {
                                                    messageRo: r.ok
                                                      ? r.messageRo
                                                      : '',
                                                  };
                                                },
                                              )
                                            }
                                            className="rounded-[8px] border-[1.5px] border-ink bg-pink-soft px-2.5 py-1 text-[11.5px] font-extrabold text-ink hover:bg-pink cursor-pointer"
                                          >
                                            Eliberează / No-Show
                                          </button>
                                        ) : (
                                          <span className="inline-flex items-center gap-1 font-mono text-[11px] text-arrow-deep">
                                            <IconCheck size={12} /> Verificat
                                          </span>
                                        )}
                                      </div>
                                    );
                                  })}
                                </div>
                              ) : null}

                              {/* Walk-in intake row when seats are free */}
                              {sess.status === 'OPEN' &&
                              sess.capacity -
                                sess.walkInSpotsTaken -
                                sessBookings.reduce(
                                  (s, b) => s + b.partySize,
                                  0,
                                ) >
                                0 ? (
                                <div className="flex flex-wrap items-center gap-2 pt-1">
                                  <select
                                    aria-label={`Număr persoane walk-in ${sess.startHHMM}`}
                                    value={walkInSize}
                                    onChange={(e) =>
                                      setWalkInSizeBySession((prev) => ({
                                        ...prev,
                                        [sess.id]: Number(e.target.value),
                                      }))
                                    }
                                    className="h-9 rounded-[8px] border border-ink bg-paper px-2 font-mono text-[13px] font-bold"
                                  >
                                    {[1, 2, 3, 4, 5, 6]
                                      .filter((n) => n <= sess.capacity)
                                      .map((n) => (
                                        <option key={n} value={n}>
                                          +{n} pers.
                                        </option>
                                      ))}
                                  </select>
                                  <button
                                    type="button"
                                    data-testid={`walkin-btn-${sess.id}`}
                                    disabled={busyAction !== null}
                                    onClick={() =>
                                      void runOpsCommand(
                                        `wi:${sess.id}`,
                                        async () => {
                                          const r = await sendFestivalCommand({
                                            type: 'ADD_WALK_INS',
                                            sessionId: sess.id,
                                            partySize: walkInSize,
                                          });
                                          return {
                                            messageRo: r.ok ? r.messageRo : '',
                                          };
                                        },
                                      )
                                    }
                                    className="rounded-[8px] border-[1.5px] border-ink bg-paper px-3 py-1.5 text-[12px] font-extrabold text-ink hover:bg-arrow-soft cursor-pointer"
                                  >
                                    + Înregistrează Walk-In Fizic
                                  </button>
                                </div>
                              ) : null}
                            </div>
                          );
                        })}
                      </div>

                      <DemoNote text="Apasă „Eliberează / No-Show” pe o rezervare (ex: Music Video Booth West 19:20) pentru a declanșa rocada dinamică între grupuri. Sau apasă „+ Înregistrează Walk-In Fizic” pe o tură liberă ca să demonstrezi că walk-in-urile au prioritate și produc 0 vizite revendicate ca swap." />
                    </div>

                    {/* Standby Waitlist for this Equivalence Group */}
                    <div className="space-y-2 pt-2">
                      <h4 className="text-[13px] font-extrabold uppercase">
                        Coadă Standby pe Grupul Echivalent ({selectedVenue.equivalenceGroup})
                      </h4>
                      {activeVenueStandby.length === 0 ? (
                        <p className="rounded-[10px] bg-paper-dim p-3 text-[12.5px] font-semibold text-ink-2">
                          Niciun grup în așteptare în acest moment.
                        </p>
                      ) : (
                        <div className="space-y-1.5">
                          {activeVenueStandby.map((req) => {
                            const c = snapshot.crews[req.crewId];
                            return (
                              <div
                                key={req.id}
                                className="rounded-[10px] border border-ink/25 bg-ultramarine-soft p-2.5 text-[12.5px]"
                              >
                                <div className="flex items-center justify-between font-extrabold">
                                  <span>
                                    {c?.name ?? req.crewId} ({req.partySize} pers. ·{' '}
                                    {c?.joinCode})
                                  </span>
                                  <span className="font-mono text-[11px] uppercase">
                                    {req.status}
                                  </span>
                                </div>
                                <p className="mt-0.5 text-[11.5px] font-semibold text-ink-2">
                                  Diagnostic: {req.lastDiagnosticReason}
                                </p>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  /* B. Continuous-Flow Queue Venue View (PARALLEL_STATIONS) */
                  <div className="space-y-3">
                    <div className="rounded-[12px] bg-arrow-soft p-3 font-mono text-[13px] font-bold">
                      <IconQueue size={15} className="mr-1.5 inline" />
                      Timp estimat pentru un grup de 4 pers.:{' '}
                      {
                        computeVenueTiming(selectedVenue, 4)
                          .venueStayMinutes
                      }{' '}
                      min (așteptare coadă:{' '}
                      {computeVenueTiming(selectedVenue, 4).queueWaitMinutes} min)
                    </div>

                    <StepperRow
                      id="flow-phys-queue"
                      label="Coadă fizică la fața locului (persoane)"
                      hint={`+ ${selectedVenue.virtualQueue} persoane în coada virtuală din aplicație`}
                      value={selectedVenue.physicalQueue}
                      min={0}
                      max={150}
                      onChange={(val) =>
                        void runOpsCommand('patch:pq', async () => {
                          const r = await sendFestivalCommand({
                            type: 'PATCH_VENUE',
                            venueId: selectedVenue.id,
                            patch: { physicalQueue: val },
                          });
                          return { messageRo: r.ok ? r.messageRo : '' };
                        })
                      }
                    />

                    <StepperRow
                      id="flow-stations"
                      label="Stații / case / cabine deschise simultan"
                      value={selectedVenue.activeStations}
                      min={1}
                      max={30}
                      onChange={(val) =>
                        void runOpsCommand('patch:st', async () => {
                          const r = await sendFestivalCommand({
                            type: 'PATCH_VENUE',
                            venueId: selectedVenue.id,
                            patch: { activeStations: val },
                          });
                          return { messageRo: r.ok ? r.messageRo : '' };
                        })
                      }
                    />

                    <StepperRow
                      id="flow-serv-min"
                      label="Timp servire / comandă (minute)"
                      value={selectedVenue.serviceMinutes}
                      min={1}
                      max={45}
                      onChange={(val) =>
                        void runOpsCommand('patch:sm', async () => {
                          const r = await sendFestivalCommand({
                            type: 'PATCH_VENUE',
                            venueId: selectedVenue.id,
                            patch: { serviceMinutes: val },
                          });
                          return { messageRo: r.ok ? r.messageRo : '' };
                        })
                      }
                    />

                    <DemoNote text="Crește manual coada fizică (ex: +15 persoane la Smash Burger Lab) în timp ce un fan are un tichet activ spre această locație ca să declanșezi alerta rapidă de rerutare către o variantă mai liberă." />
                  </div>
                )}
              </Panel>
            ) : null}
          </div>
        </div>

        {/* 5. Live Solver Decision Trace Inspector (for Founders & AI Jury) */}
        <Panel
          title={`Jurnal Decizii Solver Spatio-Temporal (${snapshot.solverTraces.length} evaluări recente)`}
          id="ops-solver-traces-panel"
        >
          {snapshot.solverTraces.length === 0 ? (
            <p className="rounded-[12px] bg-paper-dim p-4 text-[13px] font-semibold text-ink-2">
              Nicio rulare de redistribuire încă în această sesiune. Eliberează o
              rezervare, înscrie un grup pe Standby sau adaugă un Walk-In pentru a
              inspecta arborele de decizie al solverului.
            </p>
          ) : (
            <div className="space-y-3">
              {snapshot.solverTraces.slice(0, 8).map((tr) => (
                <div
                  key={tr.id}
                  data-testid={`solver-trace-card-${tr.id}`}
                  className="rounded-[12px] border-[1.5px] border-ink/30 bg-paper-dim p-3.5 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-mono text-[12px] font-extrabold">
                      <IconSwap size={14} className="text-ultramarine" />
                      [{tr.festivalTimeHHMM}] Trigger: {tr.trigger}
                      {tr.openSessionLabel ? ` · ${tr.openSessionLabel}` : ''}
                    </span>
                    <span className="rounded-[6px] border border-ink bg-paper px-2 py-0.5 font-mono text-[11px] font-bold">
                      Muchii verificate: {tr.evaluatedEdgesCount} · Recuperate swap:{' '}
                      {tr.netSeatsRecovered} loc.
                    </span>
                  </div>

                  <p className="text-[13px] font-bold text-ink">{tr.noteRo}</p>

                  {tr.selectedChain ? (
                    <div className="rounded-[9px] border border-ink bg-arrow-soft px-3 py-2 text-[12px] font-bold text-ink">
                      Lanț selectat ({tr.selectedChain.hopCount}-hop, ΔU total +
                      {tr.selectedChain.totalUtility}): {tr.selectedChain.summaryRo}
                    </div>
                  ) : null}

                  {tr.tier0DirectMatches.length > 0 ? (
                    <div className="rounded-[9px] bg-paper px-3 py-2 text-[12px] font-semibold">
                      Bin-packing direct (0-hop):{' '}
                      {tr.tier0DirectMatches
                        .map(
                          (m) =>
                            `${m.crewName} → ${m.sessionLabel} (${m.partySize}p)`,
                        )
                        .join(', ')}
                    </div>
                  ) : null}

                  {tr.prunedCandidates.length > 0 ? (
                    <details className="rounded-[9px] bg-paper px-3 py-2 text-[12px]">
                      <summary className="cursor-pointer font-extrabold text-ink-2">
                        Ramuri eliminate de constrângeri ({tr.prunedCandidates.length})
                      </summary>
                      <ul className="mt-1.5 space-y-1 font-mono text-[11px] text-ink-2">
                        {tr.prunedCandidates.map((p, idx) => (
                          <li key={`${p.crewId}:${p.targetSessionId}:${idx}`}>
                            • [{p.failureCode}] {p.crewName} → {p.targetSessionLabel}:{' '}
                            {p.detailRo}
                          </li>
                        ))}
                      </ul>
                    </details>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </Panel>

        {/* Quick Navigation Footer */}
        <footer className="flex flex-wrap items-center justify-between gap-2 pt-2 text-[12px] font-bold text-ink-2">
          <div className="flex items-center gap-3">
            <a
              href="/app"
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-[8px] border border-ink bg-paper px-3 text-ink hover:bg-pink-soft"
            >
              <IconTicket size={14} />
              Deschide Aplicația Fan (/app)
            </a>
            <a
              href="/qr"
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-[8px] border border-ink bg-paper px-3 text-ink hover:bg-pink-soft"
            >
              <IconUTurn size={14} />
              Proiector Intrare (/qr)
            </a>
          </div>
          <span className="font-mono text-[11px]">
            SetRoute Hybrid Spatio-Temporal Engine v2
          </span>
        </footer>
      </main>
    </div>
  );
}
