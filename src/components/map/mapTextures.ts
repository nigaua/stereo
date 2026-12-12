import * as THREE from 'three';

function makeCanvas(width: number, height: number): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
} {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not acquire 2D canvas context for procedural texture.');
  }
  return { canvas, ctx };
}

function configureTexture(
  canvas: HTMLCanvasElement,
  repeatX = 1,
  repeatY = 1,
  srgb = true,
): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeatX, repeatY);
  if (srgb) {
    texture.colorSpace = THREE.SRGBColorSpace;
  }
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Luminous twilight coastal festival park turf with manicured mowing bands & crisp grain.
 */
export function createGrassTexture(): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(512, 512);

  ctx.fillStyle = '#1E463D';
  ctx.fillRect(0, 0, 512, 512);

  // Subtle mowed park stripes for clear figure-ground contrast
  for (let i = 0; i < 8; i++) {
    ctx.fillStyle =
      i % 2 === 0 ? 'rgba(54, 120, 98, 0.28)' : 'rgba(15, 42, 36, 0.22)';
    ctx.fillRect(i * 64, 0, 64, 512);
  }

  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let i = 0; i < 7000; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const r = 1 + rand() * 2.2;
    const bright = rand() > 0.45;
    ctx.fillStyle = bright
      ? `rgba(88, 168, 134, ${0.1 + rand() * 0.16})`
      : `rgba(12, 34, 30, ${0.12 + rand() * 0.16})`;
    ctx.fillRect(x, y, r, r);
  }

  return configureTexture(canvas, 9, 9);
}

/**
 * Moonlit Black Sea coastal beach sand with wind-rippled grain.
 */
export function createSandTexture(): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(256, 256);

  ctx.fillStyle = '#B8A280';
  ctx.fillRect(0, 0, 256, 256);

  for (let y = 0; y < 256; y += 8) {
    ctx.fillStyle =
      y % 16 === 0 ? 'rgba(246, 229, 198, 0.16)' : 'rgba(92, 74, 52, 0.11)';
    ctx.fillRect(0, y, 256, 4);
  }

  let seed = 4242;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let i = 0; i < 3200; i++) {
    const x = rand() * 256;
    const y = rand() * 256;
    ctx.fillStyle =
      rand() > 0.45 ? 'rgba(255, 240, 212, 0.2)' : 'rgba(90, 72, 52, 0.16)';
    ctx.fillRect(x, y, 1.8, 1.8);
  }

  return configureTexture(canvas, 6, 6);
}

/**
 * High-contrast architectural festival road & coastal boardwalk textures.
 * U runs across road width (0..1), V runs along road length.
 */
