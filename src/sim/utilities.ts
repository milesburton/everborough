import { capacity } from './economy.ts';
import { isEnding } from './eras.ts';
import { districtOf } from './needs.ts';
import { clamp, hash } from './random.ts';
import { riverDistance } from './terrain.ts';
import type { CityState, Lot, Service, Zone } from './types.ts';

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
};
/** How well panels and turbines are doing today: less in winter and under cloud. */
export const cleanOutput = ({ day, weather }: Pick<CityState, 'day' | 'weather'>): number =>
  clamp((SKY[weather.kind] ?? 0.8) * (0.85 - 0.2 * Math.cos((day / 360) * Math.PI * 2)) + 0.05, 0.2, 1);

/** What a plant on this plot supplies today, or would once it is built. */
export const outputOf = (
  state: Pick<CityState, 'seed' | 'day' | 'weather'>,
  lot: Pick<Lot, 'x' | 'z' | 'service'>,
): number => {
  const most = lot.service ? (OUTPUT[lot.service] ?? 0) : 0;
  if (lot.service === 'solar') return most * cleanOutput(state);
  if (lot.service === 'water')
    return riverDistance(state.seed, lot.x + 1, lot.z + 1) <= WATERSIDE ? most : most * BOREHOLE;
  return most;
};

export const useOf = (lot: Lot, utility: Utility): number =>
  capacity(lot) * (USE[utility][lot.zone] ?? 0) * (utility === 'power' && lot.green ? GREEN_POWER : 1);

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
  lots.filter(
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
    (sum, lot) => sum + (lot.service === 'solar' ? (OUTPUT.solar ?? 0) * DEPENDABLE : outputOf(state, lot)),
    0,
  );

export const onGrace = ({ day, grace }: Pick<CityState, 'day' | 'grace'>): boolean => day < grace;

const measure = (state: CityState, utility: Utility): Supply => {
  const need = state.lots.reduce((sum, lot) => sum + useOf(lot, utility), 0);
  const own = ownSupply(state, utility);
  const region = Math.min(REGION[utility], need);
  const gap = Math.max(0, need - region - own);
  const bought = onGrace(state) || isEnding(state) ? gap : Math.min(gap, need * BUY_IN);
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
        bought: sum.bought + bought * (onGrace(state) ? price.bill * 1.1 : price.buy),
      };
    },
    { bills: 0, running: staff, bought: 0 },
  );
};

/** Days before a rolling power cut moves on to other districts. */
const TURN = 4;

/**
 * Districts without power today. When there is too little to go round, they are switched off in turn.
 * Those far from a substation go first, and those with a hospital last.
 */
export const districtsOff = (state: CityState): ReadonlySet<number> => {
  const { need, short } = suppliesOf(state).power;
  if (short <= 0) return new Set();
  const districts = Map.groupBy(
    state.lots.filter((lot) => useOf(lot, 'power') > 0),
    districtOf,
  );
  const stations = state.lots.filter((lot) => lot.service === 'substation' && lot.status === 'active');
  const hospitals = new Set(
    state.lots.filter((lot) => lot.service === 'hospital' && lot.status === 'active').map(districtOf),
  );
  const turn = Math.floor(state.day / TURN);
  const queue = [...districts]
    .map(([id, lots]) => {
      const [first] = lots;
      const isServed =
        first !== undefined && stations.some((s) => Math.hypot(s.x - first.x, s.z - first.z) <= 24);
      const rank = (hospitals.has(id) ? 2 : isServed ? 1 : 0) + hash(state.seed, turn, id, 971);
      return { id, rank, use: lots.reduce((sum, lot) => sum + useOf(lot, 'power'), 0) };
    })
    .toSorted((a, b) => a.rank - b.rank);
  return queue.reduce<{ readonly off: ReadonlySet<number>; readonly left: number }>(
    ({ off, left }, { id, use }) =>
      left <= 0 ? { off, left } : { off: new Set([...off, id]), left: left - use },
    { off: new Set(), left: need * short },
  ).off;
};

/** Switches buildings off or on again. Emergency services and plants run on generators. */
export const switchPower = (state: CityState): readonly Lot[] => {
  const off = districtsOff(state);
  if (off.size === 0 && !state.lots.some((lot) => lot.dark)) return state.lots;
  return state.lots.map((lot) => {
    const dark = off.has(districtOf(lot)) && useOf(lot, 'power') > 0;
    if (dark === Boolean(lot.dark)) return lot;
    if (dark) return { ...lot, dark: true };
    const { dark: _, ...lit } = lot;
    return lit;
  });
};

/** Residents and workers whose building has no power. */
export const peopleInTheDark = ({ lots }: Pick<CityState, 'lots'>): number =>
  lots.reduce((sum, lot) => (lot.dark ? sum + capacity(lot) : sum), 0);

/** How much shortages add to neglect: bins overflow, and dark or dry districts empty out. */
export const hardship = (state: CityState): number => {
  const { power, water, refuse } = suppliesOf(state);
  return refuse.short * 0.6 + power.short * 0.5 + water.short * 0.35;
};

/** News when a utility runs short, or recovers. */
export const utilityNews = (before: CityState, after: CityState): readonly string[] => {
  if (isEnding(after)) return [];
  const [was, is] = [suppliesOf(before), suppliesOf(after)];
  const [wasDark, isDark] = [before, after].map(({ lots }) => lots.some((lot) => lot.dark));
  const started = (utility: Utility) => was[utility].short === 0 && is[utility].short > 0;
  const ended = (utility: Utility) => was[utility].short > 0 && is[utility].short === 0;
  return [
    ...(isDark && !wasDark ? ['There is not enough power. Districts are being switched off in turn.'] : []),
    ...(wasDark && !isDark ? ['The lights are back on across the city.'] : []),
    ...(started('water') ? ['The water works cannot keep up. Taps are running slowly.'] : []),
    ...(ended('water') ? ['Water pressure is back to normal.'] : []),
    ...(started('refuse') ? ['Bins are going uncollected. The refuse centres are full.'] : []),
    ...(ended('refuse') ? ['Bin collections have caught up.'] : []),
    ...(before.day < before.grace && after.day >= after.grace
      ? ['The region has stopped propping up the city’s power, water and refuse.']
      : []),
  ];
};
