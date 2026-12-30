import { GRID } from '../config.ts';
import { FAULT_REACH, isSplit } from './fault.ts';
import { PATCH, patchAt } from './forest.ts';
import { clamp, hash } from './random.ts';
import type { Cause, CityState, Disaster, DisasterKind, Lot } from './types.ts';
import { isFreezing } from './utilities.ts';
import {
  blazeCentre,
  dampness,
  embersNear,
  isDry,
  isParched,
  stepWildfire,
  wildfireStart,
} from './wildfire.ts';

export const DISASTER_NAMES: Readonly<Record<DisasterKind, string>> = {
  fire: 'Major fire',
  wildfire: 'Wildfire',
  earthquake: 'Earthquake',
  meteor: 'Meteor strike',
  saucer: 'Alien saucer',
};

/** Kept working for old saves, but out of the game for now. */
const PARKED: ReadonlySet<DisasterKind> = new Set(['saucer']);
export const DISASTERS = (Object.keys(DISASTER_NAMES) as readonly DisasterKind[]).filter(
  (kind) => !PARKED.has(kind),
);

const LENGTH: Readonly<Record<DisasterKind, number>> = {
  fire: 4,
  wildfire: 220,
  earthquake: 62,
  meteor: 14,
  saucer: 130,
};
/** The main shock, then weaker aftershocks: first day, last day and strength. */
const SHOCKS = [
  [0, 8, 1],
  [22, 24, 0.4],
  [40, 41.5, 0.28],
  [57, 58, 0.18],
] as const;

/** How hard the ground shakes, 0 to 1, this long after an earthquake began. */
export const shaking = (age: number): number =>
  SHOCKS.reduce((most, [from, to, strength]) => {
    if (age < from || age > to) return most;
    return Math.max(most, strength * Math.min(1, (age - from) * 1.5 + 0.2, (to - age) * 0.8 + 0.2));
  }, 0);

/** How strongly an earthquake is felt at a place. It is worst along the fault. */
export const faultForce = (
  quake: Pick<Disaster, 'x' | 'z' | 'heading' | 'magnitude'>,
  x: number,
  z: number,
): number => {
  const [dx, dz] = [x - quake.x, z - quake.z];
  const along = Math.abs(dx * Math.cos(quake.heading) + dz * Math.sin(quake.heading));
  const across = Math.abs(dz * Math.cos(quake.heading) - dx * Math.sin(quake.heading));
  const power = ((quake.magnitude ?? 6.5) - 4.5) / 2;
  return power * Math.exp(-across / 8) * Math.exp(-Math.max(0, along - FAULT_REACH * 0.6) / 10);
};

/** Days between a meteor being seen and landing. */
export const METEOR_FALL = 8;
/** A town smaller than this is left in peace. */
const MIN_POPULATION = 800;
/** The chance of trouble on any quiet day: about once a year. */
const DAILY_CHANCE = 1 / 330;

export const isBuilt = (lot: Lot): boolean => lot.status === 'active' && lot.zone !== 'park';

const distance = (lot: Lot, x: number, z: number): number => Math.hypot(lot.x + 1 - x, lot.z + 1 - z);

/** Starts a disaster somewhere that matters. One runs at a time. */
export const beginDisaster = (state: CityState, kind: DisasterKind): CityState => {
  const { seed, day } = state;
  const built = state.lots.filter((lot) => isBuilt(lot) && lot.zone !== 'service');
  const target = built[Math.floor(hash(seed, day, 801) * built.length)];
  if (state.disaster || !target) return state;
  const heading = hash(seed, day, 802) * Math.PI * 2;
  const centre = GRID / 2;
  const base = { kind, since: day, until: day + LENGTH[kind], heading, health: 1 };
  const at = { x: target.x + 1, z: target.z + 1 };
  switch (kind) {
    case 'saucer':
      return {
        ...state,
        disaster: { ...base, x: centre - Math.cos(heading) * 46, z: centre - Math.sin(heading) * 46 },
      };
    case 'earthquake': {
      const magnitude = Math.round((5.6 + hash(seed, day, 808) * 2.2) * 10) / 10;
      return {
        ...state,
        disaster: { ...base, ...at, magnitude },
        fault: { ...at, heading, magnitude, day },
      };
    }
    case 'wildfire': {
      const start = wildfireStart(state);
      return start
        ? {
            ...state,
            disaster: { ...base, ...start },
            // It is well alight by the time anyone notices.
            blazes: [
              patchAt(start.x, start.z),
              patchAt(start.x + Math.cos(start.heading) * PATCH, start.z + Math.sin(start.heading) * PATCH),
              patchAt(start.x - Math.sin(start.heading) * PATCH, start.z + Math.cos(start.heading) * PATCH),
            ]
              .filter((patch, i, all) => all.indexOf(patch) === i)
              .map((patch) => ({ patch, fuel: 1 })),
          }
        : state;
    }
    default:
      return { ...state, disaster: { ...base, ...at } };
  }
};

