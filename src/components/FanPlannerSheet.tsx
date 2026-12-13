import { ChoicePanel, type Guide } from './NowPlan';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Send, Sparkles, X } from 'lucide-react';
import type { AgentUiDirectives } from '@/core/agent/agentTools';
import type { AgentTranscriptTurn } from '@/core/agent/geminiFestivalAgent';
import {
  confirmReroute,
  computeQueueRerouteAlerts,
  type QueueRerouteAlert,
} from '@/components/FanQuickNotificationsAndPasses';
import {
  sendFestivalAgentTurn,
  sendFestivalCommand,
  useFestivalStore,
  type ClientAgentTurnResult,
} from '@/hooks/useFestivalStore';
import {
  IconBell,
  IconCheck,
  IconPin,
  IconRefresh,
  IconTicket,
  LiveBeacon,
} from '@/components/brand/RoadIcons';
import { useBrandMotion } from '@/design/motion';
import { cn } from '@/lib/cn';

export interface ChatMessageAction {
  kind: 'VIEW_MAP' | 'OPEN_PASSES' | 'VIEW_SCHEDULE';
  label: string;
  directives: AgentUiDirectives;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  actions?: ChatMessageAction[];
}

export const WELCOME_CHAT_MESSAGE: ChatMessage = {
  id: 'welcome',
  role: 'assistant',
  text: 'Unde sunteți și ce ați vrea să faceți până la următorul concert? Spune-mi câți sunteți ca să verific locurile disponibile.',
};

const DEFAULT_CREW_MESSAGES: readonly ChatMessage[] = [WELCOME_CHAT_MESSAGE];

function renderInlineCodeTokens(segment: string, keyPrefix: string): React.ReactNode {
  const codeParts = segment.split(/(`[^`\n]+`)/g);
  if (codeParts.length <= 1) return segment;
  return codeParts.map((cp, i) => {
    if (cp.startsWith('`') && cp.endsWith('`') && cp.length > 2) {
      return (
        <code
          key={`${keyPrefix}-c-${i}`}
          className="rounded-[5px] border border-current/25 bg-ink/10 px-1 py-0.5 font-mono text-[0.92em] font-bold"
        >
          {cp.slice(1, -1)}
        </code>
      );
    }
    return cp;
  });
}

export function renderFormattedChatText(text: string): React.ReactNode {
  const normalizedMarkdown = text
    .replace(/^[ \t]*-{3,}[ \t]*$/gm, '')
    .replace(/^[ \t]*#{1,4}[ \t]+(.+)$/gm, (_m, heading: string) =>
      heading.startsWith('**') && heading.endsWith('**') ? heading : `**${heading.trim()}**`,
    )
    .replace(/\n{3,}/g, '\n\n')
    .replace(/^[ \t]*[-*][ \t]+/gm, '• ');
  const parts = normalizedMarkdown.split(/(\*\*[^*\n]+\*\*|`[^`\n]+`|\*[^*\s][^*\n]*[^*\s]\*)/g);
  if (parts.length <= 1) return normalizedMarkdown;
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-extrabold">
          {renderInlineCodeTokens(part.slice(2, -2), `b-${idx}`)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code
          key={idx}
          className="rounded-[5px] border border-current/25 bg-ink/10 px-1 py-0.5 font-mono text-[0.92em] font-bold"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return (
        <em key={idx} className="italic">
          {renderInlineCodeTokens(part.slice(1, -1), `i-${idx}`)}
        </em>
      );
    }
    return part;
  });
}

export function appendCrewScopedMessage(
  historyByCrewId: Record<string, ChatMessage[]>,
  targetCrewId: string,
  message: ChatMessage,
): Record<string, ChatMessage[]> {
  const existing = historyByCrewId[targetCrewId] ?? DEFAULT_CREW_MESSAGES;
  return {
    ...historyByCrewId,
    [targetCrewId]: [...existing, message],
  };
}

export function extractRecentTranscriptForTurn(
  historyByCrewId: Record<string, ChatMessage[]>,
  targetCrewId: string,
  maxMessages = 6,
): AgentTranscriptTurn[] {
  const existing = historyByCrewId[targetCrewId] ?? [];
  return existing
    .filter((m) => m.id !== WELCOME_CHAT_MESSAGE.id && !m.id.startsWith('err_'))
    .slice(-maxMessages)
    .map((m) => ({
      role: m.role,
      text: m.text.trim().slice(0, 600),
    }))
    .filter((m) => m.text.length > 0);
}

