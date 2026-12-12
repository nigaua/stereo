export type FestivalStage = 'Main Stage' | 'Side Stage' | 'Pulse Stage';

export type StageFilter = 'Toate scenele' | FestivalStage;

export const STAGE_FILTERS: readonly StageFilter[] = [
  'Toate scenele',
  'Main Stage',
  'Side Stage',
  'Pulse Stage',
] as const;

export interface ArtistSet {
  id: string;
  artistName: string;
  genre: string;
  stage: FestivalStage;
  startHHMM: string;
  endHHMM: string;
  /** Chronological minutes from festival day start: 16:00 = 960, 00:00 = 1440, 03:00 = 1620 */
  startMinutes: number;
  endMinutes: number;
  isHeadliner?: boolean;
}

/**
 * Converts HH:MM to chronological festival-day minutes where post-midnight hours
 * (00:00 – 05:59) come strictly AFTER 23:59 (e.g., 16:00 = 960, 00:15 = 1455, 03:00 = 1620).
 */
export function toFestivalMinutes(hhmm: string): number {
  const match = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!match) {
    throw new Error(`Invalid HH:MM time: ${hhmm}`);
  }
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  const adjustedHours = hours < 6 ? hours + 24 : hours;
  return adjustedHours * 60 + minutes;
}

interface RawArtistSeed {
  id: string;
  artistName: string;
  genre: string;
  stage: FestivalStage;
  startHHMM: string;
  endHHMM: string;
  isHeadliner?: boolean;
}

const RAW_LINEUP: RawArtistSeed[] = [
  {
    id: 'kairo-sunset',
    artistName: 'KAIRO SUNSET',
    genre: 'Afro House / Warm-Up',
    stage: 'Pulse Stage',
    startHHMM: '16:00',
    endHHMM: '16:45',
  },
  {
    id: 'mira-the-crew',
    artistName: 'MIRA & THE CREW',
    genre: 'Alt R&B / Urban Live',
    stage: 'Side Stage',
    startHHMM: '16:30',
    endHHMM: '17:15',
  },
  {
    id: 'yung-drift',
    artistName: 'YUNG DRIFT',
    genre: 'Trap / New Wave',
    stage: 'Main Stage',
    startHHMM: '17:00',
    endHHMM: '17:50',
  },
  {
    id: 'solaris-collective',
    artistName: 'SOLARIS COLLECTIVE',
    genre: 'Melodic House / Live Synth',
    stage: 'Pulse Stage',
    startHHMM: '17:30',
    endHHMM: '18:20',
  },
  {
    id: 'delia-vex',
    artistName: 'DELIA VEX',
    genre: 'Urban Pop / Live Band',
    stage: 'Main Stage',
    startHHMM: '18:00',
    endHHMM: '18:45',
  },
  // MANDATORY ANCHOR SLOT #1
  {
    id: 'nova-k-bassline',
    artistName: 'NOVA K & BASSLINE',
    genre: 'Live Trap / Urban',
    stage: 'Side Stage',
    startHHMM: '18:45',
    endHHMM: '19:30',
  },
  {
    id: 'kinetik',
    artistName: 'KINETIK',
    genre: 'Bass House / UKG',
    stage: 'Pulse Stage',
    startHHMM: '19:00',
    endHHMM: '19:50',
  },
  {
    id: 'raven-808',
    artistName: 'RAVEN 808',
    genre: 'Hip-Hop / Grime',
    stage: 'Side Stage',
    startHHMM: '19:35',
    endHHMM: '20:20',
  },
  // MANDATORY ANCHOR SLOT #2
  {
    id: 'travis-wave',
    artistName: 'TRAVIS WAVE',
    genre: 'Trap / Hip-Hop',
    stage: 'Main Stage',
    startHHMM: '20:30',
    endHHMM: '21:45',
    isHeadliner: true,
  },
  {
    id: 'luna-noir',
    artistName: 'LUNA NOIR',
    genre: 'Hard Groove / Techno',
    stage: 'Pulse Stage',
    startHHMM: '21:00',
    endHHMM: '22:00',
  },
  {
    id: 'azteca-ro',
    artistName: 'AZTECA RO',
    genre: 'Rap / Boom-Bap',
    stage: 'Side Stage',
    startHHMM: '21:50',
    endHHMM: '22:40',
  },
  {
    id: 'saint-jade',
    artistName: 'SAINT JADE',
    genre: 'Hip-Hop / Arena Live',
    stage: 'Main Stage',
    startHHMM: '22:45',
    endHHMM: '23:45',
    isHeadliner: true,
  },
  {
    id: 'vortex-b2b-niko',
    artistName: 'VORTEX B2B NIKO',
    genre: 'Drum & Bass / Jungle',
    stage: 'Pulse Stage',
    startHHMM: '23:00',
    endHHMM: '00:00',
  },
  {
    id: 'kobra-x',
    artistName: 'KOBRA X',
    genre: 'Electronic / Trap',
    stage: 'Main Stage',
    startHHMM: '00:15',
    endHHMM: '01:15',
    isHeadliner: true,
  },
  {
    id: 'nightshift-live',
    artistName: 'NIGHTSHIFT LIVE',
    genre: 'Drill / Urban Night',
    stage: 'Side Stage',
    startHHMM: '01:00',
    endHHMM: '02:00',
  },
  {
    id: 'echo-zero',
    artistName: 'ECHO ZERO',
    genre: 'Closing Techno / Afterhours',
    stage: 'Pulse Stage',
    startHHMM: '02:00',
    endHHMM: '03:00',
  },
];

export const MOCK_LINEUP: ArtistSet[] = RAW_LINEUP.map((item) => ({
  ...item,
  startMinutes: toFestivalMinutes(item.startHHMM),
  endMinutes: toFestivalMinutes(item.endHHMM),
})).sort((a, b) => a.startMinutes - b.startMinutes || a.endMinutes - b.endMinutes);
