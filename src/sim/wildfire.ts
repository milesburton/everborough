import { soakedBy } from './bomber.ts';
import { neighbours, PATCHES_ACROSS, patchAt, patchCentre, REGROWTH, woodland } from './forest.ts';
import { hash } from './random.ts';
import { cellX, cellZ } from './terrain.ts';
import type { Blaze, CityState, Disaster, Lot } from './types.ts';
import { monthOf } from './weather.ts';

const BURN_DAYS = 13;
/** Enough wood in a patch for fire to take hold. */
const FLAMMABLE = 0.35;
const MOST_AT_ONCE = 150;

/** Rain and snow hold fires back. */
export const dampness = ({ weather }: Pick<CityState, 'weather'>): number =>
  weather.kind === 'rain' || weather.kind === 'storm' || weather.kind === 'flood'
    ? 0.35
    : weather.kind === 'snow' || weather.kind === 'freeze'
      ? 0.5
      : weather.kind === 'drought'
        ? 1.25
        : weather.kind === 'heatwave'
          ? 1.12
          : 1;

/** Woods as dry as tinder. */
export const isParched = ({ weather }: Pick<CityState, 'weather'>): boolean =>
  weather.kind === 'drought' || weather.kind === 'heatwave';

/** The dry season runs from June to October. */
export const isDry = (day: number): boolean => monthOf(day) >= 5 && monthOf(day) <= 9;

/** Patches cleared for building. Roads and plots stop a fire. */
const builtOver = ({ lots, roads }: CityState): ReadonlySet<number> => {
  const counts = new Map<number, number>();
  const add = (patch: number, n: number) => counts.set(patch, (counts.get(patch) ?? 0) + n);
  for (const cell of roads) add(patchAt(cellX(cell), cellZ(cell)), 1);
  for (const lot of lots) add(patchAt(lot.x + 1, lot.z + 1), 4);
  return new Set([...counts].filter(([, n]) => n >= 4).map(([patch]) => patch));
};

const canBurn = (state: CityState): ((patch: number) => boolean) => {
  const wood = woodland(state.seed);
  const built = builtOver(state);
  const burnt = new Set(state.scorched.map(([patch]) => patch));
  return (patch) => (wood[patch] ?? 0) >= FLAMMABLE && !built.has(patch) && !burnt.has(patch);
};

/** Somewhere wooded, a little way outside town, with the wind blowing towards the streets. */
export const wildfireStart = (state: CityState): Pick<Disaster, 'x' | 'z' | 'heading'> | undefined => {
  const { seed, day, lots } = state;
  const burnable = canBurn(state);
  const places = lots.filter((lot) => lot.status === 'active' && lot.zone !== 'park');
  const near = Array.from({ length: PATCHES_ACROSS ** 2 }, (_, patch) => patch)
    .filter((patch) => burnable(patch) && neighbours(patch).filter(burnable).length >= 4)
    .map((patch) => {
      const at = patchCentre(patch);
      // Deep woods burn best.
      const depth = new Set(neighbours(patch).flatMap(neighbours).filter(burnable)).size;
      const closest = places.reduce<{ readonly lot?: Lot; readonly gap: number }>(
        (best, lot) => {
          const gap = Math.hypot(lot.x + 1 - at.x, lot.z + 1 - at.z);
          return gap < best.gap ? { lot, gap } : best;
        },
        { gap: Number.POSITIVE_INFINITY },
      );
      return { ...at, ...closest, depth };
    })
    .filter(({ gap }) => gap > 7 && gap < 30)
    .toSorted((a, b) => b.depth - a.depth);
  const spot = near[Math.floor(hash(seed, day, 811) * Math.ceil(near.length / 4))];
  if (!spot?.lot) return undefined;
  const towards = Math.atan2(spot.lot.z + 1 - spot.z, spot.lot.x + 1 - spot.x);
  return { x: spot.x, z: spot.z, heading: towards + (hash(seed, day, 812) - 0.5) * 0.9 };
};

/** Patches getting water today, and how much. */
const waterOn = ({ units }: CityState): ReadonlyMap<number, number> => {
  const drops = new Map<number, number>();
  const add = (patch: number, amount: number) => drops.set(patch, (drops.get(patch) ?? 0) + amount);
  for (const [patch, amount] of units.flatMap(soakedBy)) add(patch, amount);
  for (const unit of units)
    if (unit.kind === 'helicopter' && unit.mode === 'working' && unit.target < 0) {
      add(-unit.target - 1, 0.4);
      for (const patch of neighbours(-unit.target - 1)) add(patch, 0.12);
    }
  return drops;
};

/** Burns the woods for a day: embers blow downwind, and fuel runs out. */
export const stepWildfire = (state: CityState, wind: number): Pick<CityState, 'blazes' | 'scorched'> => {
  const { seed, day } = state;
  const wood = woodland(seed);
  const burnable = canBurn(state);
  const water = waterOn(state);
  const alight = new Set(state.blazes.map(({ patch }) => patch));
  const damp = dampness(state);
  const vigour = damp * (isDry(day) ? 1.3 : 0.8);
  const caught = new Set<number>();
  if (alight.size < MOST_AT_ONCE)
    for (const { patch, fuel } of state.blazes) {
      if (fuel > 0.92) continue;
      const from = patchCentre(patch);
      for (const next of neighbours(patch)) {
        if (alight.has(next) || caught.has(next) || !burnable(next)) continue;
        const to = patchCentre(next);
        const downwind = Math.cos(Math.atan2(to.z - from.z, to.x - from.x) - wind);
        const chance =
          0.125 * (wood[next] ?? 0) * vigour * (1 + 0.9 * downwind) * ((water.get(next) ?? 0) > 0 ? 0.25 : 1);
        if (hash(seed, day, patch, next, 813) < chance) caught.add(next);
      }
    }
  const burnt = state.blazes.map(
    ({ patch, fuel }): Blaze => ({
      patch,
      fuel: fuel - 1 / BURN_DAYS - (water.get(patch) ?? 0) - (1 - damp) * 0.1,
    }),
  );
  return {
    blazes: [...burnt.filter(({ fuel }) => fuel > 0), ...[...caught].map((patch) => ({ patch, fuel: 1 }))],
    scorched: [
      ...state.scorched,
      ...burnt.filter(({ fuel }) => fuel <= 0).map(({ patch }): readonly [number, number] => [patch, day]),
    ],
  };
};

/** Forgets patches that have grown back. */
export const regrow = ({ scorched, day }: CityState): CityState['scorched'] =>
  scorched.some(([, since]) => day - since >= REGROWTH)
    ? scorched.filter(([, since]) => day - since < REGROWTH)
    : scorched;

/** How much burning woodland is close enough to set a lot alight. */
export const embersNear = ({ blazes }: CityState, lot: Lot): number =>
  blazes.filter(({ patch }) => {
    const { x, z } = patchCentre(patch);
    return Math.hypot(lot.x + 1 - x, lot.z + 1 - z) < 4.6;
  }).length;

export const blazeCentre = (
  blazes: readonly Blaze[],
): { readonly x: number; readonly z: number } | undefined => {
  if (blazes.length === 0) return undefined;
  const spots = blazes.map(({ patch }) => patchCentre(patch));
  return {
    x: spots.reduce((sum, { x }) => sum + x, 0) / spots.length,
    z: spots.reduce((sum, { z }) => sum + z, 0) / spots.length,
  };
};
