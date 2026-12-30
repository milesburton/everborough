import { isEnding } from './eras.ts';
import { districtOf } from './needs.ts';
import { clamp, hash } from './random.ts';
import { riverDistance } from './terrain.ts';
import type { CityState, Lot, Outage, Service } from './types.ts';
import { needOf, suppliesOf, useOf } from './utilities.ts';
import { coldness, floodReach, heatOf, isExtreme } from './weather.ts';

/** Plants that weather can put out of action, and what it costs to protect each one. */
const EXPOSED: ReadonlySet<Service> = new Set(['power', 'solar', 'substation', 'water']);
export const PROOFING = 350;
export const isExposed = (lot: Lot): boolean => lot.service !== undefined && EXPOSED.has(lot.service);
export const unprotected = (lots: readonly Lot[]): readonly Lot[] =>
  lots.filter((lot) => isExposed(lot) && !lot.proofed && lot.status === 'active');

/** The chance each day that weather stops a plant, and how much protection helps. */
const RISK: Readonly<
  Record<'cold' | 'heat' | 'storm', Readonly<Partial<Record<Service, number>>> & { readonly proofed: number }>
> = {
  cold: { power: 0.009, solar: 0.008, water: 0.006, substation: 0.003, proofed: 0.12 },
  heat: { power: 0.003, substation: 0.006, proofed: 0.35 },
  storm: { substation: 0.006, solar: 0.004, power: 0.0015, proofed: 0.4 },
};

const isFlooded = ({ seed, weather }: CityState, lot: Lot): boolean =>
  weather.river > 0.6 && riverDistance(seed, lot.x + 1, lot.z + 1) < floodReach(weather.river);

/** What stops this plant today, if anything. */
const failure = (state: CityState, lot: Lot): Outage | undefined => {
  const { seed, day, weather } = state;
  const { service } = lot;
  if (!service || !isExposed(lot) || lot.status !== 'active') return undefined;
  const lasts = (from: number, spread: number): number =>
    day + from + Math.floor(hash(seed, day, lot.id, 982) * spread);
  if (isFlooded(state, lot)) return { cause: 'flood', until: lasts(12, 10) };
  const threats = [
    ['cold', coldness(state)],
    ['heat', heatOf(state)],
    ['storm', weather.kind === 'storm' ? 1 : 0],
  ] as const;
  const roll = hash(seed, day, lot.id, 981);
  const cause = threats.find(([kind, strength]) => {
    const risk = (RISK[kind][service] ?? 0) * strength * (lot.proofed ? RISK[kind].proofed : 1);
    return roll < risk;
  })?.[0];
  return cause && { cause, until: lasts(6, 10) };
};

/** Weather stops some plants, and engineers bring others back. */
export const stepPlants = (state: CityState): readonly Lot[] => {
  if (isEnding(state)) return state.lots;
  const lots = state.lots.map((lot) => {
    if (!isExposed(lot)) return lot;
    if (lot.outage && (state.day < lot.outage.until || isFlooded(state, lot))) return lot;
    const outage = lot.outage ? undefined : failure(state, lot);
    if (outage) return { ...lot, outage };
    if (!lot.outage) return lot;
    const { outage: _, ...working } = lot;
    return working;
  });
  // Keeping the same list lets later steps reuse what has been worked out about it.
  return lots.some((lot, i) => lot !== state.lots[i]) ? lots : state.lots;
};

/** Rolling cuts can cover this much of a shortage. Beyond it, the grid itself starts to give way. */
const HOLDS = 0.12;
const STRAINS = 0.1;
const EASES = 0.04;
/** Engineers need this long before the first district can be switched back on, then this long for each. */
const BLACK_START = 8;
const EACH_DISTRICT = 2;

const suppliedDistricts = (state: CityState): readonly number[] => [
  ...new Set(state.lots.filter((lot) => useOf(lot, 'power') > 0).map(districtOf)),
];

export interface Grid {
  readonly strain: number;
  readonly blackout?: number;
}

/** How close the grid is to collapse, and whether it has. */
export const stepGrid = (state: CityState): Grid => {
  const { strain, blackout, day } = state;
  if (isEnding(state)) return { strain: 0 };
  if (blackout !== undefined) {
    const isBack = day - blackout >= BLACK_START + suppliedDistricts(state).length * EACH_DISTRICT;
    return isBack ? { strain: 0 } : { strain: 1, blackout };
  }
  const { short } = suppliesOf(state).power;
  const next = clamp(strain + (short > HOLDS ? (short - HOLDS) * STRAINS : -EASES), 0, 1);
  return next >= 1 ? { strain: 1, blackout: day } : { strain: next };
};