export function createRoadTexture(
  kind: 'boulevard' | 'avenue' | 'path' | 'boardwalk',
): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(256, 256);

  if (kind === 'boardwalk') {
    ctx.fillStyle = '#8F6644';
    ctx.fillRect(0, 0, 256, 256);

    const plankCount = 16;
    const plankH = 256 / plankCount;
    for (let i = 0; i < plankCount; i++) {
      const y = i * plankH;
      const shade =
        i % 3 === 0 ? '#9D724E' : i % 3 === 1 ? '#825B3C' : '#946A47';
      ctx.fillStyle = shade;
      ctx.fillRect(10, y + 1, 236, plankH - 2);

      ctx.fillStyle = 'rgba(255, 232, 196, 0.12)';
      ctx.fillRect(14, y + plankH * 0.35, 228, 2);

      ctx.fillStyle = '#47301E';
      ctx.fillRect(0, y, 256, 2);
    }

    // Crisp side runner rails & warm LED accent strip
    ctx.fillStyle = '#AD7E56';
    ctx.fillRect(0, 0, 14, 256);
    ctx.fillRect(242, 0, 14, 256);
    ctx.fillStyle = 'rgba(253, 224, 130, 0.52)';
    ctx.fillRect(14, 0, 4, 256);
    ctx.fillRect(238, 0, 4, 256);

    return configureTexture(canvas, 1, 1);
  }

  // Halftone asphalt pavement matching the logo's road "S"
  const baseColor =
    kind === 'boulevard' ? '#2B2B2E' : kind === 'avenue' ? '#303033' : '#363639';
  ctx.fillStyle = baseColor;
  ctx.fillRect(0, 0, 256, 256);

  // Architectural cobblestone / granite paver pattern
  const cols = kind === 'path' ? 4 : 6;
  const rows = 8;
  const cw = 256 / cols;
  const rh = 256 / rows;

  for (let r = 0; r < rows; r++) {
    const offset = r % 2 === 0 ? 0 : cw * 0.5;
    for (let c = -1; c <= cols; c++) {
      const x = c * cw + offset;
      const y = r * rh;
      const alt = (r * 7 + c * 3) % 3;
      ctx.fillStyle =
        alt === 0
          ? 'rgba(226, 232, 240, 0.08)'
          : alt === 1
            ? 'rgba(15, 23, 42, 0.12)'
            : 'rgba(148, 163, 184, 0.06)';
      ctx.fillRect(x + 1, y + 1, cw - 2, rh - 2);
    }
  }

  // Surface texture grain
  let seed = kind === 'boulevard' ? 901 : kind === 'avenue' ? 505 : 202;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 1200; i++) {
    ctx.fillStyle =
      rand() > 0.5 ? 'rgba(241, 245, 249, 0.08)' : 'rgba(15, 23, 42, 0.12)';
    ctx.fillRect(rand() * 256, rand() * 256, 2, 2);
  }

  // Halftone dot screen (like the printed road in the logo)
  for (let hy = 2; hy < 256; hy += 6) {
    for (let hx = 2 + ((hy / 6) % 2) * 3; hx < 256; hx += 6) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.07)';
      ctx.beginPath();
      ctx.arc(hx, hy, 1.1, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Bright sidewalk shoulders & crisp white edge lines
  ctx.fillStyle = '#5A5853';
  ctx.fillRect(0, 0, 16, 256);
  ctx.fillRect(240, 0, 16, 256);

  ctx.fillStyle =
    kind === 'boulevard'
      ? 'rgba(242, 239, 232, 0.95)'
      : 'rgba(242, 239, 232, 0.78)';
  ctx.fillRect(20, 0, 6, 256);
  ctx.fillRect(230, 0, 6, 256);

  // White dashed lane markings (the logo's road dashes)
  if (kind === 'boulevard') {
    ctx.fillStyle = 'rgba(242, 239, 232, 0.95)';
    for (let y = 10; y < 256; y += 64) {
      ctx.fillRect(122, y, 12, 36);
    }
  } else if (kind === 'avenue') {
    ctx.fillStyle = 'rgba(242, 239, 232, 0.8)';
    for (let y = 14; y < 256; y += 64) {
      ctx.fillRect(124, y, 8, 30);
    }
  } else {
    ctx.fillStyle = 'rgba(242, 239, 232, 0.55)';
    for (let y = 18; y < 256; y += 64) {
      ctx.fillRect(125, y, 6, 22);
    }
  }

  return configureTexture(canvas, 1, 1);
}

/**
 * Circular Central Plaza architectural compass stone medallion texture.
 */
export function createPlazaTexture(): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(512, 512);
  const cx = 256;
  const cy = 256;

  ctx.fillStyle = '#2E2E31';
  ctx.fillRect(0, 0, 512, 512);

  const rings = [
    { r: 248, fill: '#F2EFE8' },
    { r: 236, fill: '#2B2B2E' },
    { r: 192, fill: '#353538' },
    { r: 144, fill: '#2A2A2D' },
    { r: 96, fill: '#38383B' },
    { r: 54, fill: '#1F1F22' },
  ];
  for (const ring of rings) {
    ctx.beginPath();
    ctx.arc(cx, cy, ring.r, 0, Math.PI * 2);
    ctx.fillStyle = ring.fill;
    ctx.fill();
  }

  ctx.strokeStyle = 'rgba(203, 213, 225, 0.32)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * 54, cy + Math.sin(a) * 54);
    ctx.lineTo(cx + Math.cos(a) * 234, cy + Math.sin(a) * 234);
    ctx.stroke();
  }

  ctx.strokeStyle = 'rgba(255, 62, 142, 0.85)';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(cx, cy, 144, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(45, 190, 78, 0.95)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(cx, cy, 62, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = 'rgba(255, 62, 142, 0.32)';
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * 140, cy + Math.sin(a) * 140);
    ctx.lineTo(cx + Math.cos(a + 0.14) * 66, cy + Math.sin(a + 0.14) * 66);
    ctx.lineTo(cx + Math.cos(a - 0.14) * 66, cy + Math.sin(a - 0.14) * 66);
    ctx.closePath();
    ctx.fill();
  }

  return configureTexture(canvas, 1, 1);
}

