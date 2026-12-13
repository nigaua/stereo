import { NowPlan, useGuide } from '@/components/NowPlan';
import { Suspense, lazy, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Sparkles,
  ArrowRight,
  Check,
  ChevronRight,
  Clock3,
  Globe2,
  MapPin,
  Plus,
  Ticket,
  Users,
  X,
  SlidersHorizontal,
  Map as MapIcon,
  CalendarDays,
  Music2,
} from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import { GroupRoutes } from '@/components/GroupRoutes';
import { MOCK_LINEUP, STAGE_FILTERS, type ArtistSet } from '@/data/mockLineup';
import { buildScheduleTimeline, type FreeWindow } from '@/lib/schedule';
import { FESTIVAL_ZONE_OPTIONS, type FestivalZoneId } from '@/data/mockVenues';
import type { AgentUiDirectives } from '@/core/agent/agentTools';
import type { CrewProfile } from '@/core/domain/types';
import {
  initOrRestoreCrewId,
  persistActiveCrewId,
  sendFestivalCommand,
  useFestivalStore,
} from '@/hooks/useFestivalStore';
import { FanQuickNotificationsAndPasses } from '@/components/FanQuickNotificationsAndPasses';
import { FanPlannerSheet } from '@/components/FanPlannerSheet';

function loadSessionNumber(key: string, fallback: number, min: number, max: number) {
  const raw = sessionStorage.getItem('sr-pref-' + key);
  return raw !== null && Number(raw) >= min && Number(raw) <= max ? Number(raw) : fallback;
}
function saveSessionNumber(key: string, value: number) {
  sessionStorage.setItem('sr-pref-' + key, String(value));
}
import { suggestions } from '@/components/scheduleSuggestions';
const MapExplorerView = lazy(() =>
  import('./MapExplorerView').then((m) => ({ default: m.MapExplorerView })),
);
const interests = [
  ['food', 'Mâncare', 'Food'],
  ['entertainment', 'Activități', 'Activities'],
  ['drinks', 'Băuturi', 'Drinks'],
  ['merch', 'Merch', 'Merch'],
];
type Page = 'welcome' | 'lineup' | 'plan' | 'map' | 'group';
function toggle(arr: string[], id: string) {
  return arr.includes(id) ? arr.filter((i) => i !== id) : [...arr, id];
}
import { Brand } from '@/components/Wordmark';
import { Cascade } from '@/components/Cascade';
const photoIds = [12, 4, 6, 9, 5, 7, 15, 3, 0, 8, 13, 1, 10, 2, 11, 14];
function photo(a: ArtistSet) {
  const id = photoIds[MOCK_LINEUP.findIndex((s) => s.id === a.id)] ?? 0;
  return <img alt="" className="act-photo" src={'/sets/' + id + '.jpg'} width={104} height={86} />;
}