const steer = (state: CityState, saucer: Disaster): Disaster => {
  const { seed, day } = state;
  const built = state.lots.filter(isBuilt);
  // It picks a new building to visit every ten days.
  const goal = built[Math.floor(hash(seed, Math.floor(day / 10), 803) * built.length)];
  const [gx, gz] = goal ? [goal.x + 1, goal.z + 1] : [GRID / 2, GRID / 2];
  const gap = Math.hypot(gx - saucer.x, gz - saucer.z);
  const step = Math.min(gap, 1.5);
  const heading = Math.atan2(gz - saucer.z, gx - saucer.x);
  const { beam: _, ...rest } = saucer;
  const below = goal && gap < 2 && day % 10 > 5 && isBuilt(goal) ? { beam: goal.id } : {};
  return {
    ...rest,
    ...below,
    heading,
    x: saucer.x + Math.cos(heading) * step,
    z: saucer.z + Math.sin(heading) * step,
  };
};

const jetsOver = (state: CityState): number =>
  state.units.filter((unit) => unit.kind === 'jet' && unit.mode === 'working').length;

/** Moves the current disaster on by a day, or lets a new one begin. */
export const stepDisaster = (state: CityState): CityState => {
  const { disaster, seed, day } = state;
  if (!disaster) {
    if (
      !state.disasters ||
      state.population < MIN_POPULATION ||
      hash(seed, day, 804) > DAILY_CHANCE * (isParched(state) ? 1.8 : 1)
    )
      return state;
    const kinds: readonly DisasterKind[] = isDry(day)
      ? ['wildfire', 'wildfire', 'fire', 'earthquake', 'meteor']
      : ['fire', 'fire', 'earthquake', 'meteor'];
    return beginDisaster(state, kinds[Math.floor(hash(seed, day, 805) * kinds.length)] as DisasterKind);
  }
  if (disaster.kind === 'wildfire') {
    const woods = stepWildfire(state, disaster.heading);
    const centre = blazeCentre(woods.blazes);
    const { disaster: _, ...rest } = state;
    return centre && day < disaster.until
      ? { ...state, ...woods, disaster: { ...disaster, ...centre } }
      : { ...rest, ...woods, blazes: [] };
  }
  const health = disaster.kind === 'saucer' ? disaster.health - jetsOver(state) * 0.011 : disaster.health;
  if (day >= disaster.until || health <= 0) {
    const { disaster: _, ...rest } = state;
    return rest;
  }
  const moved = disaster.kind === 'saucer' ? steer(state, disaster) : disaster;
  return { ...state, disaster: { ...moved, health } };
};

export type Harm = { readonly cause: Cause; readonly wrecked: boolean };

/** What today's disaster does to one lot: wreck it, or set it alight. */
export const harmTo = (
  state: CityState,
  lot: Lot,
  opening: ReadonlySet<number> = new Set(),
): Harm | undefined => {
  const { disaster, seed, day } = state;
  if (!disaster || lot.zone === 'park' || lot.status === 'empty' || lot.status === 'ruined') return undefined;
  const age = day - disaster.since;
  const gap = distance(lot, disaster.x, disaster.z);
  const roll = hash(seed, day, lot.id, 806);
  switch (disaster.kind) {
    case 'fire':
      return age <= 1 && gap < 4.6 && roll < 0.8 ? { cause: 'fire', wrecked: false } : undefined;
    case 'meteor':
      if (age !== METEOR_FALL) return undefined;
      if (gap < 2.9) return { cause: 'meteor', wrecked: true };
      return gap < 6 && roll < 0.55 ? { cause: 'meteor', wrecked: false } : undefined;
    case 'earthquake': {
      // Nothing survives the ground opening beneath it.
      if (isSplit(opening, lot)) return { cause: 'earthquake', wrecked: true };
      const force = faultForce(disaster, lot.x + 1, lot.z + 1) * shaking(age);
      if (roll < 0.022 * force) return { cause: 'earthquake', wrecked: true };
      return roll > 1 - 0.008 * force ? { cause: 'earthquake', wrecked: false } : undefined;
    }
    case 'wildfire':
      return lot.status === 'active' && roll < embersNear(state, lot) * 0.028 * dampness(state)
        ? { cause: 'wildfire', wrecked: false }
        : undefined;
    case 'saucer':
      return disaster.beam === lot.id && lot.status === 'active'
        ? { cause: 'saucer', wrecked: false }
        : undefined;
  }
};

/** The chance that an ordinary building catches fire today. */
const ACCIDENT = 0.000012;

/** How likely a lot is to catch fire from its neighbours, or by accident. */
export const catchesFire = (state: CityState, lot: Lot, burning: readonly Lot[]): boolean => {
  if (!isBuilt(lot)) return false;
  const nearby = burning
    .filter((other) => distance(lot, other.x + 1, other.z + 1) <= 3.1)
    .reduce((sum, other) => sum + (other.heat ?? 0), 0);
  const accident = state.population > 400 && state.disasters ? ACCIDENT * (1 + 3 * state.neglect) : 0;
  // Candles and camping stoves, when the heating is off.
  const makeshift = accident > 0 && lot.dark && isFreezing(state, lot) ? 5 : 1;
  const risk = nearby * 0.0075 * dampness(state) + accident * makeshift * (lot.zone === 'service' ? 0 : 1);
  return risk > 0 && hash(state.seed, state.day, lot.id, 807) < risk;
};

export const ignite = (state: CityState, lot: Lot, cause: Cause, heat = 0.25): Lot => ({
  ...lot,
  status: 'burning',
  since: state.day,
  cause,
  heat: clamp(Math.max(lot.heat ?? 0, heat), 0, 1),
  damage: lot.damage ?? 0,
});
