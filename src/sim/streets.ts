import { isEnding } from './eras.ts';
import { cityScale, drivenAway, economyAt } from './finance.ts';
import { covers, districtOf, stationsOf } from './needs.ts';
import { clamp, hash } from './random.ts';
import type { CityState, Lot } from './types.ts';
import { hardship } from './utilities.ts';

/** Street services: cleaning, shelters and neighbourhood policing. Percent of what a city usually spends. */
export const CARE = { lowest: 0, usual: 100, highest: 150, step: 25 } as const;

/** Streets slip faster than they recover. */
const WORSEN = 1 / 170;
const RECOVER = 1 / 260;
const WORKERS = 0.48;

/** The share of people who want a job and cannot find one. */
export const jobless = ({ population, jobs }: Pick<CityState, 'population' | 'jobs'>): number =>
  population === 0 ? 0 : clamp(1 - (jobs.commercial + jobs.industrial) / (population * WORKERS), 0, 1);

/** Where neglect is heading: the pressures of a big city, less what is spent on easing them. */
export const neglectAhead = (state: CityState, paid: number): number => {
  if (isEnding(state)) return 0;
  const slump = clamp((1 - economyAt(state)) * 4, 0, 1);
  const pressure = 0.7 + 0.6 * jobless(state) + 0.22 * slump;
  const eased = 0.62 * (state.care / CARE.usual) * paid;
  return clamp((pressure - eased + hardship(state)) * cityScale(state.population), 0, 1);
};

/** Moves neglect on by a day. `paid` is the share of today's bills the city could cover. */
export const stepNeglect = (state: CityState, paid: number): number => {
  const gap = neglectAhead(state, paid) - state.neglect;
  const next = state.neglect + gap * (gap > 0 ? WORSEN : RECOVER);
  return next < 0.0005 ? 0 : next;
};

/** People sleeping rough. */
export const homelessIn = ({ population, neglect }: Pick<CityState, 'population' | 'neglect'>): number =>
  Math.round(population * (0.0008 * cityScale(population) + 0.017 * neglect ** 1.2));

/** How run down any place is, 0 to 1. Some districts fare worse, as do those far from a police station. */
export const surveyStreets = (
  state: Pick<CityState, 'seed' | 'lots' | 'neglect'>,
): ((at: Pick<Lot, 'x' | 'z'>) => number) => {
  if (state.neglect < 0.02) return () => 0;
  const police = stationsOf(state.lots, 'police');
  return (at) => {
    const luck = 0.6 + 0.8 * hash(state.seed, districtOf(at), 941);
    return clamp(state.neglect * luck * (covers(police, 'police', at) ? 1 : 1.4) * 1.2, 0, 1);
  };
};

export const squalorAt = (
  state: Pick<CityState, 'seed' | 'lots' | 'neglect'>,
  at: Pick<Lot, 'x' | 'z'>,
): number => surveyStreets(state)(at);

/** How long the police stay at each incident. */
const INCIDENT_DAYS = 8;
const MOST_INCIDENTS = 5;

/** Buildings with a crime to look into today. */
export const crimeScenes = (state: CityState): readonly Lot[] => {
  if (state.neglect < 0.05) return [];
  const window = Math.floor(state.day / INCIDENT_DAYS);
  const squalor = surveyStreets(state);
  return state.lots
    .filter((lot) => lot.status === 'active' && lot.zone !== 'park' && lot.zone !== 'service')
    .filter((lot) => {
      const roll = hash(state.seed, window, lot.id, 942);
      return roll < 0.03 && roll < squalor(lot) * 0.03;
    })
    .slice(0, MOST_INCIDENTS);
};

const SHUT_ABOVE = 0.42;
const REOPEN_BELOW = 0.3;

/** Whether high taxes have made whoever is here want to leave. The same places go each time. */
export const isPricedOut = (state: CityState, lot: Lot): boolean =>
  hash(state.seed, lot.id, 944) < drivenAway(state);

/**
 * Homes and businesses empty when taxes are high, and shops also give up in run-down areas.
 * They come back once things improve.
 */
export const occupancyToday = (state: CityState, lot: Lot): Lot => {
  if (lot.zone === 'park' || lot.zone === 'service') return lot;
  const roll = hash(state.seed, state.day, lot.id, 943);
  if (roll > 0.012) return lot;
  if (isPricedOut(state, lot)) return lot.shut || roll > 0.004 ? lot : { ...lot, shut: true };
  const squalor = lot.zone === 'commercial' ? squalorAt(state, lot) : 0;
  if (lot.shut) {
    if (squalor > REOPEN_BELOW) return lot;
    const { shut: _, ...open } = lot;
    return open;
  }
  return squalor > SHUT_ABOVE && roll < (squalor - SHUT_ABOVE) * 0.004 ? { ...lot, shut: true } : lot;
};

const shutIn = (lots: readonly Lot[], test: (lot: Lot) => boolean): number =>
  lots.reduce((n, lot) => (lot.shut && test(lot) ? n + 1 : n), 0);
export const shutShops = ({ lots }: Pick<CityState, 'lots'>): number =>
  shutIn(lots, (lot) => lot.zone !== 'residential');
export const emptyHomes = ({ lots }: Pick<CityState, 'lots'>): number =>
  shutIn(lots, (lot) => lot.zone === 'residential');

export const STREET_WORDS = [
  'Clean and safe',
  'A little untidy',
  'Run down',
  'Struggling',
  'In crisis',
] as const;
const STEPS = [0.1, 0.25, 0.42, 0.62] as const;
/** 0 (clean) to 4 (crisis). */
export const streetLevel = (neglect: number): number => STEPS.filter((step) => neglect >= step).length;

const WORSE = [
  '',
  'Bins are not being emptied as often, and people have noticed.',
  'Tents have appeared in the parks. Shelters say they are full.',
  'Shops are closing and crime is up. Residents want more spent on street services.',
  'The streets are in crisis: rubbish, tents and shuttered shops across the city.',
] as const;
const BETTER = [
  'The streets are clean, and shelters have room to spare.',
  'Street crews are catching up. Some shops have reopened.',
  'Things are slowly improving on the streets.',
  'Help is starting to reach the worst streets.',
] as const;

/** News when life on the streets, or the economy, takes a turn. */
export const streetNews = (before: CityState, after: CityState): readonly string[] => {
  if (isEnding(after)) return [];
  const [was, is] = [streetLevel(before.neglect), streetLevel(after.neglect)];
  const [then, now] = [economyAt(before), economyAt(after)];
  return [
    ...(is > was ? [WORSE[is] ?? ''] : is < was ? [BETTER[is] ?? ''] : []),
    ...(then >= 0.93 && now < 0.93 ? ['Business is slowing down, and tax income with it.'] : []),
    ...(then <= 1.07 && now > 1.07 ? ['Business is booming, and tax income with it.'] : []),
  ];
};
