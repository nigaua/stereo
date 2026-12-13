import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Check, Copy, ExternalLink, RotateCcw, Scissors, Settings2 } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { BrandLogo, LOGO_ASPECT, LOGO_SRC_2X } from '@/components/brand/Brand';
import {
  CENTER_RIP_LEFT,
  CENTER_RIP_RIGHT,
  PaperTicker,
  RippedPaperCard,
} from '@/components/brand/PaperEffects';
import { IconQueue, IconUsers } from '@/components/brand/RoadIcons';
import { cn } from '@/lib/cn';

function resolveDefaultBaseUrl(): string {
  if (typeof window === 'undefined') {
    return typeof __LAN_ORIGIN__ === 'string' && __LAN_ORIGIN__
      ? __LAN_ORIGIN__
      : 'http://localhost:3000';
  }
  const hostname = window.location.hostname;
  const isLoopback = hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1';
  if (isLoopback && typeof __LAN_ORIGIN__ === 'string' && __LAN_ORIGIN__) {
    try {
      const lanUrl = new URL(__LAN_ORIGIN__);
      const activePort = window.location.port || lanUrl.port;
      return `${window.location.protocol}//${lanUrl.hostname}${activePort ? `:${activePort}` : ''}`;
    } catch {
      return __LAN_ORIGIN__.replace(/\/+$/, '');
    }
  }
  return window.location.origin.replace(/\/+$/, '');
}

const IDLE_REPLAY_MS = 90_000;

/* Paper-rip intro timeline (seconds) */
const T = {
  road: 0.22, // halftone S-road prints up on the paper sheet
  letters: 1.0, // creased hot-pink "etRoute" slaps onto the sheet
  seamSpark: 1.82, // tear perforation flashes down the center
  ripStart: 2.08, // sheet physically rips & crumples apart to left & right
  ripEndMs: 3150, // unmount overlay cleanly once halves clear the viewport
  qrLeft: 2.38, // ripped Fan QR scrap pops forward behind the tear
  qrRight: 2.54, // ripped Staff QR scrap pops forward
  tape: 2.82, // masking tape strips slap onto both torn QR pieces
} as const;

/** Horizontal split (as % of logo width) between the road "S" and the "etRoute" lettering. */
const S_SPLIT = 33.5;

/** Tiny torn-paper scraps flying out from the center seam during the rip. */
const RIP_SCRAPS = [
  { top: '14%', dx: -140, dy: -50, rot: -120, w: 18, h: 12, tone: 'bg-pink' },
  { top: '20%', dx: 150, dy: -40, rot: 95, w: 14, h: 14, tone: 'bg-ultramarine' },
  { top: '28%', dx: -180, dy: 20, rot: -85, w: 22, h: 10, tone: 'bg-paper' },
  { top: '34%', dx: 165, dy: -15, rot: 140, w: 16, h: 12, tone: 'bg-arrow' },
  { top: '42%', dx: -125, dy: 45, rot: 75, w: 15, h: 15, tone: 'bg-ultramarine' },
  { top: '48%', dx: 195, dy: 30, rot: -110, w: 24, h: 11, tone: 'bg-pink' },
  { top: '54%', dx: -165, dy: -25, rot: 130, w: 18, h: 12, tone: 'bg-arrow' },
  { top: '61%', dx: 140, dy: 55, rot: -95, w: 20, h: 13, tone: 'bg-paper' },
  { top: '68%', dx: -150, dy: 40, rot: -145, w: 14, h: 14, tone: 'bg-pink' },
  { top: '74%', dx: 175, dy: -20, rot: 115, w: 19, h: 11, tone: 'bg-ultramarine' },
  { top: '81%', dx: -120, dy: 65, rot: 88, w: 16, h: 10, tone: 'bg-ink' },
  { top: '86%', dx: 135, dy: 50, rot: -105, w: 17, h: 12, tone: 'bg-arrow' },
] as const;

