import { GRID } from '../config.ts';
import { clamp, hash } from './random.ts';
import type { Cause, CityState, Disaster, DisasterKind, Lot } from './types.ts';

export const DISASTER_NAMES: Readonly<Record<DisasterKind, string>> = {
  fire: 'Major fire',
  earthquake: 'Earthquake',
  meteor: 'Meteor strike',
  saucer: 'Alien saucer',
};

const LENGTH: Readonly<Record<DisasterKind, number>> = { fire: 4, earthquake: 9, meteor: 14, saucer: 130 };
/** Days between a meteor being seen and landing. */
export const METEOR_FALL = 8;
/** A town smaller than this is left in peace. */
const MIN_POPULATION = 1200;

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
  const at =
    kind === 'saucer'
      ? { x: centre - Math.cos(heading) * 46, z: centre - Math.sin(heading) * 46 }
      : { x: target.x + 1, z: target.z + 1 };
  return { ...state, disaster: { kind, since: day, until: day + LENGTH[kind], ...at, heading, health: 1 } };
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
    if (!state.disasters || state.population < MIN_POPULATION || hash(seed, day, 804) > 1 / 800) return state;
    const kinds: readonly DisasterKind[] = ['fire', 'fire', 'earthquake', 'meteor', 'saucer'];
    return beginDisaster(state, kinds[Math.floor(hash(seed, day, 805) * kinds.length)] as DisasterKind);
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
export const harmTo = (state: CityState, lot: Lot): Harm | undefined => {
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
      const force = Math.exp(-gap / 16);
      if (roll < 0.016 * force) return { cause: 'earthquake', wrecked: true };
      return roll > 1 - 0.006 * force ? { cause: 'earthquake', wrecked: false } : undefined;
    }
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
  const accident = state.population > 400 && state.disasters ? ACCIDENT : 0;
  const risk = nearby * 0.0075 * dampness(state) + accident * (lot.zone === 'service' ? 0 : 1);
  return risk > 0 && hash(state.seed, state.day, lot.id, 807) < risk;
};

/** Rain and snow hold fires back. */
export const dampness = ({ weather }: CityState): number =>
  weather.kind === 'rain' || weather.kind === 'storm' || weather.kind === 'flood'
    ? 0.35
    : weather.kind === 'snow'
      ? 0.5
      : 1;

export const ignite = (state: CityState, lot: Lot, cause: Cause, heat = 0.25): Lot => ({
  ...lot,
  status: 'burning',
  since: state.day,
  cause,
  heat: clamp(Math.max(lot.heat ?? 0, heat), 0, 1),
  damage: lot.damage ?? 0,
});
