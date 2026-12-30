import { capacity } from './economy.ts';
import { isEnding } from './eras.ts';
import { clamp, hash } from './random.ts';
import { riverDistance } from './terrain.ts';
import type { CityState, Lot, Service, Zone } from './types.ts';
import { coldness, dryness, heatOf } from './weather.ts';

export type Utility = 'power' | 'water' | 'refuse';
export const UTILITIES: readonly Utility[] = ['power', 'water', 'refuse'];

/** What each resident or worker uses in a day. Power is in kilowatts; the others count people served. */
const USE: Readonly<Record<Utility, Readonly<Partial<Record<Zone, number>>>>> = {
  power: { residential: 1, commercial: 1.2, industrial: 2 },
  water: { residential: 1, commercial: 0.25, industrial: 0.35 },
  refuse: { residential: 1, commercial: 0.5, industrial: 0.3 },
};
/** Cleaner buildings make some of their own power. */
const GREEN_POWER = 0.75;

/** What one plant can supply at best. */
export const OUTPUT: Readonly<Partial<Record<Service, number>>> = {
  power: 16_000,
  solar: 6_000,
  water: 14_000,
  refuse: 10_000,
};
const PLANTS: Readonly<Record<Utility, readonly Service[]>> = {
  power: ['power', 'solar'],
  water: ['water'],
  refuse: ['refuse'],
};
/** A water works further than this from open water has to rely on boreholes. */
export const WATERSIDE = 9;
const BOREHOLE = 0.6;

/** What the region supplies to any town, so a village needs no plants of its own. */
export const REGION: Readonly<Record<Utility, number>> = { power: 2500, water: 2000, refuse: 1200 };
/** The most a city can buy in on top, as a share of what it needs. */
const BUY_IN = 0.2;
/** Days that a city from before utilities existed can lean on the region. */
export const GRACE_DAYS = 720;

/** What a day's supply earns in bills, costs to provide, and costs to buy in. Pounds for each unit. */
const PRICE: Readonly<
  Record<
    Utility,
    { readonly bill: number; readonly run: number; readonly region: number; readonly buy: number }
  >
> = {
  power: { bill: 0.0045, run: 0.003, region: 0.003, buy: 0.008 },
  water: { bill: 0.003, run: 0.0018, region: 0.002, buy: 0.007 },
  refuse: { bill: 0.002, run: 0.0012, region: 0.0015, buy: 0.006 },
};
/** Staff and upkeep for each plant, each day. */
const STAFF: Readonly<Partial<Record<Service, number>>> = { power: 6, solar: 3, water: 4, refuse: 5 };

export const isPlant = (service: Service | undefined): boolean =>
  service !== undefined && OUTPUT[service] !== undefined;

const SKY: Readonly<Partial<Record<CityState['weather']['kind'], number>>> = {
  clear: 1,
  fog: 0.55,
  snow: 0.5,
  storm: 0.6,
  freeze: 0.75,
  heatwave: 1,
  drought: 1,
};
/** How well panels and turbines are doing today: less in winter and under cloud. */
export const cleanOutput = ({ day, weather }: Pick<CityState, 'day' | 'weather'>): number =>
  clamp((SKY[weather.kind] ?? 0.8) * (0.85 - 0.2 * Math.cos((day / 360) * Math.PI * 2)) + 0.05, 0.2, 1);

type Site = Pick<Lot, 'x' | 'z' | 'service'>;
export const usesBorehole = (seed: number, lot: Site): boolean =>
  riverDistance(seed, lot.x + 1, lot.z + 1) > WATERSIDE;

/** What a plant on this plot supplies in ordinary weather. */
export const ratedOutput = (seed: number, lot: Site): number =>
  (lot.service ? (OUTPUT[lot.service] ?? 0) : 0) *
  (lot.service === 'water' && usesBorehole(seed, lot) ? BOREHOLE : 1);

/** The share of its usual output that weather leaves a plant with. */
const weathered = (
  state: Pick<CityState, 'seed' | 'day' | 'weather'>,
  lot: Site,
  isProofed: boolean,
): number => {
  const [cold, heat, dry] = [coldness(state), heatOf(state), dryness(state)];
  switch (lot.service) {
    case 'power':
      // Frozen fuel lines in a freeze, and too little river water for cooling in a drought.
      return (1 - (isProofed ? 0.05 : 0.3) * cold) * (1 - 0.1 * heat) * (1 - 0.2 * dry);
    case 'solar':
      return cleanOutput(state) * (1 - (isProofed ? 0.15 : 0.6) * cold);
    case 'water':
      return (1 - (isProofed ? 0 : 0.15) * cold) * (1 - (usesBorehole(state.seed, lot) ? 0.05 : 0.55) * dry);
    default:
      return 1;
  }
};