/** Logo printed directly onto the intro paper sheet before it tears apart. */
function IntroLogoPrint({ play }: { play: boolean }) {
  const drive = [0.65, 0, 0.35, 1] as const;
  return (
    <div
      className="relative w-[min(78vw,560px)]"
      style={{ aspectRatio: `${LOGO_ASPECT}` }}
    >
      {/* S-road rising through paper with green drive line */}
      <motion.img
        src={LOGO_SRC_2X}
        alt=""
        aria-hidden="true"
        draggable={false}
        className="absolute inset-0 h-full w-full select-none drop-shadow-[0_10px_22px_rgb(20_20_20/0.2)]"
        initial={play ? { clipPath: `inset(100% ${100 - S_SPLIT}% 0% 0%)` } : false}
        animate={{ clipPath: `inset(0% ${100 - S_SPLIT}% 0% 0%)` }}
        transition={play ? { duration: 0.85, delay: T.road, ease: drive } : { duration: 0 }}
      />
      {play ? (
        <motion.span
          aria-hidden="true"
          className="absolute left-[2%] h-[4px] rounded-full bg-arrow"
          style={{
            width: `${S_SPLIT - 5}%`,
            boxShadow: '0 0 14px 2px rgb(45 190 78 / 0.75)',
          }}
          initial={{ top: '100%', opacity: 0 }}
          animate={{ top: ['100%', '0%'], opacity: [0, 1, 1, 0] }}
          transition={{ duration: 0.85, delay: T.road, ease: drive, times: [0, 0.1, 0.86, 1] }}
        />
      ) : null}

      {/* Creased hot-pink "etRoute" slapping onto the sheet */}
      <motion.img
        src={LOGO_SRC_2X}
        alt=""
        aria-hidden="true"
        draggable={false}
        className="absolute inset-0 h-full w-full select-none drop-shadow-[0_10px_22px_rgb(20_20_20/0.2)]"
        style={{ transformOrigin: `${S_SPLIT}% 55%` }}
        initial={play ? { clipPath: `inset(0% 100% 0% ${S_SPLIT}%)`, scale: 0.88, rotate: -3 } : false}
        animate={{ clipPath: `inset(0% 0% 0% ${S_SPLIT}%)`, scale: [0.88, 1.06, 1], rotate: [0, 1.5, 0] }}
        transition={
          play
            ? {
                clipPath: { duration: 0.65, delay: T.letters, ease: [0.16, 1, 0.3, 1] },
                scale: { duration: 0.72, delay: T.letters, ease: 'easeOut' },
                rotate: { duration: 0.72, delay: T.letters, ease: 'easeOut' },
              }
            : { duration: 0 }
        }
      />
    </div>
  );
}

/**
 * Full-screen sunlit paper poster sheet:
 * 1) Prints the official SetRoute logo center stage.
 * 2) Flashes a vertical tear seam right through the sheet.
 * 3) Physically rips in half along jagged torn edges and crumples outward to reveal the QR pieces!
 */
