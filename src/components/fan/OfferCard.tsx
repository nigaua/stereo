import { useEffect, useState } from 'react';
import { ArrowRightLeft, Check, Clock, ShieldCheck, X } from 'lucide-react';
import type { SwapOfferRecord } from '@/shared/types';

export interface OfferCardProps {
  offer: SwapOfferRecord;
  actor: 'STANDBY' | 'FLEX';
  passCode?: string;
  submitting: boolean;
  onRespond: (offerId: string, accept: boolean) => void;
}

export function OfferCard({
  offer,
  actor,
  passCode = '',
  submitting,
  onRespond,
}: OfferCardProps) {
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    setNowMs(Date.now());
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 500);
    return () => window.clearInterval(timer);
  }, [offer.id, offer.expiresAtMs]);

  const secondsLeft = Math.max(0, Math.ceil((offer.expiresAtMs - nowMs) / 1000));
  const progressPct = Math.max(0, Math.min(100, (secondsLeft / 120) * 100));

  const isWaitingPeer =
    actor === 'STANDBY'
      ? offer.standbyAccepted && !offer.flexAccepted
      : offer.flexAccepted && !offer.standbyAccepted;

  const peerAlreadyConfirmed =
    offer.kind === 'ONE_HOP_SWAP' &&
    (actor === 'STANDBY'
      ? offer.flexAccepted && !offer.standbyAccepted
      : offer.standbyAccepted && !offer.flexAccepted);

  const summaryText =
    actor === 'FLEX'
      ? offer.offerATextRo || 'S-a eliberat un interval mai devreme compatibil cu poziția voastră.'
      : offer.offerBTextRo;

  return (
    <section
      id={actor === 'STANDBY' ? 'standby-pending-offer-card' : 'flex-pending-offer-card'}
      data-testid={actor === 'STANDBY' ? 'standby-pending-offer-card' : 'flex-pending-offer-card'}
      aria-live="polite"
      className="overflow-hidden rounded-2xl border border-[#3B82F6]/45 bg-[#111622] shadow-[0_16px_40px_rgba(0,0,0,0.55)]"
    >
      {/* Countdown Progress Bar */}
      <div className="h-1 w-full bg-[#171E2E]">
        <div
          className={`h-full transition-all duration-300 ${
            secondsLeft <= 20 ? 'bg-[#EF4444]' : 'bg-[#3B82F6]'
          }`}
          style={{ width: `${progressPct}%` }}
        />
      </div>

      <div className="p-4">
        {/* Header + Live 120s Timer */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[#3B82F6]/30 bg-[#3B82F6]/15 text-[#3B82F6]">
              <ArrowRightLeft className="h-4 w-4" strokeWidth={2} />
            </span>
            <div>
              <h2 className="text-sm font-semibold tracking-[-0.02em] text-[#F8FAFC]">
                {actor === 'FLEX'
                  ? 'Ofertă de mutare mai devreme'
                  : offer.kind === 'ONE_HOP_SWAP'
                    ? 'Loc disponibil prin schimb între grupuri'
                    : 'Loc disponibil acum la stand'}
              </h2>
              <p className="text-xs text-[#94A3B8]">
                {offer.kind === 'ONE_HOP_SWAP'
                  ? 'Confirmare dublă · Schimb atomic protejat'
                  : 'Rezervare directă din lista de așteptare'}
              </p>
            </div>
          </div>

          <div
            id={`${actor.toLowerCase()}-offer-countdown`}
            data-testid={`${actor.toLowerCase()}-offer-countdown`}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl border px-2.5 py-1.5 font-mono text-xs font-semibold tabular-nums ${
              secondsLeft <= 20
                ? 'border-[#EF4444]/40 bg-[#EF4444]/15 text-[#EF4444]'
                : 'border-[#F59E0B]/35 bg-[#F59E0B]/12 text-[#F59E0B]'
            }`}
          >
            <Clock className="h-3.5 w-3.5" strokeWidth={2} />
            <span>{secondsLeft}s</span>
          </div>
        </div>

        {/* Route / Offer Summary */}
        <div
          data-testid={`${actor.toLowerCase()}-offer-summary`}
          className="mt-3.5 rounded-xl border border-white/10 bg-[#080A10] px-3.5 py-3 text-xs leading-relaxed text-[#F8FAFC]"
        >
          {summaryText}
        </div>

        {/* Mandatory Explicit Protection Badge for FLEX */}
        {actor === 'FLEX' && passCode ? (
          <div
            id="flex-offer-protection-badge"
            data-testid="flex-offer-protection-badge"
            className="mt-3 flex items-start gap-2.5 rounded-xl border border-[#10B981]/30 bg-[#10B981]/10 px-3.5 py-2.5 text-xs leading-relaxed text-[#D1FAE5]"
          >
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#10B981]" strokeWidth={2} />
            <span>
              Rezervarea voastră actuală ({passCode}) rămâne activă și protejată până confirmă ambele grupuri.
            </span>
          </div>
        ) : null}

        {/* Peer already confirmed indicator */}
        {peerAlreadyConfirmed ? (
          <div className="mt-2.5 flex items-center gap-2 rounded-xl border border-[#3B82F6]/25 bg-[#3B82F6]/10 px-3 py-2 text-xs text-[#DBEAFE]">
            <Check className="h-3.5 w-3.5 shrink-0 text-[#3B82F6]" strokeWidth={2.2} />
            <span>Celălalt grup a acceptat deja — așteaptă confirmarea voastră.</span>
          </div>
        ) : null}

        {/* Waiting State vs Action Buttons */}
        {isWaitingPeer ? (
          <div
            id={`${actor.toLowerCase()}-offer-waiting`}
            data-testid={`${actor.toLowerCase()}-offer-waiting`}
            className="mt-3.5 flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-[#F59E0B]/35 bg-[#F59E0B]/12 px-4 py-2.5 text-xs font-semibold text-[#FDE68A]"
          >
            <Clock className="h-4 w-4 shrink-0 text-[#F59E0B]" strokeWidth={2} />
            <span>Acceptat — așteptăm confirmarea celuilalt grup...</span>
          </div>
        ) : (
          <div className="mt-3.5 flex flex-col gap-2.5 sm:flex-row">
            <button
              id={actor === 'STANDBY' ? 'standby-offer-accept-btn' : 'flex-offer-accept-btn'}
              data-testid={
                actor === 'STANDBY' ? 'standby-offer-accept-btn' : 'flex-offer-accept-btn'
              }
              type="button"
              disabled={submitting || secondsLeft === 0}
              onClick={() => onRespond(offer.id, true)}
              className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-[#3B82F6] px-4 py-2.5 text-sm font-semibold text-white transition-transform hover:bg-[#2563EB] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer"
            >
              <Check className="h-4 w-4" strokeWidth={2.2} />
              <span>
                {actor === 'STANDBY' ? 'Acceptă locul' : 'Acceptă mutarea mai devreme'}
              </span>
            </button>

            <button
              id={actor === 'STANDBY' ? 'standby-offer-decline-btn' : 'flex-offer-decline-btn'}
              data-testid={
                actor === 'STANDBY' ? 'standby-offer-decline-btn' : 'flex-offer-decline-btn'
              }
              type="button"
              disabled={submitting}
              onClick={() => onRespond(offer.id, false)}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-[#171E2E] px-4 py-2.5 text-sm font-medium text-[#F8FAFC] transition-transform hover:border-white/20 hover:bg-[#1E273B] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer"
            >
              <X className="h-4 w-4 text-[#94A3B8]" strokeWidth={2} />
              <span>{actor === 'STANDBY' ? 'Refuză' : `Păstrează ${passCode}`}</span>
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
