import { GRID } from '../config.ts';
import { cellsOf } from './lots.ts';
import { hash } from './random.ts';
import { cellX, cellZ } from './terrain.ts';
import type { CityState, Era, Lot } from './types.ts';

export const ERA_NAMES: Readonly<Record<Era, string>> = {
  village: 'Village',
  town: 'Town',
  city: 'City',
  clean: 'Clean city',
  launch: 'Looking up',
  departure: 'Departure',
  wild: 'Wilderness',
};

/** People needed to become a town, then a city, and to start cleaning up. */
const TOWN = 1000;
const CITY = 8000;
const MATURE = 12_000;
/** Days a stage lasts at least, so the whole story takes about three hours at normal speed. */
const CITY_DAYS = 5000;
const CLEAN_DAYS = 5000;
/** Days to build the launch site. */
export const LAUNCH_SITE_DAYS = 2200;
export const LAUNCH_EVERY = 10;
const LAUNCHES = 540;
/** Days from the last rocket until the last trace of the town has gone. */
export const FADING_DAYS = 3400;
/** Days the automatic mayor leaves the land to itself. */
export const QUIET_DAYS = 420;

/** Whether the town is winding down. Nothing new is built. */
export const isEnding = ({ era }: Pick<CityState, 'era'>): boolean => era === 'departure' || era === 'wild';

const isHome = (lot: Lot): boolean => lot.zone === 'residential' && lot.status === 'active';
const isWork = (lot: Lot): boolean =>
  (lot.zone === 'commercial' || lot.zone === 'industrial') && lot.status === 'active';
const countOf = (lots: readonly Lot[], test: (lot: Lot) => boolean): number =>
  lots.reduce((n, lot) => (test(lot) ? n + 1 : n), 0);

/** The share of industry that has been replaced by clean industry. */
export const cleanShare = ({ lots }: Pick<CityState, 'lots'>): number => {
  const industry = lots.filter((lot) => lot.zone === 'industrial' && lot.status !== 'empty');
  return industry.length === 0 ? 1 : countOf(industry, (lot) => Boolean(lot.green)) / industry.length;
};

export const launchSite = (lots: readonly Lot[]): Lot | undefined =>
  lots.find((lot) => lot.service === 'launch');

const isDeserted = ({ lots }: CityState): boolean => !lots.some((lot) => lot.status !== 'abandoned');
export const isWilderness = ({ era, lots, roads }: CityState): boolean =>
  era === 'wild' && lots.length === 0 && roads.length === 0;

/** The era the city should be in today. Progress moves it on, never the calendar alone. */
export const eraFor = (state: CityState): Era => {
  const { era, eraSince, day, population, lots } = state;
  const age = day - eraSince;
  switch (era) {
    case 'village':
      return population >= TOWN ? 'town' : era;
    case 'town':
      return population >= CITY ? 'city' : era;
    case 'city':
      return population >= MATURE && age >= CITY_DAYS ? 'clean' : era;
    case 'clean':
      return cleanShare(state) >= 0.9 && age >= CLEAN_DAYS ? 'launch' : era;
    case 'launch':
      return launchSite(lots)?.status === 'active' ? 'departure' : era;
    case 'departure':
      return population === 0 && isDeserted(state) ? 'wild' : era;
    case 'wild':
      return era;
  }
};

/** What has to happen before the next era, for the panel. */
export const eraHint = (state: CityState): string => {
  const { era, population, lots } = state;
  const people = (n: number) => `${n.toLocaleString('en-GB')} people`;
  switch (era) {
    case 'village':
      return `Becomes a town at ${people(TOWN)}`;
    case 'town':
      return `Becomes a city at ${people(CITY)}`;
    case 'city':
      return population < MATURE
        ? `Keep growing to ${people(MATURE)}`
        : 'People are starting to ask for cleaner air';
    case 'clean':
      return `${Math.floor(cleanShare(state) * 100)}% of industry is clean`;
    case 'launch': {
      const site = launchSite(lots);
      return site
        ? `Launch site ${Math.floor(site.progress * 100)}% built`
        : 'Somebody should build a launch site';
    }
    case 'departure':
      return `${people(population)} still to leave`;
    case 'wild':
      return isWilderness(state) ? 'Nobody has been here for a while' : 'Nature is moving back in';
  }
};

