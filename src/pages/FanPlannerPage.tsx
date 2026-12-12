import { useMemo, useState, type FormEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  ArrowRight,
  Bell,
  CheckCircle2,
  Clock,
  Footprints,
  Plus,
  Sparkles,
  Users,
} from 'lucide-react';
import { FestivalMap3D, type ActiveRoutePreview } from '@/components/map/FestivalMap3D';
import type { AppRoute } from '@/components/layout/TopChrome';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent } from '@/components/ui/Card';
import { formatHHMM, parseHHMM } from '@/data/festivalMapGeo';
import { parseRomanianItineraryFallback } from '@/engine/romanianParser';
import {
  evaluateAllOptionsForGroup,
  getEffectiveGroupDeparture,
  getEffectiveNextShowTarget,
} from '@/engine/routingSolver';
import { useFestival } from '@/store/festivalStore';
import type { EvaluatedOption, FanGroup } from '@/types/festival';
import { cn } from '@/lib/cn';

const SPRING = { type: 'spring' as const, bounce: 0, duration: 0.34 };

const SAMPLE_PROMPTS = [
  {
    label: 'Scenariul Edi (4 pers · Side → Booth → Main 20:30)',
    text: 'Suntem patru. Stăm până la final la Side Stage și vrem să fim la Main cu 15 minute înainte de concertul de la 20:30. Vrem la standul video.',
  },
  {
    label: ' Cină rapidă între concerte (Restaurante)',
    text: 'Suntem 4 în Plaza, vrem să mâncăm un burger și să ajungem la Main Arena cu 15 minute înainte de 20:30.',
  },
  {
    label: 'Test limită grup (5 persoane la stand de 4)',
    text: 'Suntem cinci prieteni la Side Stage și vrem să intrăm toți la Video Booth înainte de concertul de la 20:30.',
  },
];

export interface FanPlannerPageProps {
  onNavigate: (route: AppRoute) => void;
}

