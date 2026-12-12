import { AnimatePresence, motion } from 'motion/react';
import { AlertTriangle, ArrowLeftRight, Check, Sparkles, X } from 'lucide-react';
import { formatHHMM } from '@/data/festivalMapGeo';
import type { FanGroup, SwapOffer } from '@/types/festival';

const SPRING = { type: 'spring' as const, bounce: 0, duration: 0.36 };

export interface LiveOfferIslandProps {
  group: FanGroup;
  pendingOffer?: SwapOffer;
  recentNotice?: SwapOffer;
  onAccept: (offerId: string, party: 'mover' | 'standby') => void;
  onDecline: (offerId: string, party: 'mover' | 'standby') => void;
  onDismissNotice: () => void;
  onOpenWallet: () => void;
}

export function LiveOfferIsland({
  group,
  pendingOffer,
  recentNotice,
  onAccept,
  onDecline,
  onDismissNotice,
  onOpenWallet,
}: LiveOfferIslandProps) {
  const isMover = pendingOffer?.moverGroupId === group.id;
  const partyRole: 'mover' | 'standby' = isMover ? 'mover' : 'standby';
  const myAccepted = pendingOffer
    ? isMover
      ? pendingOffer.moverAccepted
      : pendingOffer.standbyAccepted
    : false;

  return (
    <div className="pointer-events-none fixed inset-x-0 top-16 z-40 flex flex-col items-center px-3 sm:px-4">
      <AnimatePresence mode="wait">
        {pendingOffer ? (
          <motion.div
            key={pendingOffer.id}
            initial={{ opacity: 0, y: -22, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -16, scale: 0.95 }}
            transition={SPRING}
            className="pointer-events-auto w-full max-w-md overflow-hidden rounded-[22px] border border-blue-400/35 bg-[#0D1322]/95 p-4 text-night-ink shadow-[0_18px_48px_rgba(0,0,0,0.7)] backdrop-blur-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-night-cobalt text-white shadow-[0_0_16px_rgba(59,130,246,0.55)]">
                  <ArrowLeftRight className="h-4 w-4" strokeWidth={2} />
                </span>
                <div>
                  <p className="text-sm font-semibold text-white">
                    {pendingOffer.kind === 'two-group-swap'
                      ? isMover
                        ? 'Vrei să intri mai devreme?'
                        : 'Loc eliberat pentru toată gașca!'
                      : 'S-a eliberat un loc direct!'}
                  </p>
                  <p className="font-mono text-[11px] tabular-nums text-blue-300">
                    Confirmă până la {formatHHMM(pendingOffer.expiresAtMinutes)} · biletul actual e
                    protejat
                  </p>
                </div>
              </div>
            </div>

            <p className="mt-2.5 text-xs leading-relaxed text-slate-200">
              {isMover ? pendingOffer.moverSummary : pendingOffer.standbySummary}
            </p>

            <div className="mt-3.5 flex items-center gap-2">
              <button
                type="button"
                onClick={() => onDecline(pendingOffer.id, partyRole)}
                className="inline-flex min-h-[40px] items-center justify-center rounded-xl border border-white/12 bg-white/[0.06] px-3.5 text-xs font-semibold text-slate-200 transition-transform active:scale-95 hover:bg-white/10 cursor-pointer"
              >
                Nu acum
              </button>

              {myAccepted ? (
                <div className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-500/20 px-4 text-xs font-semibold text-emerald-300 border border-emerald-400/30">
                  <Check className="h-4 w-4" strokeWidth={2} />
                  Confirmat · Așteptăm celălalt grup
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => onAccept(pendingOffer.id, partyRole)}
                  className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-night-cobalt px-4 text-xs font-semibold text-white shadow-md transition-transform active:scale-[0.97] hover:bg-blue-500 cursor-pointer"
                >
                  <Check className="h-4 w-4" strokeWidth={2} />
                  Acceptă pentru toți {group.size}
                </button>
              )}
            </div>
          </motion.div>
        ) : recentNotice ? (
          <motion.div
            key={`${recentNotice.id}-${recentNotice.status}`}
            initial={{ opacity: 0, y: -18, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -14, scale: 0.95 }}
            transition={SPRING}
            className="pointer-events-auto flex w-full max-w-md items-start justify-between gap-3 rounded-[20px] border border-white/15 bg-[#101522]/95 px-4 py-3 text-xs text-white shadow-2xl backdrop-blur-2xl"
          >
            <div className="flex items-start gap-2.5">
              {recentNotice.status === 'completed' ? (
                <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-night-emerald" strokeWidth={2} />
              ) : (
                <AlertTriangle
                  className="mt-0.5 h-4 w-4 shrink-0 text-night-amber"
                  strokeWidth={2}
                />
              )}
              <div>
                <p className="font-semibold">
                  {recentNotice.status === 'completed'
                    ? 'Biletul nou este gata în Wallet!'
                    : 'Am protejat concertul vostru — ofertă retrasă'}
                </p>
                <p className="mt-0.5 text-night-secondary">{recentNotice.resolutionReason}</p>
                {recentNotice.status === 'completed' ? (
                  <button
                    type="button"
                    onClick={() => {
                      onDismissNotice();
                      onOpenWallet();
                    }}
                    className="mt-1.5 font-semibold text-blue-400 hover:underline cursor-pointer"
                  >
                    Deschide biletul QR →
                  </button>
                ) : null}
              </div>
            </div>
            <button
              type="button"
              onClick={onDismissNotice}
              aria-label="Închide notificarea"
              className="rounded-full p-1 text-night-secondary hover:text-white cursor-pointer"
            >
              <X className="h-3.5 w-3.5" strokeWidth={2} />
            </button>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