function PaperRipIntroOverlay({
  runKey,
  onDone,
}: {
  runKey: number;
  onDone: () => void;
}) {
  useEffect(() => {
    const id = window.setTimeout(onDone, T.ripEndMs);
    return () => window.clearTimeout(id);
  }, [runKey, onDone]);

  const sheetContent = (
    <div className="relative flex h-full w-full flex-col items-center justify-center bg-paper-bg px-6">
      {/* Paper grain + faint zine grid */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-60"
        style={{
          backgroundImage:
            'radial-gradient(rgb(46 51 230 / 0.09) 0.85px, transparent 1.2px)',
          backgroundSize: '14px 14px',
        }}
      />
      {/* Corner print registration crop marks */}
      <span aria-hidden="true" className="pointer-events-none absolute top-6 left-6 h-7 w-7 border-t-2 border-l-2 border-ink/50" />
      <span aria-hidden="true" className="pointer-events-none absolute top-6 right-6 h-7 w-7 border-t-2 border-r-2 border-ink/50" />
      <span aria-hidden="true" className="pointer-events-none absolute bottom-6 left-6 h-7 w-7 border-b-2 border-l-2 border-ink/50" />
      <span aria-hidden="true" className="pointer-events-none absolute right-6 bottom-6 h-7 w-7 border-r-2 border-b-2 border-ink/50" />

      {/* Center logo artwork */}
      <div className="relative z-10 flex flex-col items-center gap-6">
        <IntroLogoPrint play />
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, delay: 1.45 }}
          className="inline-flex items-center gap-2 rounded-full border-2 border-ink bg-paper px-4 py-1.5 font-mono text-[13px] font-bold tracking-[0.12em] text-ink uppercase shadow-[0_4px_12px_rgb(20_20_20/0.14)]"
        >
          <span className="h-2.5 w-2.5 rounded-full bg-arrow" />
          NIBIRU FESTIVAL · PAPER EDITION
        </motion.div>
      </div>
    </div>
  );

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-40 overflow-hidden"
      style={{ perspective: 1200 }}
    >
      {/* Left ripped half */}
      <motion.div
        className="absolute inset-0 origin-left"
        style={{
          clipPath: CENTER_RIP_LEFT,
          filter: 'drop-shadow(8px 0 14px rgb(20 20 20 / 0.25))',
        }}
        initial={{ x: '0%', y: '0%', rotateZ: 0, rotateY: 0, scaleX: 1, opacity: 1 }}
        animate={{
          x: ['0%', '-0.4%', '-118%'],
          y: ['0%', '0.3%', '6%'],
          rotateZ: [0, -0.6, -15],
          rotateY: [0, 3, 36],
          scaleX: [1, 0.99, 0.84],
          opacity: [1, 1, 0.95],
        }}
        transition={{
          duration: 1.05,
          delay: T.ripStart - 0.14,
          times: [0, 0.14, 1],
          ease: [0.22, 1, 0.36, 1],
        }}
      >
        {sheetContent}
      </motion.div>

      {/* Right ripped half */}
      <motion.div
        className="absolute inset-0 origin-right"
        style={{
          clipPath: CENTER_RIP_RIGHT,
          filter: 'drop-shadow(-8px 0 14px rgb(20 20 20 / 0.25))',
        }}
        initial={{ x: '0%', y: '0%', rotateZ: 0, rotateY: 0, scaleX: 1, opacity: 1 }}
        animate={{
          x: ['0%', '0.4%', '118%'],
          y: ['0%', '-0.3%', '-5%'],
          rotateZ: [0, 0.6, 15],
          rotateY: [0, -3, -36],
          scaleX: [1, 0.99, 0.84],
          opacity: [1, 1, 0.95],
        }}
        transition={{
          duration: 1.05,
          delay: T.ripStart - 0.14,
          times: [0, 0.14, 1],
          ease: [0.22, 1, 0.36, 1],
        }}
      >
        {sheetContent}
      </motion.div>

      {/* Vertical tear-seam spark zipping down right before the rip */}
      <motion.div
        className="absolute inset-y-0 left-1/2 w-[5px] -translate-x-1/2"
        initial={{ clipPath: 'inset(0% 0% 100% 0%)', opacity: 0 }}
        animate={{
          clipPath: ['inset(0% 0% 100% 0%)', 'inset(0% 0% 0% 0%)', 'inset(0% 0% 0% 0%)'],
          opacity: [0, 1, 0],
        }}
        transition={{
          duration: 0.42,
          delay: T.seamSpark,
          times: [0, 0.65, 1],
          ease: 'easeOut',
        }}
        style={{
          backgroundImage:
            'repeating-linear-gradient(180deg, #2DBE4E 0 10px, #FFFDF8 10px 18px, #FF3E8E 18px 28px)',
        }}
      />

      {/* Flying cut-paper scraps bursting from the tear seam */}
      {RIP_SCRAPS.map((s, idx) => (
        <motion.span
          key={idx}
          className={cn(
            'absolute left-1/2 border border-ink/80',
            s.tone,
          )}
          style={{
            top: s.top,
            width: s.w,
            height: s.h,
            clipPath: 'polygon(8% 0%, 96% 12%, 100% 88%, 12% 100%, 0% 42%)',
          }}
          initial={{ x: 0, y: 0, scale: 0, rotate: 0, opacity: 0 }}
          animate={{
            x: [0, s.dx * 0.55, s.dx],
            y: [0, s.dy - 14, s.dy + 34],
            scale: [0, 1.15, 0.7],
            rotate: [0, s.rot * 0.6, s.rot],
            opacity: [0, 1, 0],
          }}
          transition={{
            duration: 0.85,
            delay: T.ripStart + (idx % 4) * 0.03,
            ease: [0.16, 1, 0.3, 1],
          }}
        />
      ))}
    </div>
  );
}

interface QrPieceProps {
  side: 'left' | 'right';
  tone: 'pink' | 'blue';
  label: string;
  title: string;
  icon: React.ReactNode;
  url: string;
  urlId: string;
  copied: boolean;
  onCopy: () => void;
  href: string;
  hrefLabel: string;
  copyLabel: string;
  play: boolean;
  delay: number;
}