export function FanPlannerPage({ onNavigate }: FanPlannerPageProps) {
  const {
    state,
    activeGroup,
    setActiveGroupId,
    updateGroupPlan,
    createNewGroup,
    bookOption,
    joinStandby,
  } = useFestival();

  const [promptText, setPromptText] = useState(SAMPLE_PROMPTS[0].text);
  const [aiStatus, setAiStatus] = useState<{
    loading: boolean;
    summary: string;
    source?: 'ai' | 'fallback';
  }>({
    loading: false,
    summary: '',
  });
  const [selectedOptionId, setSelectedOptionId] = useState<string | null>(null);
  const [selectedMapZoneId, setSelectedMapZoneId] = useState<string | undefined>(undefined);
  const [showNewGroupForm, setShowNewGroupForm] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');
  const [newGroupSize, setNewGroupSize] = useState(4);

  const evaluatedOptions = useMemo(
    () => evaluateAllOptionsForGroup(state, activeGroup),
    [activeGroup, state],
  );

  const bookableOptions = evaluatedOptions.filter((o) => o.availability === 'bookable-now');
  const fullButCompatibleOptions = evaluatedOptions.filter(
    (o) => o.availability === 'timing-fits-but-full',
  );
  const incompatibleOptions = evaluatedOptions.filter(
    (o) => o.availability === 'incompatible',
  );

  const focusedOption: EvaluatedOption | undefined = useMemo(() => {
    if (selectedOptionId) {
      const found = evaluatedOptions.find((o) => o.id === selectedOptionId);
      if (found) return found;
    }
    return bookableOptions[0] ?? fullButCompatibleOptions[0] ?? evaluatedOptions[0];
  }, [bookableOptions, evaluatedOptions, fullButCompatibleOptions, selectedOptionId]);

  const nextTarget = useMemo(
    () => getEffectiveNextShowTarget(state, activeGroup),
    [activeGroup, state],
  );

  const routePreview: ActiveRoutePreview | undefined = useMemo(() => {
    const targetZoneId =
      selectedMapZoneId ??
      (focusedOption
        ? state.venues.find((v) => v.id === focusedOption.venueId)?.zoneId
        : undefined);
    if (!targetZoneId) return undefined;
    return {
      fromZoneId: activeGroup.currentZoneId,
      viaZoneId: targetZoneId,
      toZoneId: nextTarget?.show.stageZoneId,
    };
  }, [activeGroup.currentZoneId, focusedOption, nextTarget, selectedMapZoneId, state.venues]);

  const pendingOffersForActive = state.offers.filter(
    (o) =>
      o.status === 'pending' &&
      (o.standbyGroupId === activeGroup.id || o.moverGroupId === activeGroup.id),
  );

  const activeStandbyForGroup = state.standbyRequests.filter(
    (r) => r.groupId === activeGroup.id && (r.status === 'waiting' || r.status === 'offered'),
  );

  const applyExtractedPlan = async (textToParse: string) => {
    if (!textToParse.trim()) return;
    setAiStatus({ loading: true, summary: 'Se analizează traseul și orarul scenelor...' });

    // Instant deterministic extraction first so UI feels zero-latency
    const localIntent = parseRomanianItineraryFallback(textToParse, state);

    let finalIntent = localIntent;
    try {
      const res = await fetch('/api/parse-plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: textToParse,
          zones: state.zones.map((z) => ({
            id: z.id,
            name: z.name,
            shortName: z.shortName,
          })),
          shows: state.shows.map((s) => ({
            id: s.id,
            artist: s.artist,
            stageZoneId: s.stageZoneId,
            startHHMM: formatHHMM(s.startMinutes + s.delayMinutes),
            endHHMM: formatHHMM(s.endMinutes + s.delayMinutes),
          })),
          venues: state.venues.map((v) => ({
            id: v.id,
            name: v.name,
            category: v.category,
          })),
        }),
      });

      if (res.ok) {
        const payload = (await res.json()) as {
          ok?: boolean;
          source?: 'ai' | 'fallback';
          intent?: {
            groupSize?: number | null;
            currentZoneId?: string | null;
            stayUntilShowEnd?: boolean | null;
            freeFromHHMM?: string | null;
            nextShowId?: string | null;
            arrivalBufferMinutes?: number | null;
            preferredCategory?: FanGroup['preferredCategory'] | null;
            flexibleForEarlierMove?: boolean | null;
            extractedSummary?: string | null;
          };
        };

        if (payload.ok && payload.intent) {
          const ai = payload.intent;
          finalIntent = {
            groupSize: ai.groupSize ?? localIntent.groupSize,
            currentZoneId:
              ai.currentZoneId && state.zones.some((z) => z.id === ai.currentZoneId)
                ? ai.currentZoneId
                : localIntent.currentZoneId,
            stayUntilShowEnd: ai.stayUntilShowEnd ?? localIntent.stayUntilShowEnd,
            freeFromMinutes: ai.freeFromHHMM
              ? parseHHMM(ai.freeFromHHMM)
              : localIntent.freeFromMinutes,
            nextShowId:
              ai.nextShowId && state.shows.some((s) => s.id === ai.nextShowId)
                ? ai.nextShowId
                : localIntent.nextShowId,
            arrivalBufferMinutes:
              ai.arrivalBufferMinutes ?? localIntent.arrivalBufferMinutes,
            preferredCategory: ai.preferredCategory ?? localIntent.preferredCategory,
            flexibleForEarlierMove:
              ai.flexibleForEarlierMove ?? localIntent.flexibleForEarlierMove,
            confidence: 'ai',
            extractedSummary: ai.extractedSummary || localIntent.extractedSummary,
          };
        }
      }
    } catch {
      // Fallback already populated in finalIntent
    }

    const nextZoneId = finalIntent.currentZoneId ?? activeGroup.currentZoneId;
    const matchingCurrentShow = finalIntent.stayUntilShowEnd
      ? state.shows.find((s) => s.stageZoneId === nextZoneId)
      : undefined;

    const updatedGroup: FanGroup = {
      ...activeGroup,
      size: finalIntent.groupSize ?? activeGroup.size,
      currentZoneId: nextZoneId,
      stayUntilShowId: matchingCurrentShow?.id,
      freeFromMinutes: matchingCurrentShow
        ? matchingCurrentShow.endMinutes + matchingCurrentShow.delayMinutes
        : (finalIntent.freeFromMinutes ?? activeGroup.freeFromMinutes),
      nextShowId:
        finalIntent.nextShowId !== undefined ? finalIntent.nextShowId : activeGroup.nextShowId,
      arrivalBufferMinutes:
        finalIntent.arrivalBufferMinutes ?? activeGroup.arrivalBufferMinutes,
      preferredCategory: finalIntent.preferredCategory ?? 'all',
      flexibleForEarlierMove:
        finalIntent.flexibleForEarlierMove ?? activeGroup.flexibleForEarlierMove,
    };

    updateGroupPlan(updatedGroup);
    setSelectedMapZoneId(undefined);
    setAiStatus({
      loading: false,
      summary: finalIntent.extractedSummary,
      source: finalIntent.confidence,
    });
  };

  const handleCreateGroup = (event: FormEvent) => {
    event.preventDefault();
    if (!newGroupName.trim()) return;
    createNewGroup(newGroupName, newGroupName, newGroupSize);
    setNewGroupName('');
    setShowNewGroupForm(false);
  };

  const departureMin = getEffectiveGroupDeparture(state, activeGroup);

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
      {/* Urgent Live Offer Banner if this group has a pending redistribution offer */}
      <AnimatePresence>
        {pendingOffersForActive.length > 0 ? (
          <motion.div
            initial={{ opacity: 0, y: -10, scale: 0.99 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8 }}
            transition={SPRING}
            className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-accent bg-ink px-4 py-3.5 text-white shadow-md"
          >
            <div className="flex items-center gap-3">
              <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent text-white">
                <Bell className="h-4 w-4" strokeWidth={2} />
              </span>
              <div>
                <p className="text-sm font-semibold">
                  Ofertă live de loc disponibilă pentru {activeGroup.name}
                </p>
                <p className="text-xs text-white/75">
                  Rezervarea existentă este protejată până confirmă ambele grupuri.
                </p>
              </div>
            </div>
            <Button size="sm" onClick={() => onNavigate('/fan/pass')}>
              Vezi oferta și confirmă
              <ArrowRight className="h-3.5 w-3.5" strokeWidth={2} />
            </Button>
          </motion.div>
        ) : null}
      </AnimatePresence>

      {/* Group Identity Switcher */}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-[-0.025em] text-ink">
            Planificator între concerte
          </h1>
          <p className="mt-0.5 text-sm text-ink-secondary">
            Scrie planul găștii în română sau ajustează direct filtrele; timpii de mers și cozile se
            calculează live.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-border bg-surface p-1 shadow-sm">
          {state.groups.map((grp) => {
            const active = grp.id === activeGroup.id;
            const hasOffer = state.offers.some(
              (o) =>
                o.status === 'pending' &&
                (o.standbyGroupId === grp.id || o.moverGroupId === grp.id),
            );
            return (
              <button
                key={grp.id}
                type="button"
                onClick={() => {
                  setActiveGroupId(grp.id);
                  setSelectedOptionId(null);
                }}
                className={cn(
                  'relative flex min-h-[36px] items-center gap-1.5 rounded-lg px-3 text-xs font-medium cursor-pointer transition-colors',
                  active ? 'text-white' : 'text-ink-secondary hover:text-ink',
                )}
              >
                {active ? (
                  <motion.span
                    layoutId="fan-group-pill"
                    transition={SPRING}
                    className="absolute inset-0 rounded-lg bg-ink"
                  />
                ) : null}
                <span className="relative z-10 flex items-center gap-1.5">
                  <span>{grp.name}</span>
                  <span
                    className={cn(
                      'font-mono text-[11px] tabular-nums',
                      active ? 'text-white/75' : 'text-ink-muted',
                    )}
                  >
                    ({grp.size})
                  </span>
                  {hasOffer ? (
                    <span className="h-2 w-2 rounded-full bg-accent" aria-label="Has pending offer" />
                  ) : null}
                </span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setShowNewGroupForm((v) => !v)}
            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-accent hover:bg-accent-soft cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" strokeWidth={2} />
            <span>Gașcă nouă</span>
          </button>
        </div>
      </div>

      {/* Inline New Group Creator */}
      <AnimatePresence>
        {showNewGroupForm ? (
          <motion.form
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={SPRING}
            onSubmit={handleCreateGroup}
            className="mb-6 overflow-hidden"
          >
            <div className="flex flex-wrap items-end gap-3 rounded-xl border border-border bg-surface p-4 shadow-sm">
              <div className="flex min-w-[200px] flex-1 flex-col gap-1">
                <label htmlFor="new-group-name" className="text-xs font-medium text-ink">
                  Numele găștii
                </label>
                <input
                  id="new-group-name"
                  value={newGroupName}
                  onChange={(e) => setNewGroupName(e.target.value)}
                  placeholder="ex. Gașca Alex"
                  className="h-10 rounded-md border border-border-strong bg-surface px-3 text-sm text-ink focus:border-accent focus:outline-none"
                />
              </div>
              <div className="flex w-28 flex-col gap-1">
                <label htmlFor="new-group-size" className="text-xs font-medium text-ink">
                  Persoane
                </label>
                <input
                  id="new-group-size"
                  type="number"
                  min={1}
                  max={8}
                  value={newGroupSize}
                  onChange={(e) => setNewGroupSize(Number(e.target.value))}
                  className="h-10 rounded-md border border-border-strong bg-surface px-3 font-mono text-sm tabular-nums text-ink focus:border-accent focus:outline-none"
                />
              </div>
              <Button type="submit">Creează grupul</Button>
            </div>
          </motion.form>
        ) : null}
      </AnimatePresence>

      {/* Top Grid: Left AI Composer & Editable Plan | Right 3D Interactive Festival Map */}
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="flex flex-col gap-4 lg:col-span-5">
          {/* Natural Language AI Input Card */}
          <Card>
            <CardContent className="flex flex-col gap-3.5 p-5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="ro-itinerary-input"
                  className="text-sm font-semibold tracking-[-0.01em] text-ink"
                >
                  Spune-i lui SetRoute planul vostru
                </label>
                {aiStatus.source ? (
                  <Badge tone="accent" className="font-mono text-[11px]">
                    {aiStatus.source === 'ai' ? 'AI Gemini' : 'Parser Instant'}
                  </Badge>
                ) : null}
              </div>

              <textarea
                id="ro-itinerary-input"
                rows={3}
                value={promptText}
                onChange={(e) => setPromptText(e.target.value)}
                placeholder="Ex: Suntem patru, stăm până la final la Side Stage și vrem să ajungem la Main cu 15 min înainte de 20:30..."
                className="w-full resize-none rounded-lg border border-border-strong bg-canvas p-3 text-sm leading-relaxed text-ink placeholder:text-ink-muted focus:border-accent focus:bg-surface focus:outline-none focus:ring-2 focus:ring-accent/20"
              />

              <div className="flex flex-wrap gap-1.5">
                {SAMPLE_PROMPTS.map((sample) => (
                  <button
                    key={sample.label}
                    type="button"
                    onClick={() => {
                      setPromptText(sample.text);
                      void applyExtractedPlan(sample.text);
                    }}
                    className="rounded-md border border-border bg-surface-subtle px-2.5 py-1 text-[11px] font-medium text-ink-secondary transition-colors hover:border-accent-border hover:bg-accent-soft hover:text-accent cursor-pointer"
                  >
                    {sample.label.trim()}
                  </button>
                ))}
              </div>

              <div className="flex items-center justify-between gap-3 pt-1">
                <p className="min-w-0 truncate text-xs text-ink-secondary">
                  {aiStatus.summary || 'Câmpurile extrase pot fi corectate manual mai jos.'}
                </p>
                <Button
                  size="sm"
                  disabled={aiStatus.loading}
                  onClick={() => void applyExtractedPlan(promptText)}
                >
                  <Sparkles className="h-3.5 w-3.5" strokeWidth={1.85} />
                  {aiStatus.loading ? 'Se extrage...' : 'Extrage planul'}
                </Button>
              </div>
            </CardContent>
          </Card>

          {/* Editable Structured Fields Card */}
          <Card>
            <CardContent className="flex flex-col gap-4 p-5">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold tracking-[-0.01em] text-ink">
                  Parametri verificați pentru {activeGroup.name}
                </h2>
                <span className="font-mono text-xs tabular-nums text-ink-muted">
                  Plecare {formatHHMM(departureMin)}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3">
                {/* Group Size */}
                <div className="flex flex-col gap-1">
                  <span className="text-xs font-medium text-ink-secondary">Mărime grup</span>
                  <div className="flex h-10 items-center justify-between rounded-md border border-border-strong bg-surface px-2">
                    <button
                      type="button"
                      aria-label="Decrease group size"
                      onClick={() =>
                        updateGroupPlan({
                          ...activeGroup,
                          size: Math.max(1, activeGroup.size - 1),
                        })
                      }
                      className="h-7 w-7 rounded text-sm font-semibold text-ink-secondary hover:bg-surface-subtle cursor-pointer"
                    >
                      −
                    </button>
                    <span className="inline-flex items-center gap-1 font-mono text-sm font-semibold tabular-nums text-ink">
                      <Users className="h-3.5 w-3.5 text-ink-muted" strokeWidth={1.75} />
                      {activeGroup.size}
                    </span>
                    <button
                      type="button"
                      aria-label="Increase group size"
                      onClick={() =>
                        updateGroupPlan({
                          ...activeGroup,
                          size: Math.min(8, activeGroup.size + 1),
                        })
                      }
                      className="h-7 w-7 rounded text-sm font-semibold text-ink-secondary hover:bg-surface-subtle cursor-pointer"
                    >
                      +
                    </button>
                  </div>
                </div>

                {/* Preferred Category */}
                <div className="flex flex-col gap-1">
                  <label htmlFor="cat-select" className="text-xs font-medium text-ink-secondary">
                    Ce căutați
                  </label>
                  <select
                    id="cat-select"
                    value={activeGroup.preferredCategory}
                    onChange={(e) =>
                      updateGroupPlan({
                        ...activeGroup,
                        preferredCategory: e.target.value as FanGroup['preferredCategory'],
                      })
                    }
                    className="h-10 rounded-md border border-border-strong bg-surface px-2.5 text-sm text-ink focus:border-accent focus:outline-none"
                  >
                    <option value="all">Toate (Standuri & Restaurante)</option>
                    <option value="booth">Standuri Video Sponsor</option>
                    <option value="restaurant">Restaurante & Terase</option>
                    <option value="attraction">Atracții & Roata 40m</option>
                  </select>
                </div>

                {/* Current Location */}
                <div className="flex flex-col gap-1">
                  <label htmlFor="zone-select" className="text-xs font-medium text-ink-secondary">
                    Unde sunteți acum
                  </label>
                  <select
                    id="zone-select"
                    value={activeGroup.currentZoneId}
                    onChange={(e) => {
                      const zId = e.target.value;
                      const stageShow = state.shows.find((s) => s.stageZoneId === zId);
                      updateGroupPlan({
                        ...activeGroup,
                        currentZoneId: zId,
                        stayUntilShowId: stageShow ? activeGroup.stayUntilShowId : undefined,
                      });
                    }}
                    className="h-10 rounded-md border border-border-strong bg-surface px-2.5 text-sm text-ink focus:border-accent focus:outline-none"
                  >
                    {state.zones.map((z) => (
                      <option key={z.id} value={z.id}>
                        {z.shortName}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Available From Time */}
                <div className="flex flex-col gap-1">
                  <label htmlFor="free-time" className="text-xs font-medium text-ink-secondary">
                    Liberi de la ora
                  </label>
                  <input
                    id="free-time"
                    type="time"
                    value={formatHHMM(departureMin)}
                    onChange={(e) =>
                      updateGroupPlan({
                        ...activeGroup,
                        stayUntilShowId: undefined,
                        freeFromMinutes: parseHHMM(e.target.value),
                      })
                    }
                    className="h-10 rounded-md border border-border-strong bg-surface px-2.5 font-mono text-sm tabular-nums text-ink focus:border-accent focus:outline-none"
                  />
                </div>

                {/* Next Concert Target */}
                <div className="flex flex-col gap-1">
                  <label htmlFor="next-show" className="text-xs font-medium text-ink-secondary">
                    Următorul concert
                  </label>
                  <select
                    id="next-show"
                    value={activeGroup.nextShowId ?? ''}
                    onChange={(e) =>
                      updateGroupPlan({
                        ...activeGroup,
                        nextShowId: e.target.value || undefined,
                      })
                    }
                    className="h-10 rounded-md border border-border-strong bg-surface px-2.5 text-sm text-ink focus:border-accent focus:outline-none"
                  >
                    <option value="">Fără concert obligatoriu</option>
                    {state.shows.map((s) => (
                      <option key={s.id} value={s.id}>
                        {formatHHMM(s.startMinutes + s.delayMinutes)} · {s.artist}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Buffer Before Next Concert */}
                <div className="flex flex-col gap-1">
                  <label htmlFor="buffer-select" className="text-xs font-medium text-ink-secondary">
                    Rezervă înainte de show
                  </label>
                  <select
                    id="buffer-select"
                    value={activeGroup.arrivalBufferMinutes}
                    onChange={(e) =>
                      updateGroupPlan({
                        ...activeGroup,
                        arrivalBufferMinutes: Number(e.target.value),
                      })
                    }
                    className="h-10 rounded-md border border-border-strong bg-surface px-2.5 font-mono text-sm tabular-nums text-ink focus:border-accent focus:outline-none"
                  >
                    <option value={5}>5 min înainte</option>
                    <option value={10}>10 min înainte</option>
                    <option value={15}>15 min înainte</option>
                    <option value={25}>25 min înainte</option>
                  </select>
                </div>
              </div>

              <label className="flex items-center justify-between gap-3 rounded-lg border border-border bg-canvas px-3 py-2.5 cursor-pointer">
                <span className="text-xs font-medium text-ink">
                  Deschiși la mutare voluntară mai devreme dacă ajută altă gașcă
                </span>
                <input
                  type="checkbox"
                  checked={activeGroup.flexibleForEarlierMove}
                  onChange={(e) =>
                    updateGroupPlan({
                      ...activeGroup,
                      flexibleForEarlierMove: e.target.checked,
                    })
                  }
                  className="h-4 w-4 accent-accent cursor-pointer"
                />
              </label>
            </CardContent>
          </Card>
        </div>

        {/* Right 7 Cols: Interactive 3D Festival Map */}
        <div className="flex flex-col gap-3 lg:col-span-7">
          <FestivalMap3D
            state={state}
            currentGroupZoneId={activeGroup.currentZoneId}
            selectedZoneId={
              selectedMapZoneId ??
              (focusedOption
                ? state.venues.find((v) => v.id === focusedOption.venueId)?.zoneId
                : undefined)
            }
            routePreview={routePreview}
            onSelectZone={(zoneId) => {
              setSelectedMapZoneId(zoneId);
              const matchingOpt = evaluatedOptions.find((o) => {
                const v = state.venues.find((ven) => ven.id === o.venueId);
                return v?.zoneId === zoneId;
              });
              if (matchingOpt) {
                setSelectedOptionId(matchingOpt.id);
              }
            }}
          />
        </div>
      </div>

      {/* Evaluated Options Section */}
      <div className="mt-8 grid gap-6 lg:grid-cols-12">
        {/* Compatible & Bookable OR Full-Standby */}
        <div className="flex flex-col gap-4 lg:col-span-7">
          <div className="flex items-baseline justify-between">
            <h2 className="text-lg font-semibold tracking-[-0.02em] text-ink">
              Variante unde încăpeți toți {activeGroup.size} și ajungeți la timp
            </h2>
            <span className="font-mono text-xs tabular-nums text-ink-muted">
              {bookableOptions.length} libere · {fullButCompatibleOptions.length} pline
            </span>
          </div>

          {bookableOptions.length === 0 && fullButCompatibleOptions.length === 0 ? (
            <Card>
              <CardContent className="p-6 text-sm text-ink-secondary">
                Nicio sesiune sau masă nu vă încadrează în orarul selectat pentru {activeGroup.size}{' '}
                persoane. Verifică explicațiile din coloana alăturată sau lărgește filtrul pe „Toate”.
              </CardContent>
            </Card>
          ) : null}

          {bookableOptions.map((opt) => (
            <OptionTimelineCard
              key={opt.id}
              option={opt}
              groupSize={activeGroup.size}
              selected={focusedOption?.id === opt.id}
              alreadyOnStandby={false}
              onFocus={() => {
                setSelectedOptionId(opt.id);
                setSelectedMapZoneId(undefined);
              }}
              onPrimaryAction={() => {
                bookOption(activeGroup.id, opt.id);
                onNavigate('/fan/pass');
              }}
            />
          ))}

          {fullButCompatibleOptions.map((opt) => {
            const venue = state.venues.find((v) => v.id === opt.venueId);
            const alreadyWaiting = activeStandbyForGroup.some(
              (r) =>
                r.targetVenueId === opt.venueId ||
                (Boolean(r.pairGroup) && r.pairGroup === venue?.pairGroup),
            );
            return (
              <OptionTimelineCard
                key={opt.id}
                option={opt}
                groupSize={activeGroup.size}
                selected={focusedOption?.id === opt.id}
                alreadyOnStandby={alreadyWaiting}
                onFocus={() => {
                  setSelectedOptionId(opt.id);
                  setSelectedMapZoneId(undefined);
                }}
                onPrimaryAction={() => {
                  joinStandby(activeGroup.id, opt.venueId);
                  onNavigate('/fan/pass');
                }}
              />
            );
          })}
        </div>

        {/* Transparent Excluded Options Column ("Show why only East works") */}
        <div className="flex flex-col gap-3 lg:col-span-5">
          <div className="flex items-baseline justify-between">
            <h2 className="text-lg font-semibold tracking-[-0.02em] text-ink">
              Excluse pentru siguranța orarului
            </h2>
            <span className="font-mono text-xs tabular-nums text-ink-muted">
              {incompatibleOptions.length} verificate
            </span>
          </div>

          {incompatibleOptions.length === 0 ? (
            <Card>
              <CardContent className="p-5 text-xs text-ink-secondary">
                Toate locațiile din categoria selectată se încadrează în timp.
              </CardContent>
            </Card>
          ) : (
            <div className="divide-y divide-border rounded-xl border border-border bg-surface shadow-sm">
              {incompatibleOptions.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setSelectedOptionId(opt.id);
                    setSelectedMapZoneId(undefined);
                  }}
                  className={cn(
                    'flex w-full flex-col gap-1.5 p-4 text-left transition-colors hover:bg-surface-subtle/70 cursor-pointer',
                    focusedOption?.id === opt.id ? 'bg-surface-subtle/90' : '',
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-ink">{opt.venueName}</span>
                    <Badge tone="danger">Exclus</Badge>
                  </div>
                  <p className="flex items-start gap-1.5 text-xs leading-relaxed text-ink-secondary">
                    <AlertCircle
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 text-danger"
                      strokeWidth={1.85}
                    />
                    <span>{opt.reasons[0]}</span>
                  </p>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function OptionTimelineCard({
  option,
  groupSize,
  selected,
  alreadyOnStandby,
  onFocus,
  onPrimaryAction,
}: {
  option: EvaluatedOption;
  groupSize: number;
  selected: boolean;
  alreadyOnStandby: boolean;
  onFocus: () => void;
  onPrimaryAction: () => void;
}) {
  const isBookable = option.availability === 'bookable-now';

  return (
    <motion.div layout transition={SPRING}>
      <Card
        onClick={onFocus}
        className={cn(
          'cursor-pointer transition-[border-color,box-shadow] duration-150',
          selected ? 'border-accent ring-2 ring-accent/15' : 'hover:border-border-strong',
        )}
      >
        <CardContent className="flex flex-col gap-4 p-5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base font-semibold tracking-[-0.015em] text-ink">
                  {option.venueName}
                </h3>
                {isBookable ? (
                  <Badge tone="success">
                    {option.remainingCapacity} locuri libere
                  </Badge>
                ) : (
                  <Badge tone="warning">
                    Plin ({option.remainingCapacity}/{option.totalCapacity}) · Orar OK
                  </Badge>
                )}
              </div>
              <p className="mt-1 text-xs text-ink-secondary">{option.summaryLine}</p>
            </div>

            {option.marginMinutes !== undefined ? (
              <span className="rounded-md bg-accent-soft px-2.5 py-1 font-mono text-xs font-semibold tabular-nums text-accent">
                +{option.marginMinutes}m rezervă concert
              </span>
            ) : null}
          </div>

          {/* Step-by-step Route Timeline Strip */}
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-canvas px-3 py-2.5 font-mono text-xs tabular-nums text-ink-secondary">
            <span className="inline-flex items-center gap-1 text-ink font-medium">
              <Clock className="h-3.5 w-3.5 text-ink-muted" strokeWidth={1.75} />
              {formatHHMM(option.departureMinutes)} plecare
            </span>
            <span>→</span>
            <span className="inline-flex items-center gap-1">
              <Footprints className="h-3.5 w-3.5 text-accent" strokeWidth={1.75} />
              {option.walkToVenueMinutes}m mers
            </span>
            {option.queueWaitMinutes > 0 ? (
              <>
                <span>→</span>
                <span className="text-warning">{option.queueWaitMinutes}m coadă</span>
              </>
            ) : null}
            <span>→</span>
            <span className="font-semibold text-ink">
              {formatHHMM(option.activityStartMinutes)}–{formatHHMM(option.activityEndMinutes)}
            </span>
            {option.arrivalAtNextStageMinutes !== undefined ? (
              <>
                <span>→</span>
                <span>
                  +{option.walkToNextStageMinutes}m ={' '}
                  <strong className="text-success">
                    {formatHHMM(option.arrivalAtNextStageMinutes)} la scenă
                  </strong>
                </span>
              </>
            ) : null}
          </div>

          <div className="flex items-center justify-between gap-3">
            <span className="text-xs text-ink-muted">
              {option.mode === 'slot'
                ? `Check-in până la ${formatHHMM(option.cutoffMinutes)}`
                : 'Masă / acces cu coadă monitorizată live'}
            </span>

            {isBookable ? (
              <Button
                size="md"
                onClick={(ev) => {
                  ev.stopPropagation();
                  onPrimaryAction();
                }}
              >
                <CheckCircle2 className="h-4 w-4" strokeWidth={1.85} />
                Rezervă pentru toți {groupSize}
              </Button>
            ) : alreadyOnStandby ? (
              <Button
                variant="secondary"
                size="md"
                onClick={(ev) => {
                  ev.stopPropagation();
                  onPrimaryAction();
                }}
              >
                În Standby · Vezi statusul
              </Button>
            ) : (
              <Button
                variant="secondary"
                size="md"
                onClick={(ev) => {
                  ev.stopPropagation();
                  onPrimaryAction();
                }}
              >
                <Bell className="h-4 w-4 text-accent" strokeWidth={1.85} />
                Anunță-mă când încăpem toți {groupSize}
              </Button>
            )}
          </div>
        </CardContent>
      </Card>
    </motion.div>
  );
}