/** What a plant on this plot supplies today, or would once it is built. */
export const outputOf = (
  state: Pick<CityState, 'seed' | 'day' | 'weather'>,
  lot: Site & Pick<Lot, 'outage' | 'proofed'>,
): number => (lot.outage ? 0 : ratedOutput(state.seed, lot) * weathered(state, lot, Boolean(lot.proofed)));

/** What a building uses in ordinary weather. */
export const useOf = (lot: Lot, utility: Utility): number =>
  capacity(lot) * (USE[utility][lot.zone] ?? 0) * (utility === 'power' && lot.green ? GREEN_POWER : 1);

/** Heaters, burst pipes, fans and lawn sprinklers. */
const weatherUse = (climate: Pick<CityState, 'day' | 'weather'>, utility: Utility): number => {
  const [cold, heat] = [coldness(climate), heatOf(climate)];
  if (utility === 'power') return 1 + 0.6 * cold + 0.4 * heat;
  return utility === 'water' ? 1 + 0.4 * cold + 0.35 * heat : 1;
};
/** What rationing leaves in use. Closed workplaces still need a little. */
const saving = (rationing: CityState['rationing'], isHome: boolean, utility: Utility): number => {
  if (rationing === 0 || utility === 'refuse') return 1;
  return rationing === 2 && !isHome ? 0.25 : 0.9;
};
/** What a building needs today. */
export const needOf = (
  state: Pick<CityState, 'day' | 'weather' | 'rationing'>,
  lot: Lot,
  utility: Utility,
): number =>
  useOf(lot, utility) *
  weatherUse(state, utility) *
  saving(state.rationing, lot.zone === 'residential', utility);

interface Survey {
  readonly homes: Readonly<Record<Utility, number>>;
  readonly work: Readonly<Record<Utility, number>>;
  readonly plants: readonly Lot[];
}
const surveys = new WeakMap<readonly Lot[], Survey>();
/** Totals for a set of buildings. They are asked for many times a day, so they are only added up once. */
const survey = (lots: readonly Lot[]): Survey => {
  const found = surveys.get(lots);
  if (found) return found;
  const homes = { power: 0, water: 0, refuse: 0 };
  const work = { power: 0, water: 0, refuse: 0 };
  for (const lot of lots) {
    if (capacity(lot) === 0) continue;
    const total = lot.zone === 'residential' ? homes : work;
    for (const utility of UTILITIES) total[utility] += useOf(lot, utility);
  }
  const result = { homes, work, plants: lots.filter((lot) => isPlant(lot.service)) };
  surveys.set(lots, result);
  return result;
};

/** What the city uses on an ordinary day, which is what plants are planned for. */
export const usualNeed = ({ lots }: Pick<CityState, 'lots'>, utility: Utility): number => {
  const { homes, work } = survey(lots);
  return homes[utility] + work[utility];
};

export interface Supply {
  readonly need: number;
  /** What the city's own plants can supply. */
  readonly own: number;
  /** Supplied by the region as a matter of course. */
  readonly region: number;
  /** Bought in at a high price. */
  readonly bought: number;
  /** The share of what is needed that nobody can supply, 0 to 1. */
  readonly short: number;
}

const plantsFor = (lots: readonly Lot[], utility: Utility, planned: boolean): readonly Lot[] =>
  survey(lots).plants.filter(
    (lot) =>
      lot.service !== undefined &&
      PLANTS[utility].includes(lot.service) &&
      (lot.status === 'active' || (planned && lot.status === 'building')),
  );

/** What the city's own plants can supply today. */
export const ownSupply = (state: CityState, utility: Utility): number =>
  plantsFor(state.lots, utility, false).reduce((sum, lot) => sum + outputOf(state, lot), 0);

/** The share of a solar farm's output that can be counted on through a dull winter. */
const DEPENDABLE = 0.4;
/** What plants can be relied on for all year, counting those still being built. */
export const plannedSupply = (state: CityState, utility: Utility): number =>
  plantsFor(state.lots, utility, true).reduce(
    (sum, lot) =>
      sum + (lot.service === 'solar' ? (OUTPUT.solar ?? 0) * DEPENDABLE : ratedOutput(state.seed, lot)),
    0,
  );

export const onGrace = ({ day, grace }: Pick<CityState, 'day' | 'grace'>): boolean => day < grace;

/** In a freeze or a heatwave the neighbours need their power too. */
const spareNextDoor = (state: CityState): number => 1 - 0.8 * coldness(state) - 0.4 * heatOf(state);

