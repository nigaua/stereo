import { useEffect, useRef, useState, type FormEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  Camera,
  CameraOff,
  CheckCircle2,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { formatHHMM } from '@/data/festivalMapGeo';
import { computeSponsorMetrics } from '@/engine/redistributionEngine';
import { useFestival, type CheckInFeedback } from '@/store/festivalStore';
import { cn } from '@/lib/cn';

const SPRING = { type: 'spring' as const, bounce: 0, duration: 0.32 };

interface BarcodeDetectorLike {
  detect: (source: HTMLVideoElement) => Promise<Array<{ rawValue?: string }>>;
}

export function StaffCheckInPage() {
  const { state, checkInPass } = useFestival();
  const [selectedVenueId, setSelectedVenueId] = useState<string>('all');
  const [codeInput, setCodeInput] = useState('');
  const [presentCount, setPresentCount] = useState<number>(4);
  const [feedback, setFeedback] = useState<CheckInFeedback | null>(null);

  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const metrics = computeSponsorMetrics(state);

  const visiblePasses = state.bookings.filter(
    (b) =>
      b.status !== 'cancelled' &&
      (selectedVenueId === 'all' || b.venueId === selectedVenueId),
  );

  const matchedBooking = state.bookings.find(
    (b) => b.passCode.toUpperCase() === codeInput.trim().toUpperCase(),
  );

  // Camera QR Scanner lifecycle
  useEffect(() => {
    if (!cameraOpen) {
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      return;
    }

    let cancelled = false;
    let scanTimer: number | undefined;

    const startCamera = async () => {
      setCameraError(null);
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment' },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }

        const BarcodeDetectorCtor = (
          window as unknown as {
            BarcodeDetector?: new (opts: { formats: string[] }) => BarcodeDetectorLike;
          }
        ).BarcodeDetector;

        if (BarcodeDetectorCtor) {
          const detector = new BarcodeDetectorCtor({ formats: ['qr_code'] });
          const tick = async () => {
            if (cancelled || !videoRef.current) return;
            try {
              const results = await detector.detect(videoRef.current);
              const raw = results[0]?.rawValue?.trim();
              if (raw) {
                setCodeInput(raw.toUpperCase());
                setCameraOpen(false);
                return;
              }
            } catch {
              // Ignore single-frame decode errors
            }
            scanTimer = window.setTimeout(() => void tick(), 280);
          };
          scanTimer = window.setTimeout(() => void tick(), 400);
        } else {
          setCameraError(
            'Camera activă. Browserul curent nu are BarcodeDetector nativ — selectează sau tastează codul SR-XXXX mai jos.',
          );
        }
      } catch {
        setCameraError('Permisiunea pentru cameră nu a fost acordată. Folosește codul de pe pass.');
        setCameraOpen(false);
      }
    };

    void startCamera();

    return () => {
      cancelled = true;
      if (scanTimer) window.clearTimeout(scanTimer);
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    };
  }, [cameraOpen]);

  const handleConfirmCheckIn = (ev: FormEvent) => {
    ev.preventDefault();
    if (!codeInput.trim()) return;
    const res = checkInPass(codeInput, presentCount);
    setFeedback(res);
  };

  return (
    <div className="min-h-dvh bg-night-bg text-night-ink">
      <div className="mx-auto flex max-w-md flex-col gap-4 px-4 pt-4 pb-10">
        {/* Crew Terminal Header */}
        <header className="flex items-center justify-between rounded-2xl border border-white/10 bg-[#101522] px-4 py-3">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-500/15 text-night-emerald">
              <ShieldCheck className="h-4 w-4" strokeWidth={2} />
            </span>
            <div>
              <h1 className="text-sm font-semibold text-white">Crew Gate Scanner</h1>
              <p className="font-mono text-[11px] tabular-nums text-night-secondary">
                Ora {formatHHMM(state.clockMinutes)} · {metrics.verifiedVisits} intrări verificate
              </p>
            </div>
          </div>

          <select
            aria-label="Post de acces"
            value={selectedVenueId}
            onChange={(e) => setSelectedVenueId(e.target.value)}
            className="h-9 max-w-[155px] rounded-xl border border-white/15 bg-white/[0.06] px-2.5 text-xs font-medium text-white focus:outline-none"
          >
            <option value="all" className="bg-[#101522]">
              Toate porțile
            </option>
            {state.venues.map((v) => (
              <option key={v.id} value={v.id} className="bg-[#101522]">
                {v.name}
              </option>
            ))}
          </select>
        </header>

        {/* Camera QR Viewfinder Toggle */}
        <div className="overflow-hidden rounded-2xl border border-white/12 bg-[#101522]">
          {cameraOpen ? (
            <div className="relative aspect-[4/3] w-full bg-black">
              <video
                ref={videoRef}
                playsInline
                muted
                className="h-full w-full object-cover"
              />
              {/* Viewfinder framing corners */}
              <div className="pointer-events-none absolute inset-8 rounded-2xl border-2 border-emerald-400/75 shadow-[0_0_0_9999px_rgba(0,0,0,0.42)]" />
              <button
                type="button"
                onClick={() => setCameraOpen(false)}
                className="absolute right-3 bottom-3 inline-flex items-center gap-1.5 rounded-full bg-black/75 px-3 py-1.5 text-xs font-medium text-white cursor-pointer"
              >
                <CameraOff className="h-3.5 w-3.5" strokeWidth={1.85} />
                Închide camera
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setCameraOpen(true)}
              className="flex w-full items-center justify-center gap-2.5 py-4 text-xs font-semibold text-blue-300 transition-colors hover:bg-white/[0.04] cursor-pointer"
            >
              <Camera className="h-4 w-4 text-night-cobalt" strokeWidth={1.9} />
              Scanează QR-ul de pe telefonul fanului
            </button>
          )}
          {cameraError ? (
            <p className="border-t border-white/10 px-4 py-2 text-[11px] text-amber-300">
              {cameraError}
            </p>
          ) : null}
        </div>

        {/* Big Gate Verification Banner */}
        <AnimatePresence mode="wait">
          {feedback ? (
            <motion.div
              key={feedback.message}
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0 }}
              transition={SPRING}
              className={cn(
                'flex items-start gap-3 rounded-2xl border p-4',
                feedback.accepted
                  ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-100'
                  : feedback.duplicate
                    ? 'border-amber-400/40 bg-amber-500/15 text-amber-100'
                    : 'border-red-400/40 bg-red-500/15 text-red-100',
              )}
            >
              {feedback.accepted ? (
                <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-emerald-400" strokeWidth={2.2} />
              ) : feedback.duplicate ? (
                <AlertTriangle className="mt-0.5 h-6 w-6 shrink-0 text-amber-400" strokeWidth={2.2} />
              ) : (
                <XCircle className="mt-0.5 h-6 w-6 shrink-0 text-red-400" strokeWidth={2.2} />
              )}
              <div>
                <p className="font-mono text-xs font-bold uppercase tracking-wider">
                  {feedback.accepted
                    ? 'ACCES PERMIS'
                    : feedback.duplicate
                      ? 'SCANARE DUBLĂ BLOCATĂ'
                      : 'PASS RESPINS'}
                </p>
                <p className="mt-1 text-xs leading-relaxed">{feedback.message}</p>
              </div>
            </motion.div>
          ) : null}
        </AnimatePresence>

        {/* Code Verification & Headcount Form */}
        <form
          onSubmit={handleConfirmCheckIn}
          className="flex flex-col gap-4 rounded-2xl border border-white/12 bg-[#101522] p-4"
        >
          <div className="flex flex-col gap-1.5">
            <label htmlFor="crew-code" className="text-xs font-medium text-night-secondary">
              Cod Fast-Pass
            </label>
            <input
              id="crew-code"
              value={codeInput}
              onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
              placeholder="SR-1950"
              className="h-12 rounded-xl border border-white/15 bg-black/35 px-3.5 font-mono text-lg font-semibold tracking-wider text-white uppercase placeholder:text-night-muted focus:border-night-cobalt focus:outline-none"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-night-secondary">
                Câți membri au ajuns la intrare?
              </span>
              {matchedBooking ? (
                <span className="font-mono text-blue-300">
                  Rezervat: {matchedBooking.partySize}
                </span>
              ) : null}
            </div>
            <div className="grid grid-cols-4 gap-2">
              {[1, 2, 3, 4].map((n) => {
                const maxAllowed = matchedBooking?.partySize ?? 4;
                const disabled = n > maxAllowed;
                return (
                  <button
                    key={n}
                    type="button"
                    disabled={disabled}
                    onClick={() => setPresentCount(n)}
                    className={cn(
                      'h-11 rounded-xl font-mono text-sm font-semibold tabular-nums transition-transform active:scale-95 cursor-pointer disabled:opacity-30 disabled:pointer-events-none',
                      presentCount === n
                        ? 'bg-night-emerald text-[#06130E]'
                        : 'border border-white/12 bg-white/[0.05] text-white',
                    )}
                  >
                    {n}
                  </button>
                );
              })}
            </div>
          </div>

          <button
            type="submit"
            className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-night-cobalt text-sm font-semibold text-white shadow-lg transition-transform active:scale-[0.98] hover:bg-blue-500 cursor-pointer"
          >
            <CheckCircle2 className="h-4 w-4" strokeWidth={2} />
            Validează intrarea
          </button>

          {matchedBooking?.status === 'checked-in' ? (
            <button
              type="button"
              onClick={() => setFeedback(checkInPass(matchedBooking.passCode, presentCount))}
              className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-white/12 bg-white/[0.04] text-xs font-medium text-night-secondary hover:text-white cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.85} />
              Re-scanează același cod (test anti-dublare)
            </button>
          ) : null}
        </form>

        {/* Expected Passes at Gate */}
        <div className="rounded-2xl border border-white/10 bg-[#101522] p-4">
          <p className="mb-2.5 text-xs font-semibold text-night-secondary">
            Sosiri așteptate la poartă ({visiblePasses.length})
          </p>
          <div className="flex flex-col gap-2">
            {visiblePasses.map((b) => {
              const grp = state.groups.find((g) => g.id === b.groupId);
              const ven = state.venues.find((v) => v.id === b.venueId);
              return (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => {
                    setCodeInput(b.passCode);
                    setPresentCount(b.partySize);
                    setFeedback(null);
                  }}
                  className="flex items-center justify-between rounded-xl border border-white/8 bg-white/[0.03] px-3 py-2.5 text-left text-xs hover:bg-white/[0.07] cursor-pointer"
                >
                  <div>
                    <p className="font-mono font-semibold text-white">
                      {b.passCode}{' '}
                      <span className="font-sans font-normal text-night-secondary">
                        · {grp?.name} ({b.partySize} pers.)
                      </span>
                    </p>
                    <p className="mt-0.5 text-[11px] text-night-muted">
                      {ven?.name} · {formatHHMM(b.startMinutes)}–{formatHHMM(b.endMinutes)}
                    </p>
                  </div>
                  <span
                    className={cn(
                      'rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold',
                      b.status === 'checked-in'
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'bg-blue-500/20 text-blue-300',
                    )}
                  >
                    {b.status === 'checked-in'
                      ? `${b.verifiedPresentCount}/${b.partySize} intrat`
                      : 'Așteptat'}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