/** How likely an older building is to be replaced by a cleaner one today. */
export const greening = (state: CityState, lot: Lot): number => {
  if (lot.green || (state.era !== 'clean' && state.era !== 'launch')) return 0;
  return lot.zone === 'industrial' || lot.service === 'power'
    ? 0.0011
    : lot.zone === 'residential' || lot.zone === 'commercial'
      ? 0.00022
      : 0;
};

/** The homes and workplaces that empty with today's rocket: mostly the edge of town first. */
export const leavingToday = (state: CityState): ReadonlySet<number> => {
  const { day, era, eraSince, lots, exodus, seed } = state;
  if (era !== 'departure' || !exodus || (day - eraSince) % LAUNCH_EVERY !== 0) return new Set();
  const centre = GRID / 2;
  const order = (lot: Lot): number =>
    Math.hypot(lot.x - centre, lot.z - centre) + hash(seed, lot.id, 911) * 42;
  const outermost = (test: (lot: Lot) => boolean, n: number): readonly Lot[] =>
    lots
      .filter(test)
      .toSorted((a, b) => order(b) - order(a))
      .slice(0, n);
  const homes = outermost(isHome, Math.ceil(exodus.homes / LAUNCHES));
  const homesLeft = countOf(lots, isHome) - homes.length;
  const workWanted = Math.floor((exodus.work * homesLeft) / Math.max(1, exodus.homes));
  const closing = outermost(isWork, Math.max(0, countOf(lots, isWork) - workWanted));
  // Whoever turns the lights off goes last.
  const rest = homesLeft === 0 ? lots.filter((lot) => lot.status !== 'abandoned') : [];
  return new Set([...homes, ...closing, ...rest].map((lot) => lot.id));
};

/** How fast an empty building falls apart, per day. */
export const decayOf = (state: CityState, lot: Lot): number =>
  1 / (FADING_DAYS * (0.25 + hash(state.seed, lot.id, 912) * 0.7));

/** Takes away what has crumbled, and gives the ground back to the woods. */
export const reclaim = (state: CityState): Pick<CityState, 'lots' | 'roads' | 'reclaimed'> => {
  const { era, eraSince, day, seed, lots, roads, reclaimed } = state;
  if (era !== 'wild' || (lots.length === 0 && roads.length === 0)) return { lots, roads, reclaimed };
  const age = day - eraSince;
  const gone = lots.filter((lot) => lot.status === 'abandoned' && lot.progress >= 1);
  const cracked = new Set(
    roads.filter((cell) => hash(seed, cell, 913) * FADING_DAYS * 0.85 + FADING_DAYS * 0.1 < age),
  );
  if (gone.length === 0 && cracked.size === 0) return { lots, roads, reclaimed };
  const fresh = [...gone.flatMap(cellsOf), ...cracked];
  return {
    lots: gone.length > 0 ? lots.filter((lot) => !gone.includes(lot)) : lots,
    roads: cracked.size > 0 ? roads.filter((cell) => !cracked.has(cell)) : roads,
    reclaimed: [...reclaimed, ...fresh.map((cell): readonly [number, number] => [cell, day])],
  };
};

/** Whether a tree has taken root on reclaimed ground. Denser than ordinary meadow, so the town becomes woodland. */
export const takesRoot = (seed: number, cell: number): boolean =>
  hash(seed, cellX(cell), cellZ(cell), 914) < 0.42;

/** New people arrive when invited, or by themselves if nobody is in charge. */
export const shouldSettle = (state: CityState): boolean =>
  isWilderness(state) &&
  (Boolean(state.settling) || (state.autoMayor && state.day - state.eraSince > FADING_DAYS + QUIET_DAYS));