const measure = (state: CityState, utility: Utility): Supply => {
  const { homes, work } = survey(state.lots);
  const need =
    weatherUse(state, utility) *
    (homes[utility] * saving(state.rationing, true, utility) +
      work[utility] * saving(state.rationing, false, utility));
  const own = ownSupply(state, utility);
  const region = Math.min(REGION[utility], need);
  const gap = Math.max(0, need - region - own);
  const bought =
    onGrace(state) || isEnding(state) ? gap : Math.min(gap, need * BUY_IN * spareNextDoor(state));
  return { need, own, region, bought, short: need > 0 ? (gap - bought) / need : 0 };
};

const known = new WeakMap<CityState, Readonly<Record<Utility, Supply>>>();
/** Supply and demand for each utility today. */
export const suppliesOf = (state: CityState): Readonly<Record<Utility, Supply>> => {
  const found = known.get(state);
  if (found) return found;
  const supplies = {
    power: measure(state, 'power'),
    water: measure(state, 'water'),
    refuse: measure(state, 'refuse'),
  };
  known.set(state, supplies);
  return supplies;
};

/** What utilities earn and cost each day. */
export const utilityMoney = (
  state: CityState,
): { readonly bills: number; readonly running: number; readonly bought: number } => {
  const supplies = suppliesOf(state);
  const staff = state.lots.reduce(
    (sum, lot) => sum + (lot.service && lot.status === 'active' ? (STAFF[lot.service] ?? 0) : 0),
    0,
  );
  return UTILITIES.reduce(
    (sum, utility) => {
      const { need, region, bought, short } = supplies[utility];
      const price = PRICE[utility];
      const made = need * (1 - short) - region - bought;
      return {
        bills: sum.bills + need * (1 - short) * price.bill,
        running: sum.running + made * price.run + region * price.region,
        // The region goes easy on a city that is still finding its feet.
        bought:
          sum.bought + bought * (onGrace(state) ? price.bill * 1.1 : price.buy * (1 + 3 * coldness(state))),
      };
    },
    { bills: 0, running: staff, bought: 0 },
  );
};

/** Residents and workers whose building has no power. */
export const peopleInTheDark = ({ lots }: Pick<CityState, 'lots'>): number =>
  lots.reduce((sum, lot) => (lot.dark ? sum + capacity(lot) : sum), 0);

/** Homes with no heating in a deep freeze, because the power is off or the boiler has given up. */
export const isFreezing = (state: Pick<CityState, 'seed' | 'day' | 'weather'>, lot: Lot): boolean => {
  const cold = coldness(state);
  if (cold < 0.15 || lot.zone !== 'residential' || lot.status !== 'active' || lot.shut) return false;
  return Boolean(lot.dark) || hash(state.seed, state.weather.since, lot.id, 984) < cold * 0.09;
};
export const peopleInTheCold = (state: Pick<CityState, 'seed' | 'day' | 'weather' | 'lots'>): number =>
  coldness(state) === 0
    ? 0
    : state.lots.reduce((sum, lot) => (isFreezing(state, lot) ? sum + capacity(lot) : sum), 0);

/** How much shortages add to neglect: bins overflow, and dark or dry districts empty out. */
export const hardship = (state: CityState): number => {
  const { power, water, refuse } = suppliesOf(state);
  const everyone = state.population + state.jobs.commercial + state.jobs.industrial;
  const dark = peopleInTheDark(state) / Math.max(1, everyone);
  const cold = peopleInTheCold(state) / Math.max(1, state.population);
  return (
    refuse.short * 0.6 +
    Math.max(power.short, dark) * 0.5 +
    water.short * 0.35 +
    cold * 0.4 +
    (state.rationing === 2 ? 0.06 : 0)
  );
};

/** News when a utility runs short, or recovers. */
export const utilityNews = (before: CityState, after: CityState): readonly string[] => {
  if (isEnding(after)) return [];
  const [was, is] = [suppliesOf(before), suppliesOf(after)];
  const [wasDark, isDark] = [before, after].map(
    (state) =>
      state.blackout === undefined && suppliesOf(state).power.short > 0 && state.lots.some((lot) => lot.dark),
  );
  const started = (utility: Utility) => was[utility].short === 0 && is[utility].short > 0;
  const ended = (utility: Utility) => was[utility].short > 0 && is[utility].short === 0;
  return [
    ...(isDark && !wasDark ? ['There is not enough power. Districts are being switched off in turn.'] : []),
    ...(wasDark && !isDark && after.blackout === undefined
      ? ['The lights are back on across the city.']
      : []),
    ...(started('water') ? ['The water works cannot keep up. Taps are running slowly.'] : []),
    ...(ended('water') ? ['Water pressure is back to normal.'] : []),
    ...(started('refuse') ? ['Bins are going uncollected. The refuse centres are full.'] : []),
    ...(ended('refuse') ? ['Bin collections have caught up.'] : []),
    ...(before.day < before.grace && after.day >= after.grace
      ? ['The region has stopped propping up the city’s power, water and refuse.']
      : []),
  ];
};