function RippedQrPiece({
  side,
  tone,
  label,
  title,
  icon,
  url,
  urlId,
  copied,
  onCopy,
  href,
  hrefLabel,
  copyLabel,
  play,
  delay,
}: QrPieceProps) {
  const dir = side === 'left' ? -1 : 1;
  const onBlue = tone === 'blue';

  return (
    <motion.section
      initial={play ? { opacity: 0, scale: 0.88, y: 26, rotate: dir * 6 } : false}
      animate={{ opacity: 1, scale: 1, y: 0, rotate: dir * -1.3 }}
      transition={
        play
          ? { type: 'spring', stiffness: 210, damping: 18, delay }
          : { duration: 0 }
      }
      className="w-full"
    >
      <RippedPaperCard
        variant={side}
        tone={tone}
        interactiveTilt
        taped
        animateTape={play}
        tapeDelay={T.tape + (side === 'right' ? 0.1 : 0)}
      >
        <div className="flex flex-col items-center text-center">
          <span
            className={cn(
              'inline-flex items-center gap-2 rounded-[6px] border-2 border-ink px-3 py-1.5 font-mono text-[12px] font-bold tracking-[0.08em] uppercase',
              onBlue ? 'bg-paper text-ultramarine' : 'bg-ink text-pink',
            )}
          >
            {icon}
            {label}
          </span>

          <h2 className="mt-3 max-w-[22ch] text-[22px] leading-tight font-extrabold sm:text-[24px]">
            {title}
          </h2>

          {/* QR code: pure #141414 on #FFFFFF quiet zone for instant mobile camera scan */}
          <div className="relative mt-4 overflow-hidden rounded-[12px] border-[3px] border-ink bg-white p-3.5 shadow-[0_6px_14px_-6px_rgb(20_20_20/0.3)]">
            <QRCodeSVG
              value={url}
              size={196}
              bgColor="#FFFFFF"
              fgColor="#141414"
              level="M"
              marginSize={1}
            />
            <span
              aria-hidden="true"
              className="anim-qr-sweep pointer-events-none absolute inset-x-0 top-0 h-[16%]"
              style={{
                background:
                  'linear-gradient(180deg, transparent, rgb(45 190 78 / 0.36), transparent)',
                opacity: 0,
              }}
            />
          </div>

          <div className="mt-4 inline-flex max-w-full items-center gap-2 rounded-[10px] border-2 border-ink bg-ink px-3 py-2">
            <code id={urlId} className="truncate font-mono text-[13px] font-bold text-arrow sm:text-[14px]">
              {url}
            </code>
            <button
              type="button"
              onClick={onCopy}
              aria-label={copyLabel}
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[7px] bg-paper text-ink hover:bg-white active:scale-95 cursor-pointer"
            >
              {copied ? (
                <Check className="h-4 w-4 text-arrow-deep" strokeWidth={3} />
              ) : (
                <Copy className="h-4 w-4" />
              )}
            </button>
          </div>

          <a
            href={href}
            className={cn(
              'mt-3 inline-flex min-h-[44px] items-center gap-1.5 text-[14px] font-extrabold underline-offset-4 hover:underline',
              onBlue ? 'text-paper hover:text-white' : 'text-ink hover:text-ink',
            )}
          >
            <span>{hrefLabel}</span>
            <ExternalLink className="h-4 w-4" />
          </a>
        </div>
      </RippedPaperCard>
    </motion.section>
  );
}