export function LineupOnboardingPage() {
  const reduced = useReducedMotion();
  const [initialCrew] = useState(initOrRestoreCrewId);
  const [crewId, setCrewId] = useState<string>(initialCrew.crewId);

  const {
    snapshot,
    hydrated,
    liveClock,
    myCrew,
    myBookings,
    myFlowPasses,
    myStandbyRequests,
    myPendingEscrows,
    hasStageDelays,
  } = useFestivalStore(crewId);

  const [plannerOpen, setPlannerOpen] = useState(false);

  // Join-by-code state inside settings sheet
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [joinCodeFeedback, setJoinCodeFeedback] = useState<string | null>(null);

  // Auto-provision this browser tab's CrewProfile on first hydration
  useEffect(() => {
    if (!hydrated) return;
    if (snapshot.crews[crewId]) return;
    void sendFestivalCommand({
      type: 'UPSERT_CREW',
      crewId,
      groupSize: 2,
      bufferMinutes: 15,
      originAnchorId: 'ENTRY_QR',
      claimHuman: true,
    }).catch(() => {
      // Ignore transient initial network error
    });
  }, [hydrated, snapshot.crews, crewId]);
  const effectiveCrew: CrewProfile = useMemo(
    () =>
      myCrew ?? {
        id: crewId,
        joinCode: 'NIB-..',
        name: 'Grupul Meu',
        groupSize: 2,
        originAnchorId: 'ENTRY_QR',
        boundOriginSetId: null,
        manualAvailableFromMin: null,
        mustSeeSetIds: [],
        targetNextSetId: null,
        bufferMinutes: 15,
        flexibility: 'EARLIER_PREFERRED',
        chainedFlowVenueIds: [],
        controlMode: 'HUMAN_CLAIMED',
        lastHeartbeatMs: 0,
        geminiInteractionId: null,
      },
    [myCrew, crewId],
  );

  const picks = effectiveCrew.mustSeeSetIds,
    groupSize = effectiveCrew.groupSize,
    buffer = effectiveCrew.bufferMinutes;
  const artists = snapshot.effectiveLineup,
    venues = snapshot.venues;
  const delays = Object.fromEntries(artists.map((a) => [a.id, a.appliedDelayMinutes]));
  const busy = !hydrated;
  const [budget, setBudget] = useState(() => loadSessionNumber('spend', 60, 0, 500));
  const [likes, setLikes] = useState(() =>
    interests.filter(([id]) => loadSessionNumber(id, 1, 0, 1)).map(([id]) => id),
  );
  const [english, setEnglish] = useState(() => localStorage.getItem('sr-lang') === 'en');
  const t = (ro: string, en: string) => (english ? en : ro);
  const startPage = (): Page => {
    const hash = location.hash.slice(1);
    return hash === 'lineup' ||
      hash === 'plan' ||
      hash === 'map' ||
      hash === 'group' ||
      hash === 'welcome'
      ? hash
      : picks.length
        ? 'plan'
        : 'welcome';
  };
  const [page, setPage] = useState<Page>(startPage);
  const [request, setRequest] = useState('');
  const [prefsOpen, setPrefsOpen] = useState(false);
  const prefs = useMemo(() => ({ budget, likes }), [budget, likes]);
  const g = useGuide(snapshot, effectiveCrew, prefs, english);
  const returned = useRef(false);
  useEffect(() => {
    if (returned.current || !myCrew) return;
    returned.current = true;
    if (!location.hash && sessionStorage.getItem('sr-finished-' + crewId) && picks.length) {
      history.replaceState(null, '', '#plan');
      setPage('plan');
    }
  }, [myCrew, crewId, picks]);

  const exploring = page === 'welcome' || page === 'lineup';
  const lineupRef = useRef<HTMLElement>(null);
  const [inLineup, setInLineup] = useState(page === 'lineup');
  const smooth = useRef(false);
  function jump(next: Page, animate: boolean) {
    const target = lineupRef.current;
    const header = document.querySelector('.fan .sr-header');
    const top =
      next === 'lineup' && target
        ? target.getBoundingClientRect().top + window.scrollY - (header?.clientHeight ?? 0)
        : 0;
    window.scrollTo({ top, behavior: animate && !reduced ? 'smooth' : 'instant' });
  }
  useLayoutEffect(() => {
    jump(page, smooth.current);
    smooth.current = false;
  }, [page]);
  useEffect(() => {
    const old = history.scrollRestoration;
    history.scrollRestoration = 'manual';
    function back() {
      const next = startPage();
      if (next === page) jump(next, false);
      else setPage(next);
    }
    const spy = () => {
      const el = lineupRef.current;
      if (el) setInLineup(el.getBoundingClientRect().top < innerHeight * 0.55);
    };
    spy();
    window.addEventListener('scroll', spy, { passive: true });
    window.addEventListener('popstate', back);
    return () => {
      history.scrollRestoration = old;
      window.removeEventListener('scroll', spy);
      window.removeEventListener('popstate', back);
    };
  }, [page, reduced]);
  const [stage, setStage] = useState('Toate scenele');
  const [drawer, setDrawer] = useState(false);
  const [winId, setWinId] = useState<string>();
  const [focus, setFocus] = useState<string>();
  const [error, setError] = useState('');
  const selected = artists.filter((a) => picks.includes(a.id));
  const { entries, freeWindows, overlappingIds } = buildScheduleTimeline(selected, buffer);
  const win = freeWindows.find((w) => w.id === winId);

  const passCount = myBookings.length + myFlowPasses.length + myStandbyRequests.length;
  useEffect(() => {
    document.documentElement.lang = english ? 'en' : 'ro';
    localStorage.setItem('sr-lang', english ? 'en' : 'ro');
  }, [english]);
  useEffect(() => {
    saveSessionNumber('spend', budget);
    interests.forEach(([id]) => saveSessionNumber(id, Number(likes.includes(id))));
  }, [budget, likes]);
  function go(next: Page) {
    if (next === 'plan' && picks.length) sessionStorage.setItem('sr-finished-' + crewId, '1');
    if (next !== page) history.pushState(null, '', '#' + next);
    setError('');
    if (next === page) {
      jump(next, true);
      return;
    }
    smooth.current = exploring && (next === 'welcome' || next === 'lineup');
    setPage(next);
  }
  function map(w?: FreeWindow, venue?: string) {
    setWinId(w?.id);
    setFocus(venue);
    setPlannerOpen(false);
    go('map');
  }
  const updateOriginZone = (zoneId: FestivalZoneId) => {
    void sendFestivalCommand({
      type: 'UPSERT_CREW',
      crewId,
      originAnchorId: zoneId,
      boundOriginSetId: null,
    }).catch(() => {
      // Ignore
    });
  };

  const handleJoinByCode = async () => {
    const code = joinCodeInput.trim();
    if (!code) return;
    setJoinCodeFeedback(null);
    try {
      const res = await sendFestivalCommand({
        type: 'JOIN_CREW_BY_CODE',
        joinCode: code,
      });
      if (res.ok && res.crew) {
        setFocus(undefined);
        setWinId(undefined);
        setRequest('');
        setCrewId(res.crew.id);
        persistActiveCrewId(res.crew.id);
        setJoinCodeInput('');
        setJoinCodeFeedback(`Conectat la ${res.crew.name} (${res.crew.joinCode})!`);
      }
    } catch (err) {
      setJoinCodeFeedback(err instanceof Error ? err.message : 'Codul nu a fost găsit.');
    }
  };

  const handleSwitchToCrew = async (targetCrewId: string) => {
    try {
      const res = await sendFestivalCommand({
        type: 'CLAIM_CREW',
        crewId: targetCrewId,
      });
      if (res.ok && res.crew) {
        setFocus(undefined);
        setWinId(undefined);
        setRequest('');
        setCrewId(res.crew.id);
        persistActiveCrewId(res.crew.id);
        setJoinCodeFeedback(`Comutat pe ${res.crew.name} (${res.crew.joinCode}).`);
      }
    } catch {
      setJoinCodeFeedback(t('Nu am putut actualiza grupul.', 'Could not change group.'));
    }
  };

  const handleCreateFreshCrew = async () => {
    try {
      const res = await sendFestivalCommand({
        type: 'UPSERT_CREW',
        groupSize: 2,
        bufferMinutes: 15,
        originAnchorId: 'ENTRY_QR',
        claimHuman: true,
      });
      if (res.ok && res.crew) {
        setFocus(undefined);
        setWinId(undefined);
        setRequest('');
        setCrewId(res.crew.id);
        persistActiveCrewId(res.crew.id);
        setJoinCodeFeedback(`Grup nou creat (${res.crew.joinCode})!`);
      }
    } catch {
      setJoinCodeFeedback(t('Nu am putut actualiza grupul.', 'Could not change group.'));
    }
  };

  function update(patch: Partial<Pick<CrewProfile, 'groupSize' | 'bufferMinutes' | 'mustSeeSetIds'>>) {
    void sendFestivalCommand({ type: 'UPSERT_CREW', crewId, ...patch })
      .then((res) => {
        if (!res.ok) setError(res.error || 'Actualizare nereușită');
      })
      .catch(() => setError('Verifică conexiunea și încearcă din nou.'));
  }
  function choose(a: ArtistSet) {
    update({ mustSeeSetIds: toggle(picks, a.id) });
  }
  function handleAgentUiDirectives(d: AgentUiDirectives) {
    if (d.focusVenueIds?.length || d.activeTab === 'map') map(undefined, d.focusVenueIds?.[0]);
    else if (d.activeTab) go(d.activeTab === 'select' ? 'lineup' : 'plan');
    if (d.openPassesDrawer) setDrawer(true);
    if (d.activeTab || d.openPassesDrawer || d.focusVenueIds?.length) setPlannerOpen(false);
  }
  useEffect(() => {
    if (!drawer && !plannerOpen) return;
    const previous = document.activeElement;
    const dialog = document.querySelector<HTMLElement>('.sr-alert [role=dialog]');
    dialog?.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
    function tab(e: KeyboardEvent) {
      if (e.key !== 'Tab' || !dialog) return;
      const controls = dialog.querySelectorAll<HTMLElement>(
        'button:not(:disabled),input:not(:disabled),a[href],textarea',
      );
      const first = controls[0],
        last = controls[controls.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last?.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first?.focus();
      }
    }
    document.addEventListener('keydown', tab);
    return () => {
      document.removeEventListener('keydown', tab);
      if (previous instanceof HTMLElement) previous.focus({ preventScroll: true });
    };
  }, [drawer, plannerOpen]);
  const nav = [
    ['lineup', 'Lineup', Music2],
    ['plan', t('Program', 'Schedule'), CalendarDays],
    ['map', t('Hartă', 'Map'), MapIcon],
    ['group', t('Grup', 'Group'), Users],
  ] as const;
  const current = exploring ? (inLineup ? 'lineup' : 'welcome') : page;
  const lang = (
    <button
      className="sr-lang"
      onClick={() => setEnglish(!english)}
      aria-label={t('Switch to English', 'Schimbă în română')}
    >
      <Globe2 size={17} />
      {english ? 'RO' : 'EN'}
    </button>
  );
  const signup = (
    <button className="sr-action" onClick={() => go('lineup')}>
      {t('Creează-mi programul', 'Build your schedule')}
      <ArrowRight size={21} />
    </button>
  );
  const warning = error && (
    <p role="alert" className="sr-warning">
      {error}
    </p>
  );
  return (
    <div className={'sr fan ' + (exploring ? 'sr-intro' : 'sr-app')} data-view={current}>
      <header className="sr-header">
        <button onClick={() => go('welcome')}>
          <Brand />
        </button>
        <nav aria-label={t('Navigare', 'Navigation')}>
          {nav.map(([dest, label, Icon]) => (
            <button
              key={dest}
              aria-current={current === dest ? 'page' : undefined}
              onClick={() => (dest === 'map' ? map() : go(dest))}
            >
              <Icon size={18} />
              {label}
              {current === dest && (
                <motion.span
                  aria-hidden="true"
                  layoutId="page-position"
                  className="page-position"
                  transition={
                    reduced ? { duration: 0 } : { type: 'spring', stiffness: 420, damping: 35 }
                  }
                />
              )}
            </button>
          ))}
        </nav>
        <div className="sr-tools">
          <button
            id="open-ai-planner-bar-btn"
            data-testid="open-ai-planner-bar-btn"
            className="quick-plan"
            aria-label="Plan rapid"
            onClick={() => setPlannerOpen(true)}
          >
            <Sparkles size={18} />
            <span>{t('Plan rapid', 'Quick plan')}</span>
          </button>
          {lang}
          <button
            className="sr-tickets"
            onClick={() => setDrawer(true)}
            aria-label={t('Biletele mele', 'My passes')}
          >
            <Ticket size={19} />
            <span>{t('Bilete', 'Passes')}</span>
            {passCount > 0 && <b>{passCount}</b>}
          </button>
        </div>
      </header>

      {!exploring && (
        <div className="sr-demo" data-testid="fan-live-clock">
          {t('Simulare', 'Simulation')} · {liveClock.hhmm}{' '}
          {hasStageDelays && t('· Întârzieri', '· Delays')}
        </div>
      )}
      <div className="sr-alert">
        <FanQuickNotificationsAndPasses
          onEndComparison={() => setFocus(undefined)}
          comparing={page === 'map' ? focus : undefined}
          crewId={crewId}
          snapshot={snapshot}
          myBookings={myBookings}
          myFlowPasses={myFlowPasses}
          myStandbyRequests={myStandbyRequests}
          myPendingEscrows={myPendingEscrows}
          drawerOpen={drawer}
          onCloseDrawer={() => setDrawer(false)}
          onExplore={() => {
            setDrawer(false);
            map();
          }}
          onFocusVenueOnMap={(id) => {
            setDrawer(false);
            map(undefined, id);
          }}
        />
        <FanPlannerSheet
          guide={g}
          crewId={crewId}
          open={plannerOpen}
          onOpenChange={setPlannerOpen}
          onUiDirectives={handleAgentUiDirectives}
        />
      </div>
      {exploring && (
        <div className="cascade-run">
          <section className="sr-poster">
            <div className="sr-hero">
              <Cascade />
              <div className="sr-location">
                <MapPin size={19} fill="currentColor" />
                <b>NIBIRU</b> Costinești, RO
              </div>
              <div className="sr-invite">
                <p>
                  {t(
                    'Alege artiștii. Îți găsim opriri care încap în program.',
                    'Pick your artists and discover what fits between sets.',
                  )}
                </p>
                <div className="sr-actions">{signup}</div>
              </div>
              <button
                type="button"
                className="scroll-cue"
                onClick={() => go('lineup')}
                aria-label={t('Derulează la lineup', 'Scroll to lineup')}
              >
                <ArrowRight size={22} />
              </button>
            </div>
            <section aria-label={t('Pe scenă', 'On stage')} className="sr-bill">
              <div className="sr-featured">
                {artists
                  .filter((a) => a.isHeadliner)
                  .slice(0, 3)
                  .map((a) => (
                    <button
                      key={a.id}
                      onClick={() => {
                        if (!picks.includes(a.id)) choose(a);
                        go('lineup');
                      }}
                    >
                      {photo(a)}
                      <span>
                        <small>
                          {a.startHHMM} – {a.endHHMM}
                        </small>
                        <strong>{a.artistName}</strong>
                      </span>
                      {picks.includes(a.id) ? <Check /> : <Plus />}
                    </button>
                  ))}
              </div>
            </section>
          </section>
        </div>
      )}
      {exploring && (
        <main className="sr-main lineup-section" ref={lineupRef}>
          {hydrated && (
            <small className="demo-caption">
              {t('Simulare · date demonstrative', 'Simulation · demo data')}
            </small>
          )}
          <h1>{t('Pe cine vrei să vezi?', 'Who do you want to see?')}</h1>
          <p>
            {t(
              'Alege unul sau mai mulți artiști. Îți arătăm ce ai timp să faci înainte și între concerte.',
              'Choose one or more artists. See what fits before and between sets.',
            )}
          </p>
          <input
            className="g-mobile-request"
            aria-label="Preferințe pentru plan"
            value={request}
            onChange={(e) => setRequest(e.target.value)}
            placeholder={t('Opțional · Ce ai vrea să faci?', 'Optional · What would you like to do?')}
          />
          <div className="sr-layout">
            <section>
              <div className="sr-options">
                {STAGE_FILTERS.map((s, i) => (
                  <button key={s} aria-pressed={stage === s} onClick={() => setStage(s)}>
                    {i ? s : t('Toate', 'All')}
                  </button>
                ))}
              </div>
              {artists
                .filter((a) => stage === STAGE_FILTERS[0] || stage === a.stage)
                .map((a) => (
                  <button
                    key={a.id}
                    className="sr-act"
                    aria-pressed={picks.includes(a.id)}
                    onClick={() => choose(a)}
                  >
                    {photo(a)}
                    <time>
                      {a.startHHMM}
                      <small>{a.endHHMM}</small>
                    </time>
                    <span>
                      <strong>{a.artistName}</strong>
                      <small>
                        {a.stage} · {a.genre}
                      </small>
                      {!!delays?.[a.id] && (
                        <small className="sr-warning">
                          {delays[a.id] > 0 ? '+' : '−'}
                          {Math.abs(delays[a.id])} min
                        </small>
                      )}
                      {overlappingIds.has(a.id) && (
                        <small className="sr-warning">{t('Suprapunere', 'Time conflict')}</small>
                      )}
                    </span>
                    {picks.includes(a.id) ? <Check /> : <Plus />}
                  </button>
                ))}
            </section>
            <aside className="sr-panel">
              <h2>{t('Planul tău', 'Your plan')}</h2>
              <p className="selected-list">
                {selected.length
                  ? selected.map((a) => a.artistName).join(' · ')
                  : t('Artiștii aleși apar aici.', 'Your picks appear here.')}
              </p>
              <textarea
                className="g-request"
                rows={2}
                placeholder={t(
                  'Opțional · Suntem patru și vrem să mâncăm înainte de concert',
                  'Optional · Four of us want food before the show',
                )}
                aria-label={t('Ce ai vrea să faci?', 'What would you like?')}
                value={request}
                onChange={(e) => setRequest(e.target.value)}
              />
              <details
                className="g-settings"
                open={prefsOpen}
                onToggle={(e) => setPrefsOpen(e.currentTarget.open)}
              >
                <summary>
                  {t('Preferințe', 'Preferences')} · {groupSize} {t('pers.', 'people')} · {budget} lei
                </summary>

                <label>
                  {t('Persoane', 'People')}
                  <select value={groupSize} onChange={(e) => update({ groupSize: +e.target.value })}>
                    {Array.from({ length: 20 }, (_, i) => (
                      <option key={i} value={i + 1}>
                        {i ? i + 1 : t('Doar eu', 'Just me')}
                      </option>
                    ))}
                  </select>
                </label>
                <button className="sr-link" onClick={() => go('group')}>
                  <Users size={16} />
                  {myCrew
                    ? t('Grup ', 'Group ') + myCrew.joinCode
                    : t('Creează sau intră într-un grup', 'Create or join a group')}
                  <ChevronRight size={16} />
                </button>
                <label>
                  {t('Ajung la scenă cu', 'Arrive early by')}
                  <select value={buffer} onChange={(e) => update({ bufferMinutes: +e.target.value })}>
                    {Array.from(new Set([5, 10, 15, 20, 25, 30, buffer]))
                      .sort((a, b) => a - b)
                      .map((n) => (
                        <option key={n} value={n}>
                          {n} min
                        </option>
                      ))}
                  </select>
                </label>
                <label>
                  {t('Buget / oprire / persoană', 'Budget per stop per person')}
                  <select value={budget} onChange={(e) => setBudget(+e.target.value)}>
                    {[0, 25, 40, 60, 100, 150, 500].map((n) => (
                      <option key={n} value={n}>
                        {n} lei
                      </option>
                    ))}
                  </select>
                </label>
                <p>{t('În pauze mă interesează', 'During breaks I like')}</p>
                <div className="sr-options">
                  {interests.map(([id, ro, en]) => (
                    <button
                      key={id}
                      aria-pressed={likes.includes(id)}
                      onClick={() => setLikes(toggle(likes, id))}
                    >
                      {t(ro, en)}
                    </button>
                  ))}
                </div>
              </details>
              <div className="sr-submit">
                {warning}
                <button
                  className="sr-prefs"
                  aria-label={t('Preferințe', 'Preferences')}
                  onClick={() => {
                    setPrefsOpen(true);
                    requestAnimationFrame(() =>
                      document
                        .querySelector('.lineup-section .sr-panel')
                        ?.scrollIntoView({ block: 'start' }),
                    );
                  }}
                >
                  <SlidersHorizontal size={20} />
                </button>
                <button
                  className="sr-action"
                  disabled={!picks.length || busy}
                  onClick={() => {
                    go('plan');
                    if (request.trim()) {
                      void g.ask(request, true);
                      setRequest('');
                    } else g.reset();
                  }}
                >
                  {t('Generează planul', 'Build my plan')} ({picks.length}) <ArrowRight size={20} />
                </button>
              </div>
            </aside>
          </div>
        </main>
      )}
      {page === 'plan' && (
        <main className="sr-main sr-plan">
          <h1>{t('Programul meu', 'My schedule')}</h1>
          {(selected.length > 0 || g.asked || g.pending || passCount > 0) && (
            <NowPlan
              g={g}
              showMap={(id) => map(undefined, id)}
              tickets={() => setDrawer(true)}
              chat={() => setPlannerOpen(true)}
              edit={() => go('lineup')}
            />
          )}
          {(passCount > 1 ||
            myStandbyRequests.length > 0 ||
            myBookings.some((b) => b.scheduleWarningRo)) && (
            <div className="daily-passes">
              <button className="sr-link" onClick={() => setDrawer(true)}>
                <Ticket size={17} />
                {t('Bilete și rezervări', 'Tickets and bookings')} ({passCount}){' '}
                <ChevronRight size={16} />
              </button>
              {myBookings.map((b) => {
                const session = snapshot.sessions[b.sessionId];
                return (
                  <button key={b.id} onClick={() => setDrawer(true)}>
                    {session?.startHHMM} – {session?.endHHMM} · {b.venueName}
                    {b.scheduleWarningRo && <small className="sr-warning">{b.scheduleWarningRo}</small>}
                  </button>
                );
              })}
              {myFlowPasses.map((pass) => (
                <button key={pass.id} onClick={() => map()}>
                  {pass.stops.map((stop) => stop.venueName).join(' → ')} ↗
                </button>
              ))}
            </div>
          )}

          {warning}
          {!selected.length ? (
            <>
              <p>
                {t(
                  'Începe cu artiștii pe care vrei să îi vezi.',
                  'Start with the artists you want to see.',
                )}
              </p>
              {signup}
              <section className="first-picks">
                {artists
                  .filter((a) => a.isHeadliner)
                  .map((a) => (
                    <button
                      key={a.id}
                      onClick={() => {
                        choose(a);
                        go('lineup');
                      }}
                    >
                      {photo(a)}
                      <span>
                        <small>
                          {a.startHHMM} · {a.stage}
                        </small>
                        <strong>{a.artistName}</strong>
                      </span>
                      <Plus size={25} />
                    </button>
                  ))}
              </section>
            </>
          ) : (
            <>
              <div className="sr-details">
                <strong>{t('Planul serii', 'Tonight')}</strong>
                <Users size={18} />
                {groupSize} <Clock3 size={18} />
                {buffer} min{' '}
                <button className="sr-link" onClick={() => go('lineup')}>
                  {t('Modifică programul', 'Edit schedule')}
                </button>
              </div>
              <div className="sr-layout">
                <section className="plan-timeline">
                  {entries.map((item) => {
                    if (item.kind === 'concert') {
                      const a = item.set;
                      return (
                        <div className="sr-act" key={a.id}>
                          {photo(a)}
                          <time>
                            {a.startHHMM}
                            <small>{a.endHHMM}</small>
                          </time>
                          <span>
                            <strong>{a.artistName}</strong>
                            <small>
                              {a.stage}
                              {!!delays?.[a.id] &&
                                ' · ' + (delays[a.id] > 0 ? '+' : '') + delays[a.id] + ' min'}
                            </small>
                            {item.hasConflict && (
                              <small className="sr-warning">
                                {t('Se suprapune cu alt concert', 'Overlapping sets')}
                              </small>
                            )}
                          </span>
                          <button
                            aria-label={t('Elimină ', 'Remove ') + a.artistName}
                            disabled={busy}
                            onClick={() => choose(a)}
                          >
                            <X size={19} />
                          </button>
                        </div>
                      );
                    }
                    const w = item.window;
                    const choices = suggestions(w, venues, groupSize, likes, budget);
                    return (
                      <article className="sr-break" key={w.id}>
                        <h3>
                          {w.isShortPromenadeGap
                            ? t('Mergi direct la scenă', 'Head to the stage')
                            : t('Pauză de ', 'Break · ') + w.usableBudgetMinutes + ' min'}
                        </h3>
                        <p>
                          {w.toStage} · {t('sosire la', 'arrive by')} {w.targetArrivalHHMM} ·{' '}
                          {w.directStageWalkMinutes} min {t('pe jos', 'walk')}
                        </p>
                        {w.netFreeAfterWalkMinutes < 0 && (
                          <p className="sr-warning">
                            {t('Pleacă mai devreme cu', 'Leave the previous set early by')}{' '}
                            {-w.netFreeAfterWalkMinutes} min
                          </p>
                        )}
                        {!w.isShortPromenadeGap && (
                          <>
                            {choices.slice(0, 2).map((o) => (
                              <button
                                key={o.venue.id}
                                className="sr-option"
                                onClick={() => map(w, o.venue.id)}
                              >
                                <span>
                                  {o.venue.name}
                                  <small>
                                    {o.legAndOnwardTotal} min {t('în total', 'total')} · ~{o.cost} lei ·{' '}
                                    {o.timing.queueWaitMinutes} min {t('la coadă', 'wait')}
                                  </small>
                                </span>
                                <ChevronRight size={18} />
                              </button>
                            ))}
                            {!choices.length && (
                              <p>
                                {venues.some((v) => v.isLive)
                                  ? t(
                                      'Nicio oprire disponibilă pentru aceste preferințe.',
                                      'No stops fit your preferences.',
                                    )
                                  : t(
                                      'Așteptăm timpii de la locații. Poți explora harta.',
                                      'Waiting for venue updates. Explore the map in the meantime.',
                                    )}
                              </p>
                            )}
                            <button className="sr-link" onClick={() => map(w)}>
                              <MapIcon size={18} />
                              {t('Explorează pauza pe hartă', 'Explore this break on the map')}
                            </button>
                          </>
                        )}
                      </article>
                    );
                  })}
                </section>
                <aside className="sr-panel">
                  <div className="plan-summary">
                    {photo(selected[0])}
                    <div>
                      <small>
                        {t('Primul concert', 'First set')} · {selected[0].stage}
                      </small>
                      <strong>
                        {selected[0].startHHMM} / {selected[0].artistName}
                      </strong>
                    </div>
                  </div>
                  <h2>{t('Între concerte', 'Between sets')}</h2>
                  <p>
                    {t(
                      'Recomandările includ drumul până la următoarea scenă. Prețurile sunt estimări demo.',
                      'Recommendations include the walk to the next stage. Prices are demo estimates.',
                    )}
                  </p>
                  {selected.length < 2 && (
                    <button className="sr-link" onClick={() => go('lineup')}>
                      {t('Adaugă încă un artist', 'Add another artist')} <Plus size={16} />
                    </button>
                  )}
                  <button className="sr-action" onClick={() => map()}>
                    {t('Deschide harta', 'Open map')}
                    <MapIcon size={18} />
                  </button>
                  <button className="sr-link" onClick={() => go('group')}>
                    <Users size={18} />
                    {t('Invită prietenii', 'Invite friends')}
                  </button>
                </aside>
              </div>
            </>
          )}
        </main>
      )}
      {page === 'group' && (
        <main className="sr-main sr-group">
          <div>
            <h1>{t('Grupul meu', 'My group')}</h1>

            <p>
              {t(
                'Trimite codul prietenilor. Artiștii, ruta și biletele se actualizează pentru întregul grup.',
                'Share your code. Artists, routes and passes sync for everyone.',
              )}
            </p>
            <button
              className="sr-action"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(effectiveCrew.joinCode);
                  setJoinCodeFeedback(t('Cod copiat', 'Copied'));
                } catch {
                  setJoinCodeFeedback(effectiveCrew.joinCode);
                }
              }}
            >
              {effectiveCrew.joinCode} · {t('Copiază', 'Copy')}
            </button>
            <label>
              {t('Unde sunteți acum?', 'Where are you?')}
              <select
                value={effectiveCrew.originAnchorId}
                onChange={(e) => updateOriginZone(e.target.value as FestivalZoneId)}
              >
                {FESTIVAL_ZONE_OPTIONS.map((z) => (
                  <option key={z.id} value={z.id}>
                    {z.shortLabel}
                  </option>
                ))}
              </select>
            </label>
            <button className="sr-link" onClick={() => go('lineup')}>
              <Users size={18} />
              {groupSize} · {buffer} min · {t('Modifică preferințele', 'Edit preferences')} →
            </button>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleJoinByCode();
              }}
            >
              <label>
                {t('Ai primit un cod?', 'Have a code?')}
                <input
                  value={joinCodeInput}
                  placeholder="NIB-XX"
                  onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
                />
              </label>
              <button className="sr-action" disabled={!joinCodeInput.trim()}>
                {t('Intră în grup', 'Join group')}
                <ArrowRight />
              </button>
            </form>
            <p role="status">{joinCodeFeedback}</p>
            <button className="sr-link" onClick={handleCreateFreshCrew}>
              <Plus size={18} />
              {t('Creează un grup nou', 'New group')}
            </button>
            {new URLSearchParams(location.search).has('demo') && (
              <details>
                <summary>Demo · {t('Schimbă grupul', 'Switch group')}</summary>
                <select
                  aria-label="Grup"
                  value={crewId}
                  onChange={(e) => handleSwitchToCrew(e.target.value)}
                >
                  {Object.values(snapshot.crews).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} · {c.joinCode}
                    </option>
                  ))}
                </select>
              </details>
            )}
          </div>
          <GroupRoutes meet={selected} code={effectiveCrew.joinCode} english={english} />
        </main>
      )}
      {page === 'map' && (
        <main className="sr-map">
          <Suspense fallback={<p>{t('Se încarcă harta…', 'Loading map…')}</p>}>
            <MapExplorerView
              crewId={crewId}
              crew={effectiveCrew}
              windowContext={win ? { ...win, targetArrivalMinutes: win.endMinutes - buffer } : null}
              initialFocusVenueId={focus}
              onOpenMyPasses={() => setDrawer(true)}
              onBack={() => go(picks.length ? 'plan' : 'lineup')}
            />
          </Suspense>
        </main>
      )}
    </div>
  );
}