/**
 * Luminous Black Sea coastal twilight water surface with moonlit wave crests.
 */
export function createWaterTexture(): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(512, 512);

  const grad = ctx.createLinearGradient(0, 0, 512, 512);
  grad.addColorStop(0, '#104973');
  grad.addColorStop(0.5, '#0D3D63');
  grad.addColorStop(1, '#155A88');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  for (let y = 0; y < 512; y += 20) {
    ctx.strokeStyle =
      y % 40 === 0 ? 'rgba(125, 211, 252, 0.28)' : 'rgba(186, 230, 253, 0.14)';
    ctx.lineWidth = y % 40 === 0 ? 3.5 : 2;
    ctx.beginPath();
    for (let x = 0; x <= 512; x += 16) {
      const wy = y + Math.sin((x / 512) * Math.PI * 4 + y * 0.06) * 4.5;
      if (x === 0) ctx.moveTo(x, wy);
      else ctx.lineTo(x, wy);
    }
    ctx.stroke();
  }

  let seed = 777;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 480; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const w = 5 + rand() * 16;
    ctx.fillStyle = `rgba(224, 242, 254, ${0.08 + rand() * 0.16})`;
    ctx.fillRect(x, y, w, 1.8);
  }

  return configureTexture(canvas, 12, 12);
}

/**
 * Vivid stage LED screen canvas texture (equalizer graphics + bold stage title).
 */
export function createStageScreenTexture(
  title: string,
  accentHex: string,
  secondaryHex: string,
): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(512, 256);

  const bg = ctx.createLinearGradient(0, 0, 0, 256);
  bg.addColorStop(0, '#091022');
  bg.addColorStop(1, '#0F1B33');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 256);

  ctx.fillStyle = 'rgba(255,255,255,0.04)';
  for (let y = 0; y < 256; y += 8) {
    ctx.fillRect(0, y, 512, 1);
  }

  const barCount = 24;
  const barW = 512 / barCount;
  for (let i = 0; i < barCount; i++) {
    const wave =
      0.28 +
      0.56 * Math.abs(Math.sin(i * 0.45 + 0.6)) * (1 - Math.abs(i - 11.5) / 14);
    const barH = wave * 180;
    const grad = ctx.createLinearGradient(0, 256 - barH, 0, 256);
    grad.addColorStop(0, secondaryHex);
    grad.addColorStop(1, accentHex);
    ctx.fillStyle = grad;
    ctx.globalAlpha = 0.78;
    ctx.fillRect(i * barW + 3, 256 - barH, barW - 6, barH);
  }
  ctx.globalAlpha = 1;

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '400 58px "Bagel Fat One", system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = accentHex;
  ctx.shadowBlur = 18;
  ctx.fillText(title.toUpperCase(), 256, 114);
  ctx.shadowBlur = 0;

  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, 504, 248);

  const tex = configureTexture(canvas, 1, 1);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

/**
 * Crisp illuminated building fascia / rooftop marquee sign texture.
 */
