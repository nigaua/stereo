import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { motion, useAnimate, useReducedMotion } from 'motion/react';
import { QRCodeSVG } from 'qrcode.react';
import { Check, Copy, ExternalLink, RotateCcw, Settings2 } from 'lucide-react';
import { LOGO_ASPECT, LOGO_SRC_2X } from '@/components/brand/Brand';
import { IconArrowRoute, IconQueue, IconUsers } from '@/components/brand/RoadIcons';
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
    return __LAN_ORIGIN__.replace(/\/+$/, '');
  }
  return window.location.origin.replace(/\/+$/, '');
}

const IDLE_REPLAY_MS = 90_000;

/* Intro timeline (seconds) */
const T = {
  road: 0.35, // road S rises out of the asphalt
  letters: 1.3, // "etRoute" wipes in
  settle: 2.55, // logo travels from center stage into the header
  sign: 2.95, // festival sign swings in
  qrLeft: 3.25, // fan QR peels on
  qrRight: 3.45, // staff QR peels on
} as const;

/** Horizontal split (as % of logo width) between the road "S" and the "etRoute" lettering. */
const S_SPLIT = 33.5;

/**
 * The official logo assembled from two clipped layers of the same artwork:
 * the road S rises with a green "drive" line, then the lettering wipes in.
 */
function LogoReveal({ play }: { play: boolean }) {
  const drive = [0.65, 0, 0.35, 1] as const;
  return (
    <div
      role="img"
      aria-label="SetRoute"
      className="relative w-[230px] sm:w-[320px]"
      style={{ aspectRatio: `${LOGO_ASPECT}` }}
    >
      <motion.img
        src={LOGO_SRC_2X}
        alt=""
        aria-hidden="true"
        draggable={false}
        className="absolute inset-0 h-full w-full select-none"
        initial={play ? { clipPath: `inset(100% ${100 - S_SPLIT}% 0% 0%)` } : false}
        animate={{ clipPath: `inset(0% ${100 - S_SPLIT}% 0% 0%)` }}
        transition={play ? { duration: 0.95, delay: T.road, ease: drive } : { duration: 0 }}
      />
      {play ? (
        <motion.span
          aria-hidden="true"
          className="absolute left-[3%] h-[3px] rounded-full bg-arrow"
          style={{ width: `${S_SPLIT - 6}%`, boxShadow: '0 0 12px 2px rgb(45 190 78 / 0.7)' }}
          initial={{ top: '100%', opacity: 0 }}
          animate={{ top: ['100%', '0%'], opacity: [0, 1, 1, 0] }}
          transition={{ duration: 0.95, delay: T.road, ease: drive, times: [0, 0.1, 0.85, 1] }}
        />
      ) : null}
      <motion.img
        src={LOGO_SRC_2X}
        alt=""
        aria-hidden="true"
        draggable={false}
        className="absolute inset-0 h-full w-full select-none"
        style={{ transformOrigin: `${S_SPLIT}% 55%` }}
        initial={play ? { clipPath: `inset(0% 100% 0% ${S_SPLIT}%)`, scale: 0.9 } : false}
        animate={{ clipPath: `inset(0% 0% 0% ${S_SPLIT}%)`, scale: [0.9, 1.05, 1] }}
        transition={
          play
            ? {
                clipPath: { duration: 0.75, delay: T.letters, ease: [0.16, 1, 0.3, 1] },
                scale: { duration: 0.9, delay: T.letters, ease: 'easeOut' },
              }
            : { duration: 0 }
        }
      />
    </div>
  );
}

/** Moves its child from the viewport center (scaled up) into its natural header slot. */
function CenterStage({ play, children }: { play: boolean; children: React.ReactNode }) {
  const [scope, animate] = useAnimate<HTMLDivElement>();

  useLayoutEffect(() => {
    const el = scope.current;
    if (!play || !el) return;
    const r = el.getBoundingClientRect();
    const s = Math.min(2.1, (window.innerWidth * 0.62) / r.width, (window.innerHeight * 0.5) / r.height);
    const dx = window.innerWidth / 2 - (r.left + r.width / 2);
    const dy = window.innerHeight / 2 - (r.top + r.height / 2);
    void animate(el, { x: dx, y: dy, scale: s }, { duration: 0 });
    void animate(el, { x: 0, y: 0, scale: 1 }, { duration: 0.85, delay: T.settle, ease: [0.65, 0, 0.35, 1] });
  }, [play, animate, scope]);

  return (
    <div ref={scope} className="origin-center">
      {children}
    </div>
  );
}