/** Districts still waiting to be switched back on after the whole grid went down. Hospitals come first. */
const awaitingRestart = (state: CityState): readonly number[] => {
  if (state.blackout === undefined) return [];
  const back = Math.max(0, Math.floor((state.day - state.blackout - BLACK_START) / EACH_DISTRICT));
  const wards = new Set(state.lots.filter((lot) => lot.service === 'hospital').map(districtOf));
  const stations = new Set(state.lots.filter((lot) => lot.service === 'power').map(districtOf));
  const rank = (id: number): number =>
    (wards.has(id) ? 0 : stations.has(id) ? 1 : 2) + hash(state.seed, state.blackout ?? 0, id, 983);
  return suppliedDistricts(state)
    .toSorted((a, b) => rank(a) - rank(b))
    .slice(back);
};

/** Days before a rolling power cut moves on to other districts. */
const TURN = 4;

/**
 * When there is too little to go round, districts are switched off in turn.
 * Those far from a substation go first, and those with a hospital last.
 */
const rollingCuts = (state: CityState): readonly number[] => {
  const { need, short } = suppliesOf(state).power;
  if (short <= 0) return [];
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
      return { id, rank, use: lots.reduce((sum, lot) => sum + needOf(state, lot, 'power'), 0) };
    })
    .toSorted((a, b) => a.rank - b.rank);
  return queue.reduce<{ readonly off: readonly number[]; readonly left: number }>(
    ({ off, left }, { id, use }) => (left <= 0 ? { off, left } : { off: off.concat(id), left: left - use }),
    { off: [], left: need * short },
  ).off;
};

/** Districts without power today: cut in turn, waiting for a restart, or with their substation down. */
export const districtsOff = (state: CityState): ReadonlySet<number> => {
  if (isEnding(state)) return new Set();
  const down = state.lots.filter((lot) => lot.service === 'substation' && lot.outage).map(districtOf);
  return new Set([...rollingCuts(state), ...awaitingRestart(state), ...down]);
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

/** What the mayor, or a player, asks of people to save power and water. */
export const RATIONING = ['Off', 'Ask people to save', 'Close industry and offices'] as const;

/** How far the city should ration, going by how short it would be if nobody saved anything. */
export const rationingNeeded = (state: CityState): 0 | 1 | 2 => {
  const free = suppliesOf({ ...state, rationing: 0 });
  const power = free.power.short;
  const enough = state.rationing === 2 ? 0.1 : 0.25;
  if (state.blackout !== undefined || power > enough || state.strain > 0.3) return 2;
  return power > 0.03 || free.water.short > 0.03 ? 1 : 0;
};

const OUTAGE_NEWS: Readonly<Record<Outage['cause'], string>> = {
  cold: 'has frozen up',
  heat: 'has overheated',
  storm: 'has been knocked out by the storm',
  flood: 'is under water',
};
const PLANT_NAMES: Readonly<Partial<Record<Service, string>>> = {
  power: 'A power station',
  solar: 'A solar farm',
  substation: 'A substation',
  water: 'A water works',
};

const proofed = ({ lots }: CityState): number => lots.reduce((n, lot) => (lot.proofed ? n + 1 : n), 0);

/** News about the grid, plants and rationing. */
export const gridNews = (before: CityState, after: CityState): readonly string[] => {
  if (isEnding(after)) return [];
  const known = new Set(before.lots.filter((lot) => lot.outage).map((lot) => lot.id));
  const failed = after.lots.find((lot) => lot.outage && !known.has(lot.id));
  const crossed = (level: number) => before.strain < level && after.strain >= level;
  return [
    ...(failed?.outage && failed.service
      ? [`${PLANT_NAMES[failed.service]} ${OUTAGE_NEWS[failed.outage.cause]}.`]
      : []),
    ...(crossed(0.5) && after.blackout === undefined
      ? ['Engineers warn that the grid could collapse. Power has to be saved now.']
      : []),
    ...(after.blackout !== undefined && before.blackout === undefined
      ? ['The whole grid has gone down. Engineers will bring districts back one at a time.']
      : []),
    ...(before.blackout !== undefined && after.blackout === undefined
      ? ['Every district is connected again. The grid is back.']
      : []),
    ...(proofed(after) > proofed(before)
      ? ['Plants and substations are being protected against the weather.']
      : []),
    ...(before.rationing !== after.rationing
      ? [
          after.rationing === 0
            ? 'Rationing is over. Everything can open again.'
            : after.rationing === 1
              ? 'People have been asked to save power and water.'
              : 'Industry and offices have been told to close, to keep homes supplied.',
        ]
      : []),
    ...(isExtreme(before.weather.kind) && before.weather.kind !== after.weather.kind
      ? [ENDED[before.weather.kind as keyof typeof ENDED]]
      : []),
  ];
};
const ENDED = {
  freeze: 'The thaw has come. Plumbers are booked until spring.',
  heatwave: 'The heat has broken at last.',
  drought: 'The drought is over, and the river is rising.',
} as const;
