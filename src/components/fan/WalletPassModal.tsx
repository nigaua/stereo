import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { QRCodeSVG } from 'qrcode.react';
import {
  Check,
  Clock,
  Share2,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { formatHHMM } from '@/data/festivalMapGeo';
import type { Booking, FanGroup, FestivalState } from '@/types/festival';

const SPRING = { type: 'spring' as const, bounce: 0, duration: 0.34 };

export interface WalletPassModalProps {
  open: boolean;
  onClose: () => void;
  booking?: Booking;
  group: FanGroup;
  state: FestivalState;
  onToggleFlexible: (next: boolean) => void;
  onCancelBooking: (bookingId: string) => void;
}

export function WalletPassModal({
  open,
  onClose,
  booking,
  group,
  state,
  onToggleFlexible,
  onCancelBooking,
}: WalletPassModalProps) {
  const [copied, setCopied] = useState(false);

  const venue = booking
    ? state.venues.find((v) => v.id === booking.venueId)
    : undefined;

  const activeStandby = state.standbyRequests.filter(
    (r) => r.groupId === group.id && (r.status === 'waiting' || r.status === 'offered'),
  );

  const handleSharePass = async () => {
    const shareUrl = `${window.location.origin}/?join=${encodeURIComponent(group.id)}`;
    if (navigator.share) {
      try {
        await navigator.share({
          title: `Pass SetRoute · ${venue?.name ?? group.name}`,
          text: `Intrăm împreună (${group.size} pers.) la ${venue?.name ?? 'festival'}:`,
          url: shareUrl,
        });
        return;
      } catch {
        // User dismissed share sheet; fall back to clipboard
      }
    }
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2400);
    } catch {
      // Ignore clipboard error
    }
  };

  return (
    <AnimatePresence>
      {open ? (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center p-3 sm:items-center sm:p-6"
          role="dialog"
          aria-modal="true"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/75 backdrop-blur-sm"
          />

          <motion.div
            initial={{ opacity: 0, y: 28, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 24, scale: 0.96 }}
            transition={SPRING}
            className="relative z-10 w-full max-w-[380px] overflow-hidden rounded-[28px] border border-white/15 bg-[#101420] text-night-ink shadow-[0_24px_64px_rgba(0,0,0,0.75)]"
          >
            {/* Top Pass Header */}
            <div className="relative bg-gradient-to-br from-[#1D4ED8] via-[#1E3A8A] to-[#0F172A] px-6 pt-5 pb-6">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-white/80">
                  <span className="h-2 w-2 rounded-full bg-[#34D399]" />
                  {booking
                    ? booking.status === 'checked-in'
                      ? 'Intrare Confirmată'
                      : 'Festival Fast-Pass'
                    : 'Standby Activ'}
                </span>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Închide biletul"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-black/25 text-white/85 hover:bg-black/40 active:scale-95 cursor-pointer"
                >
                  <X className="h-4 w-4" strokeWidth={2} />
                </button>
              </div>

              {booking && venue ? (
                <div className="mt-4">
                  <h2 className="text-xl font-semibold tracking-[-0.025em] text-white">
                    {venue.name}
                  </h2>
                  <div className="mt-2 flex items-baseline justify-between">
                    <span className="font-mono text-2xl font-semibold tabular-nums text-white">
                      {formatHHMM(booking.startMinutes)} – {formatHHMM(booking.endMinutes)}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-0.5 text-xs font-medium text-white">
                      <Users className="h-3.5 w-3.5" strokeWidth={1.85} />
                      {booking.partySize} pers.
                    </span>
                  </div>
                </div>
              ) : (
                <div className="mt-4">
                  <h2 className="text-xl font-semibold tracking-[-0.025em] text-white">
                    {activeStandby.length > 0
                      ? 'Căutăm loc pentru gașca ta'
                      : 'Niciun bilet activ încă'}
                  </h2>
                  <p className="mt-1 text-xs text-white/75">
                    {activeStandby.length > 0
                      ? `Te anunțăm instant pe ecran când încăpeți toți ${group.size} fără să pierdeți concertul.`
                      : 'Alege o activitate sau un restaurant de pe hartă.'}
                  </p>
                </div>
              )}
            </div>

            {/* Perforated Ticket Divider */}
            <div className="relative flex items-center justify-between bg-[#101420] py-1">
              <span className="-ml-3 h-6 w-6 rounded-full bg-black/85" />
              <div className="flex-1 border-t border-dashed border-white/15 mx-2" />
              <span className="-mr-3 h-6 w-6 rounded-full bg-black/85" />
            </div>

            {/* Ticket Body */}
            {booking ? (
              <div className="flex flex-col items-center gap-4 px-6 pt-3 pb-6">
                {/* Pure-White High-Contrast QR Block for Night Outdoor Scanning */}
                <div className="flex flex-col items-center gap-2 rounded-2xl bg-white p-4 shadow-inner">
                  <QRCodeSVG
                    value={booking.passCode}
                    size={156}
                    bgColor="#FFFFFF"
                    fgColor="#0A0D14"
                    level="M"
                  />
                  <span className="font-mono text-sm font-semibold tracking-widest text-[#0A0D14]">
                    {booking.passCode}
                  </span>
                </div>

                <div className="flex w-full items-center justify-between rounded-xl bg-white/[0.04] px-3.5 py-2.5 text-xs">
                  <span className="inline-flex items-center gap-1.5 text-night-secondary">
                    <Clock className="h-3.5 w-3.5 text-night-cobalt" strokeWidth={1.85} />
                    Prezintă codul până la
                  </span>
                  <span className="font-mono font-semibold tabular-nums text-white">
                    {formatHHMM(booking.cutoffMinutes)}
                  </span>
                </div>

                {booking.source === 'voluntary-swap' ? (
                  <div className="flex w-full items-center gap-2 rounded-xl border border-night-cobalt/30 bg-night-cobalt/10 px-3.5 py-2 text-xs text-blue-200">
                    <Sparkles className="h-3.5 w-3.5 shrink-0 text-night-cobalt" strokeWidth={2} />
                    <span>Bilet actualizat prin rocadă între două găști.</span>
                  </div>
                ) : null}

                {booking.status === 'active' ? (
                  <>
                    <label className="flex w-full items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5 text-xs cursor-pointer">
                      <span className="text-night-secondary">
                        Anunță-mă dacă apare loc mai devreme
                      </span>
                      <input
                        type="checkbox"
                        checked={group.flexibleForEarlierMove}
                        onChange={(e) => onToggleFlexible(e.target.checked)}
                        className="h-4 w-4 accent-[#3B82F6] cursor-pointer"
                      />
                    </label>

                    <div className="flex w-full gap-2.5 pt-1">
                      <button
                        type="button"
                        onClick={() => void handleSharePass()}
                        className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-white/10 px-4 text-xs font-semibold text-white transition-transform active:scale-[0.97] hover:bg-white/15 cursor-pointer"
                      >
                        {copied ? (
                          <>
                            <Check className="h-4 w-4 text-night-emerald" strokeWidth={2} />
                            Link copiat!
                          </>
                        ) : (
                          <>
                            <Share2 className="h-4 w-4" strokeWidth={1.85} />
                            Trimite găștii
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          onCancelBooking(booking.id);
                          onClose();
                        }}
                        className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 text-xs font-semibold text-red-300 transition-transform active:scale-[0.97] hover:bg-red-500/20 cursor-pointer"
                      >
                        Eliberează
                      </button>
                    </div>
                  </>
                ) : null}
              </div>
            ) : (
              <div className="px-6 pt-3 pb-6">
                {activeStandby.length > 0 ? (
                  <div className="rounded-xl border border-amber-400/25 bg-amber-400/10 p-4 text-xs leading-relaxed text-amber-100">
                    Ești pe lista de așteptare pentru <strong>{group.size} persoane</strong>. Dacă
                    se eliberează un loc sau o altă gașcă vrea să intre mai devreme, primești o
                    notificare sus pe hartă.
                  </div>
                ) : null}
                <button
                  type="button"
                  onClick={onClose}
                  className="mt-4 inline-flex min-h-[44px] w-full items-center justify-center rounded-xl bg-night-cobalt text-sm font-semibold text-white active:scale-[0.98] cursor-pointer"
                >
                  Înapoi la hartă
                </button>
              </div>
            )}
          </motion.div>
        </div>
      ) : null}
    </AnimatePresence>
  );
}