interface QrStickerProps {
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

function QrSticker({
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
}: QrStickerProps) {
  const dir = side === 'left' ? -1 : 1;
  const onBlue = tone === 'blue';

  return (
    <motion.section
      initial={play ? { opacity: 0, x: dir * 160, rotate: dir * 16, rotateY: dir * -60, scale: 0.9 } : false}
      animate={{ opacity: 1, x: 0, rotate: dir * -1.4, rotateY: 0, scale: 1 }}
      transition={play ? { type: 'spring', stiffness: 170, damping: 16, delay } : { duration: 0 }}
      style={{
        transformPerspective: 900,
        boxShadow: '0 0 0 5px var(--color-paper), 0 26px 40px -16px rgb(0 0 0 / 0.75)',
      }}
      className={cn(
        'relative flex flex-col items-center rounded-[26px] p-5 text-center sm:p-6',
        onBlue ? 'bg-ultramarine text-white' : 'bg-pink text-ink',
      )}
    >
      {/* peeling corner */}
      <motion.span
        aria-hidden="true"
        className="absolute top-0 right-0 h-12 w-12 origin-top-right rounded-tr-[26px]"
        style={{
          background: 'linear-gradient(225deg, transparent 50%, #d9d3c7 50%, #fbf8f2 78%)',
          filter: 'drop-shadow(-3px 3px 3px rgb(0 0 0 / 0.25))',
        }}
        initial={play ? { scale: 2.6 } : false}
        animate={{ scale: 1 }}
        transition={play ? { duration: 0.7, delay: delay + 0.15, ease: [0.16, 1, 0.3, 1] } : { duration: 0 }}
      />

      <span
        className={cn(
          'inline-flex items-center gap-2 rounded-[8px] px-3 py-1.5 text-[13px] font-extrabold tracking-[0.08em] uppercase',
          onBlue ? 'bg-paper text-ultramarine' : 'bg-ink text-pink',
        )}
      >
        {icon}
        {label}
      </span>
      <h2 className="mt-3 max-w-[22ch] text-[22px] leading-tight font-extrabold sm:text-[24px]">{title}</h2>

      {/* QR: pure #121212 on #FFFFFF quiet zone */}
      <div className="relative mt-5 overflow-hidden rounded-[18px] bg-white p-4 ring-[3px] ring-ink">
        <QRCodeSVG value={url} size={236} bgColor="#FFFFFF" fgColor="#121212" level="M" marginSize={1} />
        <span
          aria-hidden="true"
          className="anim-qr-sweep pointer-events-none absolute inset-x-0 top-0 h-[16%]"
          style={{
            background: 'linear-gradient(180deg, transparent, rgb(45 190 78 / 0.35), transparent)',
            opacity: 0,
          }}
        />
      </div>

      <div className="mt-4 inline-flex max-w-full items-center gap-2 rounded-[12px] bg-ink px-3 py-2">
        <code id={urlId} className="truncate font-mono text-[14px] font-bold text-arrow">
          {url}
        </code>
        <button
          type="button"
          onClick={onCopy}
          aria-label={copyLabel}
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[8px] bg-paper text-ink hover:bg-white cursor-pointer"
        >
          {copied ? <Check className="h-4 w-4 text-arrow-deep" strokeWidth={3} /> : <Copy className="h-4 w-4" />}
        </button>
      </div>

      <a
        href={href}
        className={cn(
          'mt-3 inline-flex min-h-[40px] items-center gap-1.5 text-[14px] font-bold underline-offset-4 hover:underline',
          onBlue ? 'text-white/90 hover:text-white' : 'text-ink/80 hover:text-ink',
        )}
      >
        <span>{hrefLabel}</span>
        <ExternalLink className="h-4 w-4" />
      </a>
    </motion.section>
  );
}

export function EntryQrPage() {
  const reduced = Boolean(useReducedMotion());
  const defaultBaseUrl = resolveDefaultBaseUrl();
  const [baseUrl, setBaseUrl] = useState<string>(defaultBaseUrl);
  const [copiedKey, setCopiedKey] = useState<'app' | 'staff' | null>(null);
  const [introRun, setIntroRun] = useState(0);
  const idleTimer = useRef<number | null>(null);

  const play = !reduced;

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

  const replay = useCallback(() => setIntroRun((r) => r + 1), []);

  // Auto-replay the intro after the projector screen sits idle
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
    <div className="relative min-h-dvh overflow-hidden text-lane">
      {/* Road edges framing the projection */}
      <div aria-hidden="true" className="pointer-events-none fixed inset-y-0 left-0 hidden w-24 lg:block">
        <div className="road-spine anim-lane-scroll absolute inset-y-0 left-6 w-14" />
      </div>
      <div aria-hidden="true" className="pointer-events-none fixed inset-y-0 right-0 hidden w-24 lg:block">
        <div className="road-spine anim-lane-scroll absolute inset-y-0 right-6 w-14" />
      </div>

      <main key={introRun} className="relative mx-auto flex min-h-dvh w-full max-w-6xl flex-col px-5 py-6 sm:px-8 lg:px-28">
        {/* Header: logo assembles center-stage, then settles up here */}
        <header className="relative z-10 flex flex-wrap items-center justify-between gap-4">
          <h1 className="m-0">
            <CenterStage play={play}>
              <LogoReveal play={play} />
            </CenterStage>
          </h1>

          <motion.div
            initial={play ? { opacity: 0, rotate: -18, y: -30 } : false}
            animate={{ opacity: 1, rotate: 2, y: 0 }}
            transition={play ? { type: 'spring', stiffness: 140, damping: 9, delay: T.sign } : { duration: 0 }}
            style={{ transformOrigin: '50% 0%' }}
            className="road-sign sign-yellow px-4 py-2.5"
          >
            <p className="text-[12px] font-extrabold tracking-[0.12em] uppercase">Ieșirea spre</p>
            <p className="font-display text-[26px] leading-none">NIBIRU Festival</p>
          </motion.div>
        </header>

        <motion.p
          initial={play ? { opacity: 0, y: 12 } : false}
          animate={{ opacity: 1, y: 0 }}
          transition={play ? { duration: 0.5, delay: T.qrLeft - 0.1 } : { duration: 0 }}
          className="relative z-10 mt-6 max-w-[46ch] text-[18px] leading-relaxed text-ink-2 sm:text-[20px]"
        >
          Scanează codul potrivit. Fanii își fac drumul între concerte, managerii
          publică cozile live. Totul se sincronizează instant.
        </motion.p>

        {/* Dual QR stickers */}
        <div className="relative z-10 mt-8 grid flex-1 grid-cols-1 items-start gap-10 md:grid-cols-2 md:gap-12">
          <QrSticker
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
          <QrSticker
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

        {/* Projection settings + replay */}
        <motion.div
          initial={play ? { opacity: 0 } : false}
          animate={{ opacity: 1 }}
          transition={play ? { delay: T.qrRight + 0.6 } : { duration: 0 }}
          className="relative z-10 mt-10 flex flex-wrap items-start justify-between gap-3"
        >
          <details className="group w-full max-w-xl rounded-[16px] bg-asphalt-raised p-1 ring-[1.5px] ring-lane/20 open:ring-lane/40">
            <summary className="flex min-h-[44px] cursor-pointer list-none items-center gap-2 rounded-[12px] px-3 text-[14px] font-bold text-lane hover:bg-asphalt-high [&::-webkit-details-marker]:hidden">
              <Settings2 className="h-4 w-4" />
              Setări proiecție (URL bază / tunel)
            </summary>
            <div className="px-3 pt-1 pb-3">
              <label htmlFor="qr-base-url-input" className="block text-[13px] font-semibold text-ink-2">
                IP local detectat automat sau lipește link-ul de tunel (ex. https://xxxx.lhr.life)
              </label>
              <div className="mt-2 flex items-center gap-2">
                <input
                  id="qr-base-url-input"
                  type="text"
                  value={baseUrl}
                  onChange={(e) => setBaseUrl(e.target.value)}
                  placeholder="http://192.168.x.x:3000 sau https://xxxx.lhr.life"
                  className="min-h-[46px] min-w-0 flex-1 rounded-[12px] bg-paper px-3.5 font-mono text-[16px] font-semibold text-ink placeholder:text-ink/45 focus:outline-none focus-visible:outline-[3px] focus-visible:outline-ultramarine"
                />
                <button
                  type="button"
                  id="qr-reset-url-btn"
                  onClick={() => setBaseUrl(defaultBaseUrl)}
                  className="inline-flex min-h-[46px] shrink-0 items-center gap-1.5 rounded-[12px] bg-paper px-3.5 text-[14px] font-extrabold text-ink hover:bg-white active:scale-[0.97] cursor-pointer"
                >
                  <RotateCcw className="h-4 w-4" />
                  <span>Reset</span>
                </button>
              </div>
            </div>
          </details>

          {!reduced ? (
            <button
              type="button"
              id="qr-replay-intro-btn"
              onClick={replay}
              className="road-sign sign-green inline-flex min-h-[48px] items-center gap-2 px-4 text-[14px] font-extrabold cursor-pointer active:scale-95"
            >
              <IconArrowRoute size={18} />
              Reia intro-ul
            </button>
          ) : null}
        </motion.div>
      </main>
    </div>
  );
}