export function deriveAssistantReplyActions(
  turn: Pick<ClientAgentTurnResult, 'toolCallsExecuted' | 'uiDirectives' | 'snapshot'>,
  targetCrewId: string,
): ChatMessageAction[] {
  const actions: ChatMessageAction[] = [];
  const okToolNames = new Set(turn.toolCallsExecuted.filter((t) => t.ok).map((t) => t.name));

  const explicitTab = turn.uiDirectives?.activeTab;
  const hasVenueFocus = (turn.uiDirectives?.focusVenueIds?.length ?? 0) > 0;
  const hasNonMapTabDirective =
    !hasVenueFocus && (explicitTab === 'schedule' || explicitTab === 'select');

  const hasMapDirective =
    !hasNonMapTabDirective &&
    (explicitTab === 'map' ||
      hasVenueFocus ||
      okToolNames.has('create_queue_route') ||
      okToolNames.has('book_session_or_join_standby') ||
      okToolNames.has('focus_map_route'));

  if (hasMapDirective) {
    actions.push({
      kind: 'VIEW_MAP',
      label: 'Vezi traseul pe hartă',
      directives: {
        activeTab: 'map',
        focusVenueIds: turn.uiDirectives?.focusVenueIds,
        highlightSessionId: turn.uiDirectives?.highlightSessionId,
      },
    });
  } else if (hasNonMapTabDirective) {
    actions.push({
      kind: 'VIEW_SCHEDULE',
      label: explicitTab === 'select' ? 'Vezi lineup-ul' : 'Vezi programul',
      directives: {
        activeTab: explicitTab,
      },
    });
  }

  const touchedPassOrStandby =
    okToolNames.has('book_session_or_join_standby') ||
    okToolNames.has('create_queue_route') ||
    okToolNames.has('respond_to_swap_offer') ||
    (okToolNames.has('manage_active_passes') && hasMapDirective);

  if (touchedPassOrStandby && turn.snapshot) {
    const hasActivePass =
      Object.values(turn.snapshot.bookings).some(
        (b) => b.crewId === targetCrewId && (b.status === 'CONFIRMED' || b.status === 'CHECKED_IN'),
      ) ||
      Object.values(turn.snapshot.flowPasses).some(
        (fp) => fp.crewId === targetCrewId && fp.status === 'ACTIVE',
      );

    const hasActiveStandby = Object.values(turn.snapshot.standbyRequests).some(
      (r) => r.crewId === targetCrewId && (r.status === 'WAITING' || r.status === 'OFFER_PENDING'),
    );

    if (hasActivePass) {
      actions.push({
        kind: 'OPEN_PASSES',
        label: 'Deschide biletul',
        directives: { openPassesDrawer: true },
      });
    } else if (hasActiveStandby) {
      actions.push({
        kind: 'OPEN_PASSES',
        label: 'Vezi așteptarea',
        directives: { openPassesDrawer: true },
      });
    }
  }

  return actions;
}

const QUICK_SUGGESTIONS = [
  'Suntem 4 la Side Stage până la 19:30, vrem Video Booth și apoi Travis Wave pe Main Stage cu 15 min înainte',
  'Vrem mâncare rapidă și toaletă înainte de următorul concert',
  'Suntem 5 prieteni — ce activitate putem rezerva toți împreună?',
] as const;

export interface FanPlannerSheetProps {
  guide?: Guide;
  crewId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onUiDirectives: (directives: AgentUiDirectives) => void;
}