export function createSignTexture(
  label: string,
  accentHex: string,
  bgHex = '#0C1426',
  subLabel?: string,
): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(512, 128);

  ctx.fillStyle = bgHex;
  ctx.fillRect(0, 0, 512, 128);

  ctx.fillStyle = accentHex;
  ctx.fillRect(0, 0, 512, 10);
  ctx.fillRect(0, 118, 512, 10);

  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 4;
  ctx.strokeRect(6, 6, 500, 116);

  ctx.fillStyle = '#F8FAFC';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = accentHex;
  ctx.shadowBlur = 14;
  ctx.font = subLabel
    ? '800 44px "Overpass Variable", system-ui, -apple-system, sans-serif'
    : '800 56px "Overpass Variable", system-ui, -apple-system, sans-serif';
  ctx.fillText(label.toUpperCase(), 256, subLabel ? 52 : 66);

  if (subLabel) {
    ctx.shadowBlur = 0;
    ctx.fillStyle = accentHex;
    ctx.font = '700 22px "Overpass Mono", ui-monospace, SFMono-Regular, monospace';
    ctx.fillText(subLabel.toUpperCase(), 256, 94);
  }

  const tex = configureTexture(canvas, 1, 1);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

/**
 * Entrance-gate marquee carrying the official SetRoute logo artwork.
 * Canvas aspect matches the 6.8 × 1.1 sign plane so the logo isn't stretched.
 */
export function createLogoSignTexture(onReady?: () => void): THREE.CanvasTexture {
  const W = 1024;
  const H = 166;
  const { canvas, ctx } = makeCanvas(W, H);

  ctx.fillStyle = '#121212';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#FF3E8E';
  ctx.fillRect(0, 0, W, 8);
  ctx.fillRect(0, H - 8, W, 8);

  ctx.textBaseline = 'middle';
  ctx.font = '800 30px "Overpass Variable", system-ui, sans-serif';
  ctx.fillStyle = '#F2EFE8';
  ctx.textAlign = 'left';
  ctx.fillText('NIBIRU', 40, H / 2);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#2DBE4E';
  ctx.fillText('QR ENTRY →', W - 40, H / 2);

  const tex = configureTexture(canvas, 1, 1);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;

  if (typeof Image !== 'undefined') {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      const h = H - 26;
      const w = h * (img.naturalWidth / img.naturalHeight);
      ctx.drawImage(img, (W - w) / 2, 13, w, h);
      tex.needsUpdate = true;
      onReady?.();
    };
    img.src = '/brand/setroute-logo-480.webp';
  }

  return tex;
}

/**
 * Striped market-stall awning texture for food trucks & festival booths.
 */
export function createAwningTexture(
  stripeA: string,
  stripeB: string,
): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(256, 128);
  const stripes = 8;
  const sw = 256 / stripes;
  for (let i = 0; i < stripes; i++) {
    ctx.fillStyle = i % 2 === 0 ? stripeA : stripeB;
    ctx.fillRect(i * sw, 0, sw, 128);
  }
  const grad = ctx.createLinearGradient(0, 96, 0, 128);
  grad.addColorStop(0, 'rgba(0,0,0,0)');
  grad.addColorStop(1, 'rgba(0,0,0,0.3)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 96, 256, 32);

  return configureTexture(canvas, 1, 1);
}

/**
 * Radial additive light pool texture for streetlamps, plazas, and live venue beacons.
 */
export function createGlowTexture(
  innerColor: string,
  midColor = 'rgba(255,255,255,0.18)',
): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(128, 128);
  const grad = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
  grad.addColorStop(0, innerColor);
  grad.addColorStop(0.42, midColor);
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);

  const tex = configureTexture(canvas, 1, 1);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

/**
 * Repeating luminous chevron/pulse flow texture for 3D animated walking routes.
 */
export function createRouteFlowTexture(
  primaryHex: string,
  brightHex: string,
): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(256, 64);

  ctx.fillStyle = primaryHex;
  ctx.fillRect(0, 0, 256, 64);

  for (let x = 0; x < 256; x += 64) {
    const grad = ctx.createLinearGradient(x, 0, x + 46, 0);
    grad.addColorStop(0, 'rgba(255,255,255,0)');
    grad.addColorStop(0.55, brightHex);
    grad.addColorStop(1, '#FFFFFF');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(x + 8, 6);
    ctx.lineTo(x + 36, 6);
    ctx.lineTo(x + 54, 32);
    ctx.lineTo(x + 36, 58);
    ctx.lineTo(x + 8, 58);
    ctx.lineTo(x + 26, 32);
    ctx.closePath();
    ctx.fill();
  }

  return configureTexture(canvas, 1, 1);
}
