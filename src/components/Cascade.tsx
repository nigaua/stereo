import { useEffect, useRef } from 'react';

// Pairs of cubic rails follow the visible faces of the chrome in the original poster.
// Each pair is ordered from the high point towards the lower outlet.
type Rail = [number, number, number, number, number, number, number, number];
const faces: [Rail, Rail][] = [
  [
    [861, 210, 840, -67, 245, 168, 454, 489],
    [845, 211, 796, 67, 290, 344, 456, 482],
  ],
  [
    [594, 343, 424, 462, 466, 644, 759, 739],
    [588, 438, 517, 515, 714, 642, 778, 661],
  ],
  [
    [987, 398, 1074, 449, 1069, 497, 1017, 522],
    [987, 438, 1009, 468, 1020, 499, 1003, 524],
  ],
  [
    [1049, 506, 989, 559, 790, 554, 765, 706],
    [1045, 531, 1028, 590, 966, 618, 981, 660],
  ],
  [
    [765, 706, 744, 833, 865, 902, 1091, 821],
    [981, 660, 1000, 694, 1057, 695, 1091, 694],
  ],
  [
    [1091, 821, 1248, 765, 1402, 666, 1536, 693],
    [1091, 694, 1271, 621, 1362, 538, 1536, 505],
  ],
];
function point(r: Rail, t: number, i: number) {
  const s = 1 - t;
  return s * s * s * r[i] + 3 * s * s * t * r[i + 2] + 3 * s * t * t * r[i + 4] + t * t * t * r[i + 6];
}
// A travelling highlight narrows to a point at both ends. Adjacent
// strands advance at slightly different rates across each curved surface.
function filament(a: Rail, b: Rail, k: number) {
  const samples = Array.from({ length: 121 }, (_, i) => {
    const t = i / 120;
    const p = (axis: number) => point(a, t, axis) * (1 - k) + point(b, t, axis) * k;
    return [p(0), p(1)];
  });
  const len = [0];
  for (let i = 1; i < samples.length; i++) {
    len.push(
      len[i - 1] + Math.hypot(samples[i][0] - samples[i - 1][0], samples[i][1] - samples[i - 1][1]),
    );
  }
  return (ctx: CanvasRenderingContext2D, offset: number, width: number, spread: number) => {
    ctx.beginPath();
    for (let i = 1; i < samples.length - 1; i++) {
      const d = (len[i] + offset) % 286;
      if (d > spread) continue;
      const r =
        width *
        Math.sin((Math.PI * d) / spread) ** 2 *
        Math.min(1, len[i] / 32, (len[120] - len[i]) / 32);
      const [x, y] = samples[i];
      const dx = samples[i + 1][0] - x,
        dy = samples[i + 1][1] - y;
      const scale = r / Math.max(0.01, Math.hypot(dx, dy));
      if (d <= len[i] - len[i - 1] || i === 1) ctx.moveTo(x, y);
      ctx.lineTo(x + dy * scale, y - dx * scale);
      if (i === 119 || d + len[i + 1] - len[i] > spread) {
        ctx.lineTo(x, y);
        for (let l = i - 1; l > 0 && len[i] - len[l] < d; l--) ctx.lineTo(samples[l][0], samples[l][1]);
        ctx.closePath();
      }
    }
    ctx.fill();
  };
}

export function Cascade() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const currents = faces.map(([a, b], j) =>
      Array.from({ length: 34 }, (_, n) => {
        const k = 0.075 + (0.85 * (n + 1)) / 35;
        return {
          path: filament(a, b, k),
          rate: 0.8 + 0.4 * Math.sin(k * Math.PI),
          phase: 52 * Math.sin(n * 0.24) + j * 124 + n * 2,
          wide: n % 5 === 0,
        };
      }),
    );
    let frame = 0,
      previous = -1;
    const draw = () => {
      frame = 0;
      const distance = reduced.matches ? 0 : Math.max(0, window.scrollY);
      if (previous === distance) return;
      previous = distance;
      ctx.clearRect(0, 0, 1536, 782);
      if (!distance || canvas.getBoundingClientRect().bottom <= 0) return;
      ctx.save();
      ctx.translate(0, -70);
      const strength = Math.min(distance / 80, 1);
      currents.forEach((strands) =>
        strands.forEach(({ path, rate, phase, wide }, n) => {
          const offset = 286 - ((distance * rate * 1.18) % 286) + phase + 286;
          ctx.globalAlpha = strength * (wide ? 0.39 : 0.67);
          ctx.fillStyle = n % 11 === 0 ? '#ff8b36' : '#fff';
          path(ctx, offset, wide ? 8 : 2.2, wide ? 140 : 95);
          ctx.globalAlpha = strength * 0.37;
          ctx.fillStyle = '#08090b';
          path(ctx, offset + 62, wide ? 7 : 2.5, 110);
        }),
      );
      ctx.restore();
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(draw);
    };
    window.addEventListener('scroll', schedule, { passive: true });
    reduced.addEventListener('change', schedule);
    schedule();
    return () => {
      window.removeEventListener('scroll', schedule);
      reduced.removeEventListener('change', schedule);
      cancelAnimationFrame(frame);
    };
  }, []);
  return (
    <h1 className="cascade">
      <img src="/brand/cascade.png" alt="SetRoute" fetchPriority="high" />
      <canvas aria-hidden="true" width="1536" height="782" ref={ref} />
    </h1>
  );
}
