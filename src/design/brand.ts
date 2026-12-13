import type { FestivalStage } from '@/data/mockLineup';
import type { VenueCategory } from '@/data/mockVenues';

/**
 * Strictly logo-pure 5-ink palette for canvas / Three.js / inline SVG use.
 * Mirrors @theme in src/index.css: Paper, Xerox Ink, Hot Pink, Ultramarine, Route Green.
 */
export const BRAND = {
  paperBg: '#F5F0E4',
  paper: '#FFFDF8',
  paperDim: '#EAE3D3',
  tape: '#EFE4C6',
  asphalt: '#141414',
  asphaltRaised: '#23211F',
  asphaltHigh: '#34312D',
  lane: '#FFFDF8',
  ink: '#141414',
  ink2: '#4B463E',
  pink: '#FF3E8E',
  pinkDeep: '#D61B68',
  pinkSoft: '#FFD6E8',
  ultramarine: '#2E33E6',
  ultramarineSoft: '#DFE2FF',
  arrow: '#2DBE4E',
  arrowDeep: '#1A8A34',
  arrowSoft: '#D2F6DA',
  /* Legacy keys mapped strictly into the 5 logo inks */
  signal: '#FF3E8E',
  mint: '#FFD6E8',
  stop: '#D61B68',
} as const;

export type BrandTone =
  | 'paper'
  | 'paper-blue'
  | 'pink'
  | 'pink-soft'
  | 'green'
  | 'blue'
  | 'ink'
  | 'stop'
  | 'asphalt';

/** Tailwind classes per tone: face, primary ink, and tinted secondary text. */
export const TONE_CLASSES: Record<BrandTone, { face: string; text: string; sub: string }> = {
  paper: { face: 'bg-paper', text: 'text-ink', sub: 'text-ink-2' },
  'paper-blue': { face: 'bg-paper', text: 'text-ultramarine', sub: 'text-ultramarine/80' },
  pink: { face: 'bg-pink', text: 'text-ink', sub: 'text-ink/80' },
  'pink-soft': { face: 'bg-pink-soft', text: 'text-ink', sub: 'text-ink/80' },
  green: { face: 'bg-arrow', text: 'text-ink', sub: 'text-ink/80' },
  blue: { face: 'bg-ultramarine', text: 'text-paper', sub: 'text-paper/85' },
  ink: { face: 'bg-ink', text: 'text-paper', sub: 'text-paper/80' },
  stop: { face: 'bg-pink-deep', text: 'text-paper', sub: 'text-paper/85' },
  asphalt: { face: 'bg-ink', text: 'text-paper', sub: 'text-paper/80' },
};

export interface StageBrand {
  tone: BrandTone;
  hex: string;
  short: string;
  /** Tailwind classes for a small stage sign chip */
  chip: string;
}

/** 3 stages separated cleanly using ONLY Hot Pink, Ultramarine, and Xerox Black ink. */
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
    chip: 'bg-ultramarine text-paper',
  },
  'Pulse Stage': {
    tone: 'ink',
    hex: BRAND.ink,
    short: 'PULSE',
    chip: 'bg-ink text-paper',
  },
};

export interface CategoryBrand {
  tone: BrandTone;
  hex: string;
  label: string;
  chip: string;
}

/** 5 categories differentiated strictly through the 5 logo inks + print treatments. */
export const CATEGORY_BRAND: Record<VenueCategory, CategoryBrand> = {
  food: {
    tone: 'pink',
    hex: BRAND.pink,
    label: 'Food',
    chip: 'bg-pink text-ink',
  },
  entertainment: {
    tone: 'blue',
    hex: BRAND.ultramarine,
    label: 'Entertainment',
    chip: 'bg-ultramarine text-paper',
  },
  toilet: {
    tone: 'paper-blue',
    hex: BRAND.paper,
    label: 'Toalete',
    chip: 'bg-paper text-ultramarine ring-ultramarine',
  },
  drinks: {
    tone: 'pink-soft',
    hex: BRAND.pinkSoft,
    label: 'Bar & Chill',
    chip: 'bg-pink-soft text-ink',
  },
  merch: {
    tone: 'ink',
    hex: BRAND.ink,
    label: 'Merch',
    chip: 'bg-ink text-pink',
  },
};

/** Deterministic sticker tilt in degrees (-max..+max) derived from an id. */
export function tiltFor(id: string, max = 1.5): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const unit = ((h >>> 0) % 1000) / 1000;
  return Number(((unit * 2 - 1) * max).toFixed(2));
}
