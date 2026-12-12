import type { FestivalStage } from '@/data/mockLineup';
import type { VenueCategory } from '@/data/mockVenues';

/** Raw brand colors for canvas / Three.js / inline SVG use. Mirrors @theme in index.css. */
export const BRAND = {
  asphalt: '#121212',
  asphaltRaised: '#1C1C1E',
  asphaltHigh: '#2A2A2D',
  paper: '#FBF8F2',
  lane: '#F2EFE8',
  ink: '#121212',
  ink2: '#A8A39A',
  pink: '#FF3E8E',
  pinkDeep: '#E0206F',
  ultramarine: '#2E33E6',
  arrow: '#2DBE4E',
  arrowDeep: '#1F9A3B',
  signal: '#FFD23F',
  mint: '#7CF0A6',
  stop: '#FF5A1F',
} as const;

export type BrandTone = 'paper' | 'pink' | 'green' | 'yellow' | 'blue' | 'mint' | 'stop' | 'asphalt';

/** Tailwind classes per tone: face, text, and an accent for icons/numbers. */
export const TONE_CLASSES: Record<BrandTone, { face: string; text: string; sub: string }> = {
  paper: { face: 'bg-paper', text: 'text-ink', sub: 'text-ink/70' },
  pink: { face: 'bg-pink', text: 'text-ink', sub: 'text-ink/75' },
  green: { face: 'bg-arrow', text: 'text-ink', sub: 'text-ink/75' },
  yellow: { face: 'bg-signal', text: 'text-ink', sub: 'text-ink/75' },
  blue: { face: 'bg-ultramarine', text: 'text-white', sub: 'text-white/80' },
  mint: { face: 'bg-mint', text: 'text-ink', sub: 'text-ink/75' },
  stop: { face: 'bg-stop', text: 'text-ink', sub: 'text-ink/75' },
  asphalt: { face: 'bg-asphalt-raised', text: 'text-lane', sub: 'text-ink-2' },
};

export interface StageBrand {
  tone: BrandTone;
  hex: string;
  short: string;
  /** Tailwind classes for a small stage sign chip */
  chip: string;
}

export const STAGE_BRAND: Record<FestivalStage, StageBrand> = {
  'Main Stage': {
    tone: 'pink',
    hex: BRAND.pink,
    short: 'MAIN',
    chip: 'bg-pink text-ink',
  },
  'Side Stage': {
    tone: 'blue',
    hex: BRAND.ultramarine,
    short: 'SIDE',
    chip: 'bg-ultramarine text-white',
  },
  'Pulse Stage': {
    tone: 'yellow',
    hex: BRAND.signal,
    short: 'PULSE',
    chip: 'bg-signal text-ink',
  },
};

export interface CategoryBrand {
  tone: BrandTone;
  hex: string;
  label: string;
  chip: string;
}

export const CATEGORY_BRAND: Record<VenueCategory, CategoryBrand> = {
  food: { tone: 'yellow', hex: BRAND.signal, label: 'Food', chip: 'bg-signal text-ink' },
  entertainment: {
    tone: 'blue',
    hex: BRAND.ultramarine,
    label: 'Entertainment',
    chip: 'bg-ultramarine text-white',
  },
  toilet: { tone: 'paper', hex: BRAND.paper, label: 'Toalete', chip: 'bg-paper text-ultramarine' },
  drinks: { tone: 'mint', hex: BRAND.mint, label: 'Bar & Chill', chip: 'bg-mint text-ink' },
  merch: { tone: 'pink', hex: BRAND.pink, label: 'Merch', chip: 'bg-pink text-ink' },
};

/** Deterministic sticker tilt in degrees (-max..+max) derived from an id. */
export function tiltFor(id: string, max = 1.6): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const unit = ((h >>> 0) % 1000) / 1000; // 0..1
  return Number(((unit * 2 - 1) * max).toFixed(2));
}