export function FanPlannerSheet({
  guide,
  crewId,
  open,
  onOpenChange,
  onUiDirectives,
}: FanPlannerSheetProps) {
  const motionKit = useBrandMotion();
  const { snapshot, myCrew, myFlowPasses, myPendingEscrows } = useFestivalStore(crewId);

  const [input, setInput] = useState('');
  const [sendingByCrewId, setSendingByCrewId] = useState<Record<string, boolean>>({});
  const [messagesByCrewId, setMessagesByCrewId] = useState<Record<string, ChatMessage[]>>({});
  const [lastModelByCrewId, setLastModelByCrewId] = useState<Record<string, string>>({});
  const [dismissedReroutesByCrewId, setDismissedReroutesByCrewId] = useState<Record<string, string[]>>(
    {},
  );
  const [offerBusyId, setOfferBusyId] = useState<string | null>(null);
  const [sheetOfferFeedback, setSheetOfferFeedback] = useState<string | null>(null);

  const messages = messagesByCrewId[crewId] ?? DEFAULT_CREW_MESSAGES;
  const sending = Boolean(sendingByCrewId[crewId]);
  const dismissedReroutes = dismissedReroutesByCrewId[crewId] ?? [];
  const queueReroutes = useMemo(
    () =>
      computeQueueRerouteAlerts(myFlowPasses, snapshot.venues, snapshot).filter(
        (a) => !dismissedReroutes.includes(`${a.flowPassId}:${a.newVenue.id}`),
      ),
    [myFlowPasses, snapshot, dismissedReroutes],
  );
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const latestCrewIdRef = useRef(crewId);
  latestCrewIdRef.current = crewId;

  useEffect(() => {
    setInput('');
    setSheetOfferFeedback(null);
  }, [crewId]);

  useEffect(() => {
    if (!sheetOfferFeedback) return;
    const t = window.setTimeout(() => setSheetOfferFeedback(null), 5000);
    return () => window.clearTimeout(t);
  }, [sheetOfferFeedback]);

  useEffect(() => {
    if (open) {
      scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onOpenChange(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onOpenChange]);

  const handleSheetOfferDecision = async (escrowId: string, decision: 'ACCEPT' | 'DECLINE') => {
    if (offerBusyId) return;
    const targetCrewId = crewId;
    setOfferBusyId(escrowId);
    try {
      const res = await sendFestivalCommand({
        type: 'RESPOND_ESCROW',
        escrowId,
        crewId: targetCrewId,
        decision,
      });
      if (res.ok) {
        setSheetOfferFeedback(res.messageRo);
      }
    } catch (err) {
      setSheetOfferFeedback(err instanceof Error ? err.message : 'Nu s-a putut salva răspunsul.');
    } finally {
      setOfferBusyId(null);
    }
  };

  const handleSheetQueueReroute = async (alert: QueueRerouteAlert) => {
    if (offerBusyId) return;
    const targetCrewId = crewId;
    setOfferBusyId(`rr:${alert.flowPassId}`);
    try {
      const res = await confirmReroute(alert, targetCrewId);
      if (res.ok && targetCrewId === latestCrewIdRef.current) {
        setSheetOfferFeedback(`Traseu actualizat pe ${alert.newVenue.name}!`);
      }
    } catch (err) {
      if (targetCrewId === latestCrewIdRef.current) {
        setSheetOfferFeedback(err instanceof Error ? err.message : 'Nu s-a putut schimba oprirea.');
      }
    } finally {
      setOfferBusyId(null);
    }
  };

  const submitPrompt = async (promptText: string) => {
    const trimmed = promptText.trim();
    const targetCrewId = crewId;
    if (!trimmed || guide?.pending || sendingByCrewId[targetCrewId]) return;

    const priorHistory = extractRecentTranscriptForTurn(messagesByCrewId, targetCrewId);
    const userMsg: ChatMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      text: trimmed,
    };
    setMessagesByCrewId((prev) => appendCrewScopedMessage(prev, targetCrewId, userMsg));
    setInput('');
    setSendingByCrewId((prev) => ({ ...prev, [targetCrewId]: true }));
    if (!open) onOpenChange(true);

    try {
      const turn = await sendFestivalAgentTurn({
        crewId: targetCrewId,
        message: trimmed,
        recentMessages: priorHistory,
      });
      const actions = deriveAssistantReplyActions(turn, targetCrewId);
      setLastModelByCrewId((prev) => ({ ...prev, [targetCrewId]: turn.modelUsed }));
      if (guide?.asked) {
        guide.reset();
      }
      setMessagesByCrewId((prev) =>
        appendCrewScopedMessage(prev, targetCrewId, {
          id: 'a_' + Date.now(),
          role: 'assistant',
          text: turn.replyText,
          actions: actions.length > 0 ? actions : undefined,
        }),
      );
    } catch (err) {
      setMessagesByCrewId((prev) =>
        appendCrewScopedMessage(prev, targetCrewId, {
          id: `err_${Date.now()}`,
          role: 'assistant',
          text:
            err instanceof Error ? err.message : 'Nu am putut procesa cererea acum. Încearcă din nou.',
        }),
      );
    } finally {
      setSendingByCrewId((prev) => ({ ...prev, [targetCrewId]: false }));
    }
  };

  return (
    <>
      {/* Expandable Conversational Planner Sheet */}
      <AnimatePresence>
        {open ? (
          <motion.div
            key="fan-planner-sheet-backdrop"
            role="dialog"
            aria-modal="true"
            aria-labelledby="fan-planner-sheet-title"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-end justify-center bg-ink/55 p-2.5 backdrop-blur-[2px] sm:items-center"
            onClick={(e) => {
              if (e.target === e.currentTarget) onOpenChange(false);
            }}
          >
            <motion.div
              initial={motionKit.reduced ? { opacity: 0 } : { y: 40, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={motionKit.reduced ? { opacity: 0 } : { y: 30, opacity: 0 }}
              className="sticker flex max-h-[85dvh] w-full max-w-md flex-col overflow-hidden bg-paper text-ink md:max-w-lg"
            >
              {/* Header */}
              <div className="flex items-center justify-between gap-3 border-b-2 border-ink bg-paper-dim px-4 py-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-2 border-ink bg-arrow text-ink">
                    <Sparkles className="h-4 w-4" strokeWidth={2.5} />
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <h2
                        id="fan-planner-sheet-title"
                        className="text-[16px] leading-tight font-extrabold"
                      >
                        Plan rapid
                      </h2>
                      {myCrew?.joinCode ? (
                        <span className="rounded-[6px] border border-ink bg-paper px-1.5 py-0.5 font-mono text-[10.5px] font-extrabold text-pink-deep">
                          {myCrew.joinCode}
                        </span>
                      ) : null}
                    </div>
                    <p className="truncate text-[12px] font-semibold text-ink-2">
                      {(lastModelByCrewId[crewId]
                        ? lastModelByCrewId[crewId] !== 'deterministic-solver-fallback' &&
                          lastModelByCrewId[crewId] !== 'local'
                        : guide?.model
                          ? guide.model !== 'local'
                          : snapshot.opsConfig.geminiConfigured)
                        ? 'Traseu și rezervări pentru grup'
                        : 'Mod local · pentru grupul tău'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  aria-label="Închide planificatorul"
                  onClick={() => onOpenChange(false)}
                  className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border-2 border-ink bg-paper text-ink cursor-pointer active:scale-95"
                >
                  <X className="h-5 w-5" strokeWidth={2.75} />
                </button>
              </div>

              {/* Inline Pending Agree/Refuse Offer & Queue Reroute Banner so notifications are never hidden behind the modal backdrop */}
              {myPendingEscrows.length > 0 || queueReroutes.length > 0 || sheetOfferFeedback ? (
                <div className="space-y-2 border-b-2 border-ink bg-arrow-soft/65 px-4 py-2.5">
                  {myPendingEscrows.map((escrow) => {
                    const myHop = escrow.hops.find((h) => h.crewId === crewId);
                    if (!myHop) return null;
                    const alreadyAccepted = myHop.consent === 'ACCEPTED';
                    const isEarlierMove = myHop.role === 'RELOCATING_BOOKING';

                    return (
                      <div
                        key={escrow.id}
                        data-testid={`sheet-offer-banner-${escrow.id}`}
                        className="rounded-[12px] border-2 border-ink bg-paper p-3 text-ink"
                      >
                        <div className="flex items-start gap-2">
                          <span className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 border-ink bg-arrow text-ink">
                            <IconBell size={14} />
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="text-[13.5px] leading-snug font-extrabold">
                              {isEarlierMove
                                ? 'S-a eliberat un loc mai devreme!'
                                : 'S-a eliberat un loc pentru voi!'}
                            </p>
                            <p className="mt-0.5 text-[12.5px] leading-snug font-semibold text-ink-2">
                              <strong className="text-ink">
                                {myHop.toVenueName} · {myHop.toSessionStartHHMM}–{myHop.toSessionEndHHMM}
                              </strong>{' '}
                              ({myHop.partySize} pers.)
                            </p>
                          </div>
                        </div>

                        {alreadyAccepted ? (
                          <div className="mt-2 flex items-center gap-2 rounded-[8px] bg-arrow-soft px-2.5 py-2 text-[12px] font-extrabold text-ink">
                            <LiveBeacon live className="bg-arrow-deep" />
                            <span>Confirmat de tine · finalizăm locul…</span>
                          </div>
                        ) : (
                          <div className="mt-2.5 grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              data-testid={`sheet-accept-offer-btn-${escrow.id}`}
                              disabled={offerBusyId !== null}
                              onClick={() => void handleSheetOfferDecision(escrow.id, 'ACCEPT')}
                              className="road-sign sign-green inline-flex min-h-[42px] items-center justify-center gap-1.5 px-2.5 text-[13px] font-extrabold cursor-pointer active:scale-95 disabled:opacity-50"
                            >
                              <IconCheck size={15} />
                              <span>Acceptă</span>
                            </button>
                            <button
                              type="button"
                              data-testid={`sheet-decline-offer-btn-${escrow.id}`}
                              disabled={offerBusyId !== null}
                              onClick={() => void handleSheetOfferDecision(escrow.id, 'DECLINE')}
                              className="road-sign sign-paper inline-flex min-h-[42px] items-center justify-center px-2.5 text-[13px] font-extrabold cursor-pointer active:scale-95 disabled:opacity-50"
                            >
                              Refuză
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}

                  {queueReroutes.map((alert) => (
                    <div
                      key={`${alert.flowPassId}:${alert.newVenue.id}`}
                      data-testid={`sheet-reroute-banner-${alert.flowPassId}`}
                      className="rounded-[12px] border-2 border-ink bg-pink-soft p-3 text-ink"
                    >
                      <div className="flex items-start gap-2">
                        <span className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 border-ink bg-paper text-ink">
                          <IconRefresh size={14} />
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="text-[13.5px] leading-snug font-extrabold">
                            Coadă mare la {alert.oldVenue.name}
                          </p>
                          <p className="mt-0.5 text-[12.5px] leading-snug font-semibold text-ink-2">
                            Schimbi pe <strong className="text-ink">{alert.newVenue.name}</strong> și
                            câștigi ~{alert.minutesSaved} min?
                          </p>
                        </div>
                      </div>
                      <div className="mt-2.5 grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          data-testid={`sheet-accept-reroute-btn-${alert.flowPassId}`}
                          disabled={offerBusyId !== null}
                          onClick={() => void handleSheetQueueReroute(alert)}
                          className="road-sign sign-green inline-flex min-h-[42px] items-center justify-center px-2.5 text-[13px] font-extrabold cursor-pointer active:scale-95 disabled:opacity-50"
                        >
                          Schimbă rapid
                        </button>
                        <button
                          type="button"
                          data-testid={`sheet-decline-reroute-btn-${alert.flowPassId}`}
                          onClick={() =>
                            setDismissedReroutesByCrewId((prev) => ({
                              ...prev,
                              [crewId]: [
                                ...(prev[crewId] ?? []),
                                `${alert.flowPassId}:${alert.newVenue.id}`,
                              ],
                            }))
                          }
                          className="road-sign sign-paper inline-flex min-h-[42px] items-center justify-center px-2.5 text-[13px] font-extrabold cursor-pointer active:scale-95"
                        >
                          Păstrează
                        </button>
                      </div>
                    </div>
                  ))}

                  {sheetOfferFeedback ? (
                    <div
                      role="status"
                      className="flex items-center justify-between gap-2 rounded-[10px] border-2 border-ink bg-paper px-3 py-2 text-[12.5px] font-extrabold text-ink"
                    >
                      <span>{sheetOfferFeedback}</span>
                      <button
                        type="button"
                        onClick={() => {
                          setSheetOfferFeedback(null);
                          onOpenChange(false);
                          onUiDirectives({ openPassesDrawer: true });
                        }}
                        className="shrink-0 rounded-[7px] border border-ink bg-arrow px-2 py-1 text-[11.5px] font-extrabold text-ink cursor-pointer"
                      >
                        Bilete
                      </button>
                    </div>
                  ) : null}
                </div>
              ) : null}

              {/* Messages */}
              <div className="flex-1 space-y-3 overflow-y-auto px-4 py-3.5">
                {messages.map((m) => (
                  <div
                    key={m.id}
                    className={cn(
                      'max-w-[90%] rounded-[14px] border-2 border-ink px-3.5 py-2.5 text-[14px] leading-relaxed font-semibold',
                      m.role === 'user'
                        ? 'ml-auto bg-ultramarine text-paper'
                        : 'mr-auto bg-paper-dim text-ink',
                    )}
                  >
                    <p className="whitespace-pre-line">{renderFormattedChatText(m.text)}</p>
                    {m.role === 'assistant' && m.actions && m.actions.length > 0 ? (
                      <div className="mt-2.5 flex flex-wrap gap-2">
                        {m.actions.map((act) => (
                          <button
                            key={`${m.id}-${act.kind}`}
                            type="button"
                            data-testid={`reply-action-${act.kind.toLowerCase()}`}
                            onClick={() => {
                              onUiDirectives(act.directives);
                              onOpenChange(false);
                            }}
                            className={cn(
                              'road-sign inline-flex min-h-[40px] items-center gap-1.5 px-3 text-[12.5px] font-extrabold cursor-pointer active:scale-95',
                              act.kind === 'VIEW_MAP' ? 'sign-blue' : 'sign-green',
                            )}
                          >
                            {act.kind === 'VIEW_MAP' ? <IconPin size={14} /> : <IconTicket size={14} />}
                            <span>{act.label}</span>
                          </button>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ))}

                {sending ? (
                  <div className="mr-auto inline-flex items-center gap-2 rounded-[14px] border-2 border-ink bg-paper-dim px-3.5 py-2.5 text-[13px] font-bold text-ink-2">
                    <span className="h-2 w-2 animate-ping rounded-full bg-arrow-deep" />
                    <span>Verificăm timpii și locurile libere…</span>
                  </div>
                ) : null}

                {!sending && guide && (guide.asked || guide.notice) && (
                  <ChoicePanel
                    g={guide}
                    showMap={(id) => {
                      onOpenChange(false);
                      onUiDirectives({ activeTab: 'map', focusVenueIds: [id] });
                    }}
                    tickets={() => {
                      onOpenChange(false);
                      onUiDirectives({ openPassesDrawer: true });
                    }}
                  />
                )}
                {!sending && !guide?.asked && messages.length <= 1 && (
                  <>
                    {' '}
                    {/* Quick 1-tap example pills */}
                    <div className="pt-1">
                      <p className="mb-1.5 text-[11px] font-extrabold tracking-[0.06em] text-ink-3 uppercase">
                        Încearcă o întrebare
                      </p>
                      <div className="flex flex-col gap-1.5">
                        {QUICK_SUGGESTIONS.map((s) => (
                          <button
                            key={s}
                            type="button"
                            disabled={sending}
                            onClick={() => void submitPrompt(s)}
                            className="rounded-[10px] border-[1.5px] border-ink/35 bg-paper px-3 py-2 text-left text-[12px] leading-snug font-bold text-ink transition-colors hover:border-ink hover:bg-pink-soft disabled:opacity-50 cursor-pointer"
                          >
                            „{s}”
                          </button>
                        ))}
                      </div>
                    </div>
                  </>
                )}
                <div ref={scrollEndRef} />
              </div>

              {/* Input form (>= 16px input to prevent mobile zoom) */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void submitPrompt(input);
                }}
                className="flex items-center gap-2 border-t-2 border-ink bg-paper p-3"
              >
                <input
                  type="text"
                  data-testid="ai-planner-input"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder="Ex: Suntem 4, vrem la Video Booth și apoi Travis Wave..."
                  className="h-12 flex-1 rounded-[12px] border-2 border-ink bg-paper-bg px-3.5 text-[16px] font-semibold text-ink placeholder:text-ink-3 focus:outline-none focus-visible:outline-[3px] focus-visible:outline-ultramarine"
                />
                <button
                  type="submit"
                  data-testid="ai-planner-send-btn"
                  disabled={sending || !input.trim()}
                  aria-label="Trimite"
                  className="road-sign sign-green inline-flex h-12 w-12 shrink-0 items-center justify-center cursor-pointer active:scale-95 disabled:opacity-45"
                >
                  <Send className="h-5 w-5" strokeWidth={2.75} />
                </button>
              </form>
            </motion.div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </>
  );
}
