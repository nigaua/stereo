import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Footprints,
  Users,
} from 'lucide-react';
import type { SessionEvaluation } from '@/shared/types';
import { minutesToHHMM } from '@/shared/types';

export interface RouteEvaluationCardProps {
  evaluation: SessionEvaluation;
  groupSize: number;
  mode: 'plan' | 'standby';
  bookingInFlightId?: string | null;
  onBookDirect?: (sessionId: string) => void;
}

export function RouteEvaluationCard({
  evaluation,
  groupSize,
  mode,
  bookingInFlightId = null,
  onBookDirect,
}: RouteEvaluationCardProps) {
  const isBookingThis = bookingInFlightId === evaluation.sessionId;

  const statusTone = !evaluation.eligible
    ? 'rejected'
    : evaluation.isOpen
      ? 'open'
      : 'full-eligible';

  const rejectionLabel =
    evaluation.rejectionStep === 'CAPACITY'
      ? 'Capacitate depășită'
      : evaluation.rejectionStep === 'CUTOFF'
        ? 'După închiderea check-in-ului'
        : evaluation.rejectionStep === 'CONCERT'
          ? 'Conflict cu concertul'
          : 'Traseu incompatibil';

  const occupancyLabel = evaluation.isOpen
    ? `Loc disponibil · ${evaluation.remainingPlaces}/${evaluation.capacity} libere`
    : evaluation.bookedPlaces >= evaluation.capacity
      ? `${evaluation.bookedPlaces}/${evaluation.capacity} Ocupat`
      : `${evaluation.bookedPlaces}/${evaluation.capacity} Ocupat (${evaluation.remainingPlaces} libere)`;

  return (
    <article
      id={`route-eval-card-${evaluation.sessionId}`}
      data-testid={`route-eval-card-${evaluation.sessionId}`}
      className={`rounded-2xl border p-4 transition-colors ${
        statusTone === 'open'
          ? 'border-[#10B981]/35 bg-[#111622]'
          : statusTone === 'full-eligible'
            ? 'border-[#F59E0B]/35 bg-[#111622]'
            : 'border-white/10 bg-[#111622]/90'
      }`}
    >
      {/* Top Row: Booth + Session Window */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-semibold tracking-[-0.02em] text-[#F8FAFC]">
              {evaluation.boothZone}
            </h3>
            <span
              data-testid={`eval-occupancy-${evaluation.sessionId}`}
              className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums ${
                evaluation.isOpen
                  ? 'border-[#10B981]/30 bg-[#10B981]/12 text-[#10B981]'
                  : 'border-white/10 bg-[#171E2E] text-[#94A3B8]'
              }`}
            >
              <Users className="h-3 w-3" strokeWidth={2} />
              {occupancyLabel}
            </span>
          </div>
          <p className="mt-0.5 text-xs text-[#94A3B8]">{evaluation.sessionTitle}</p>
        </div>

        <div className="shrink-0 text-right">
          <div className="font-mono text-base font-semibold tabular-nums text-[#F8FAFC]">
            {minutesToHHMM(evaluation.startTime)} – {minutesToHHMM(evaluation.endTime)}
          </div>
          <div
            data-testid={`eval-cutoff-${evaluation.sessionId}`}
            className="mt-0.5 inline-flex items-center gap-1 font-mono text-[11px] tabular-nums text-[#94A3B8]"
          >
            <Clock className="h-3 w-3 text-[#64748B]" strokeWidth={2} />
            Check-in până la {minutesToHHMM(evaluation.cutoffTime)}
          </div>
        </div>
      </div>

      {/* Feasibility Status Badge + Reserve Pill */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        {statusTone === 'open' ? (
          <span className="inline-flex items-center gap-1.5 rounded-lg border border-[#10B981]/30 bg-[#10B981]/12 px-2.5 py-1 text-xs font-semibold text-[#10B981]">
            <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={2} />
            Compatibil · Loc disponibil acum
          </span>
        ) : statusTone === 'full-eligible' ? (
          <span className="inline-flex items-center gap-1.5 rounded-lg border border-[#F59E0B]/30 bg-[#F59E0B]/12 px-2.5 py-1 text-xs font-semibold text-[#F59E0B]">
            <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={2} />
            Traseu compatibil · Eliberează prin Standby
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5 rounded-lg border border-[#EF4444]/30 bg-[#EF4444]/12 px-2.5 py-1 text-xs font-semibold text-[#EF4444]">
            <AlertTriangle className="h-3.5 w-3.5" strokeWidth={2} />
            {rejectionLabel}
          </span>
        )}

        {evaluation.eligible && evaluation.reserveMinutes !== null ? (
          <span className="font-mono text-xs font-semibold tabular-nums text-[#10B981]">
            +{evaluation.reserveMinutes} min rezervă
          </span>
        ) : null}
      </div>

      {/* Exact Walk Timeline Strip */}
      {evaluation.routeTimelineRo ? (
        <div
          data-testid={`eval-timeline-${evaluation.sessionId}`}
          className="mt-3 rounded-xl border border-white/10 bg-[#080A10] px-3 py-2.5 font-mono text-xs leading-relaxed tabular-nums text-[#F8FAFC]"
        >
          {evaluation.routeTimelineRo}
        </div>
      ) : null}

      {/* Walk Breakdown Chips (when rejection step isn't pure capacity) */}
      {evaluation.rejectionStep !== 'CAPACITY' ? (
        <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#94A3B8]">
          <span className="inline-flex items-center gap-1 font-mono tabular-nums">
            <Footprints className="h-3 w-3 text-[#64748B]" strokeWidth={2} />
            Plecare {minutesToHHMM(evaluation.departTime)} · +{evaluation.walkToBooth} min pe jos
          </span>
          <span className="inline-flex items-center gap-1 font-mono tabular-nums">
            <ArrowRight className="h-3 w-3 text-[#64748B]" strokeWidth={2} />
            Stand {minutesToHHMM(evaluation.boothArrival)}
          </span>
          {evaluation.walkToStage !== null && evaluation.stageArrival !== null ? (
            <span className="inline-flex items-center gap-1 font-mono tabular-nums">
              <ArrowRight className="h-3 w-3 text-[#64748B]" strokeWidth={2} />
              +{evaluation.walkToStage} min spre concert ({minutesToHHMM(evaluation.stageArrival)})
            </span>
          ) : null}
        </div>
      ) : null}

      {/* Exact Backend Romanian Explanation */}
      <div
        data-testid={`eval-explanation-${evaluation.sessionId}`}
        className={`mt-3 rounded-xl border px-3 py-2.5 text-xs leading-relaxed ${
          evaluation.eligible
            ? 'border-white/10 bg-[#171E2E]/75 text-[#F8FAFC]'
            : 'border-[#EF4444]/30 bg-[#EF4444]/10 text-[#FECACA]'
        }`}
      >
        {evaluation.explanationRo}
      </div>

      {/* Direct Booking CTA when session is eligible & open */}
      {mode === 'plan' && evaluation.eligible && evaluation.isOpen && onBookDirect ? (
        <button
          id={`book-direct-${evaluation.sessionId}`}
          data-testid={`book-direct-${evaluation.sessionId}`}
          type="button"
          disabled={bookingInFlightId !== null}
          onClick={() => onBookDirect(evaluation.sessionId)}
          className="mt-3.5 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#10B981] px-4 py-2.5 text-sm font-semibold text-[#080A10] transition-transform hover:bg-[#059669] hover:text-white active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer"
        >
          <span>
            {isBookingThis
              ? 'Se emite Pass-ul...'
              : `Rezervă acum pentru toți ${groupSize}`}
          </span>
          <ArrowRight className="h-4 w-4" strokeWidth={2.2} />
        </button>
      ) : null}
    </article>
  );
}
