import { Clock, Radio } from 'lucide-react';
import { minutesToHHMM } from '@/shared/types';

export interface FanHeaderProps {
  festivalClock: number | null;
  connected: boolean;
}

export function FanHeader({ festivalClock, connected }: FanHeaderProps) {
  return (
    <header
      id="fan-mobile-header"
      data-testid="fan-mobile-header"
      className="sticky top-0 z-30 border-b border-white/10 bg-[#080A10]/95 backdrop-blur-md"
    >
      <div className="mx-auto flex w-full max-w-md items-center justify-between gap-3 px-4 py-3.5">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-base font-bold tracking-[-0.03em] text-[#F8FAFC]">
              NIBIRU
            </span>
            <span className="text-white/25" aria-hidden="true">
              ·
            </span>
            <span className="text-sm font-semibold tracking-[-0.02em] text-[#3B82F6]">
              SetRoute
            </span>
          </div>
          <p className="mt-0.5 truncate text-xs text-[#94A3B8]">
            Stand Video Sponsor · Filming Your Own Music Video
          </p>
        </div>

        <div
          id="fan-live-clock"
          data-testid="fan-live-clock"
          aria-label="Ora oficială în festival"
          className="inline-flex shrink-0 items-center gap-2 rounded-xl border border-white/10 bg-[#111622] px-3 py-2"
        >
          <span className="relative flex h-2 w-2 items-center justify-center">
            <span
              className={`h-2 w-2 rounded-full ${
                connected ? 'bg-[#10B981]' : 'bg-[#F59E0B]'
              }`}
            />
          </span>
          <Clock className="h-3.5 w-3.5 text-[#94A3B8]" strokeWidth={1.9} />
          <span className="font-mono text-sm font-semibold tabular-nums text-[#F8FAFC]">
            {festivalClock !== null ? minutesToHHMM(festivalClock) : '--:--'}
          </span>
          <Radio
            className={`h-3 w-3 ${connected ? 'text-[#10B981]' : 'text-[#64748B]'}`}
            strokeWidth={2}
            aria-hidden="true"
          />
        </div>
      </div>
    </header>
  );
}