export function EntryQrPage() {
  const reduced = Boolean(useReducedMotion());
  const defaultBaseUrl = resolveDefaultBaseUrl();
  const [baseUrl, setBaseUrl] = useState<string>(defaultBaseUrl);
  const [copiedKey, setCopiedKey] = useState<'app' | 'staff' | null>(null);
  const [introRun, setIntroRun] = useState(0);
  const [forcePlay, setForcePlay] = useState(false);
  const [overlayVisible, setOverlayVisible] = useState(!reduced);
  const idleTimer = useRef<number | null>(null);

  const play = !reduced || forcePlay;

  const normalizedBase = (baseUrl.trim() || defaultBaseUrl).replace(/\/+$/, '');
  const clientUrl = `${normalizedBase}/app?fresh=1`;
  const staffUrl = `${normalizedBase}/staff`;

  const handleCopy = async (key: 'app' | 'staff', url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  const replay = useCallback(() => {
    setForcePlay(true);
    setIntroRun((r) => r + 1);
    setOverlayVisible(true);
  }, []);

  const hideOverlay = useCallback(() => {
    setOverlayVisible(false);
  }, []);

  // Auto-replay the paper-rip intro after projector sits idle
  useEffect(() => {
    if (reduced) return;
    const arm = () => {
      if (idleTimer.current) window.clearTimeout(idleTimer.current);
      idleTimer.current = window.setTimeout(replay, IDLE_REPLAY_MS);
    };
    arm();
    window.addEventListener('pointermove', arm);
    window.addEventListener('keydown', arm);
    return () => {
      if (idleTimer.current) window.clearTimeout(idleTimer.current);
      window.removeEventListener('pointermove', arm);
      window.removeEventListener('keydown', arm);
    };
  }, [reduced, replay, introRun]);

  return (
    <div className="relative min-h-dvh overflow-x-clip text-ink">
      {/* Printed halftone road margins framing the zine projector wall */}
      <div aria-hidden="true" className="pointer-events-none fixed inset-y-0 left-0 hidden w-24 lg:block">
        <div className="road-spine anim-lane-scroll absolute inset-y-0 left-5 w-12" />
      </div>
      <div aria-hidden="true" className="pointer-events-none fixed inset-y-0 right-0 hidden w-24 lg:block">
        <div className="road-spine anim-lane-scroll absolute inset-y-0 right-5 w-12" />
      </div>

      {/* Top festival printed tear-strip ticker */}
      <PaperTicker />

      {/* Full-screen paper-rip intro overlay (unmounts automatically after tearing away) */}
      <AnimatePresence>
        {play && overlayVisible ? (
          <PaperRipIntroOverlay key={`rip-${introRun}`} runKey={introRun} onDone={hideOverlay} />
        ) : null}
      </AnimatePresence>

      <main
        key={introRun}
        className="relative mx-auto flex min-h-[calc(100dvh-34px)] w-full max-w-6xl flex-col px-5 py-6 sm:px-8 lg:px-28"
      >
        {/* Header: Official SetRoute logo + swinging paper NIBIRU exit tag */}
        <header className="relative z-10 flex flex-wrap items-center justify-between gap-4">
          <motion.h1
            className="m-0"
            initial={play ? { opacity: 0, y: -12, scale: 0.92 } : false}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={play ? { type: 'spring', stiffness: 280, damping: 20, delay: T.qrLeft - 0.12 } : { duration: 0 }}
          >
            <BrandLogo width={280} priority interactive className="h-auto w-[210px] sm:w-[275px]" />
          </motion.h1>

          <motion.div
            initial={play ? { opacity: 0, rotate: -18, y: -26 } : false}
            animate={{ opacity: 1, rotate: 2, y: 0 }}
            transition={play ? { type: 'spring', stiffness: 150, damping: 10, delay: T.qrLeft } : { duration: 0 }}
            style={{ transformOrigin: '50% 0%' }}
            className="road-sign sign-paper-blue px-4 py-2.5"
          >
            <p className="font-mono text-[11px] font-bold tracking-[0.12em] uppercase">Ieșirea spre</p>
            <p className="font-display text-[26px] leading-none text-pink" style={{ textShadow: '1.5px 1.5px 0 #2E33E6' }}>
              NIBIRU Festival
            </p>
          </motion.div>
        </header>

        <motion.p
          initial={play ? { opacity: 0, y: 12 } : false}
          animate={{ opacity: 1, y: 0 }}
          transition={play ? { duration: 0.45, delay: T.qrLeft } : { duration: 0 }}
          className="relative z-10 mt-3 max-w-[52ch] text-[16px] leading-relaxed font-medium text-ink-2 sm:text-[18px]"
        >
          Scanează bucata ta de afiș. Fanii își fac drumul între concerte, managerii
          publică cozile live. Totul se sincronizează instant.
        </motion.p>

        {/* Two hand-ripped paper QR pieces */}
        <div className="relative z-10 mt-6 grid flex-1 grid-cols-1 items-start gap-8 md:grid-cols-2 md:gap-10">
          <RippedQrPiece
            side="left"
            tone="pink"
            label="QR #1 · Fan"
            title="Fă-ți programul și drumul prin Nibiru"
            icon={<IconUsers size={16} />}
            url={clientUrl}
            urlId="qr-client-url"
            copied={copiedKey === 'app'}
            onCopy={() => void handleCopy('app', clientUrl)}
            copyLabel="Copiază link-ul Client"
            href="/app?fresh=1"
            hrefLabel="Deschide /app (sesiune nouă)"
            play={play}
            delay={T.qrLeft}
          />
          <RippedQrPiece
            side="right"
            tone="blue"
            label="QR #2 · Venue Manager"
            title="Panou locații și coadă live"
            icon={<IconQueue size={16} />}
            url={staffUrl}
            urlId="qr-staff-url"
            copied={copiedKey === 'staff'}
            onCopy={() => void handleCopy('staff', staffUrl)}
            copyLabel="Copiază link-ul Venue Manager"
            href="/staff"
            hrefLabel="Deschide /staff direct"
            play={play}
            delay={T.qrRight}
          />
        </div>

        {/* Projection settings + replay paper-rip intro */}
        <motion.div
          initial={play ? { opacity: 0 } : false}
          animate={{ opacity: 1 }}
          transition={play ? { delay: T.tape + 0.3 } : { duration: 0 }}
          className="relative z-10 mt-10 flex flex-wrap items-start justify-between gap-3"
        >
          <details className="group w-full max-w-xl rounded-[14px] border-2 border-ink bg-paper p-1 shadow-[0_6px_14px_-8px_rgb(20_20_20/0.22)]">
            <summary className="flex min-h-[44px] cursor-pointer list-none items-center gap-2 rounded-[10px] px-3 text-[14px] font-bold text-ink hover:bg-paper-dim [&::-webkit-details-marker]:hidden">
              <Settings2 className="h-4 w-4 text-ultramarine" />
              Setări proiecție (URL bază / tunel)
            </summary>
            <div className="px-3 pt-1 pb-3">
              <label htmlFor="qr-base-url-input" className="block text-[13px] font-semibold text-ink-2">
                Domeniu detectat automat sau lipește un alt URL de bază
              </label>
              <div className="mt-2 flex items-center gap-2">
                <input
                  id="qr-base-url-input"
                  type="text"
                  value={baseUrl}
                  onChange={(e) => setBaseUrl(e.target.value)}
                  placeholder="https://stereo-hackstage.vercel.app"
                  className="min-h-[46px] min-w-0 flex-1 rounded-[10px] border-2 border-ink bg-paper-bg px-3.5 font-mono text-[16px] font-semibold text-ink placeholder:text-ink-3 focus:outline-none focus-visible:outline-[3px] focus-visible:outline-ultramarine"
                />
                <button
                  type="button"
                  id="qr-reset-url-btn"
                  onClick={() => setBaseUrl(defaultBaseUrl)}
                  className="inline-flex min-h-[46px] shrink-0 items-center gap-1.5 rounded-[10px] border-2 border-ink bg-ink px-3.5 text-[14px] font-extrabold text-paper hover:bg-asphalt-raised active:scale-[0.97] cursor-pointer"
                >
                  <RotateCcw className="h-4 w-4" />
                  <span>Reset</span>
                </button>
              </div>
              <p className="mt-2 rounded-[8px] border border-dashed border-ink/30 bg-paper-bg px-2.5 py-1.5 text-[11.5px] leading-snug font-semibold text-ink-2">
                <strong className="font-extrabold text-ink">Pentru demo:</strong>{' '}
                pe același Wi-Fi local, IP-ul LAN este completat automat. Dacă scanezi de pe date mobile (4G/5G), lipește aici URL-ul public Vercel sau tunelul tău ca ambele coduri QR să se regenereze instant.
              </p>
            </div>
          </details>

          <button
            type="button"
            id="qr-replay-intro-btn"
            onClick={replay}
            className="road-sign sign-green inline-flex min-h-[48px] items-center gap-2 px-4 text-[14px] font-extrabold cursor-pointer active:scale-95"
          >
            <Scissors className="h-4 w-4" strokeWidth={2.6} />
            <span>Rupe foaia din nou</span>
          </button>
        </motion.div>
      </main>
    </div>
  );
}
