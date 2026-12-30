import { GRID } from '../config.ts';
import { neighbours, PATCH, patchAt, patchCentre } from './forest.ts';
import type { Spot } from './landscape.ts';
import { alongFairway, cellIndex, fairway, fairwayBend, fairwayHeading, inGrid } from './terrain.ts';
import type { Blaze, CityState, Flight, Unit } from './types.ts';

/** Tiles covered in a day, in the air and along the river. */
export const BOMBER_SPEED = 6.4;
const SKIM_SPEED = 4.6;
const TURN_RADIUS = 4.2;
/** The pilot follows the river this far: down, along the water, then up again. */
export const RUN = { descend: 8, skim: 11, climb: 6 } as const;
const RUN_LENGTH = RUN.descend + RUN.skim + RUN.climb;
/** Tiles covered while the tank empties. */
const DROP_LENGTH = 12;
const STEP = 0.25;
/** Fires smaller than this are left to the helicopters. */
const WORTH_CALLING = 3;

const wrapped = (angle: number): number => Math.atan2(Math.sin(angle), Math.cos(angle));
const gapTo = (unit: Spot, goal: Spot): number => Math.hypot(goal.x - unit.x, goal.z - unit.z);

/** A straight stretch of river without bridges, handy for the fire and the plane. */
export const chooseRun = (
  state: Pick<CityState, 'seed' | 'roads'>,
  from: Spot,
  fire: Spot,
): Flight['run'] => {
  const { seed } = state;
  const roads = new Set(state.roads);
  const [aside, down] = [-Math.sin(fairwayHeading(seed)), Math.cos(fairwayHeading(seed))];
  const bridged = (along: number): boolean => {
    const { x, z } = fairway(seed, along);
    return [-1, 0, 1].some((side) => {
      const [cx, cz] = [Math.floor(x + aside * side), Math.floor(z + down * side)];
      return inGrid(cx, cz) && roads.has(cellIndex(cx, cz));
    });
  };
  const runs = [1, -1].flatMap((way) =>
    Array.from({ length: 27 }, (_, i) => 8 + i * 4).map((middle) => {
      const start = middle - (way * RUN_LENGTH) / 2;
      const low = Array.from({ length: RUN.skim + 5 }, (_, i) => start + way * (RUN.descend - 2 + i));
      const bends = low
        .slice(1)
        .reduce((sum, at) => sum + Math.abs(fairwayBend(seed, at) - fairwayBend(seed, at - way)), 0);
      const travel =
        gapTo(from, fairway(seed, start)) + gapTo(fairway(seed, start + way * RUN_LENGTH), fire) * 1.5;
      return { start, way: way as 1 | -1, cost: travel + bends * 2 + low.filter(bridged).length * 60 };
    }),
  );
  const { start, way } = runs.reduce((best, run) => (run.cost < best.cost ? run : best));
  return { start, way };
};

/** How far along its run a plane is, in tiles. */
export const runProgress = (seed: number, at: Spot, { start, way }: Flight['run']): number =>
  (alongFairway(seed, at) - start) * way;

/** The best place to drop: where the fire is freshest, as that is the edge that spreads. */
const chooseFire = (blazes: readonly Blaze[], from: Spot, taken: ReadonlySet<number>): number | undefined =>
  blazes
    .map(({ patch, fuel }) => {
      const around = neighbours(patch).filter((near) => blazes.some((blaze) => blaze.patch === near)).length;
      const crowded = taken.has(patch) ? 20 : 0;
      return { patch, cost: gapTo(from, patchCentre(patch)) * 0.2 - fuel * 9 - around * 0.5 + crowded };
    })
    .reduce<{ patch: number; cost: number } | undefined>(
      (best, one) => (best && best.cost <= one.cost ? best : one),
      undefined,
    )?.patch;

const goalOf = (seed: number, unit: Unit, flight: Flight): Spot => {
  if (unit.mode === 'back') return fairway(seed, alongFairway(seed, unit) < GRID / 2 ? -60 : GRID + 60);
  if (flight.stage === 'approach') {
    // Aiming behind the start, by less as it gets nearer, brings the plane in along the river.
    const { start, way } = flight.run;
    return fairway(seed, start - way * Math.min(14, gapTo(unit, fairway(seed, start)) * 0.55));
  }
  if (flight.stage === 'scoop') return fairway(seed, alongFairway(seed, unit) + flight.run.way * 3);
  return patchCentre(-unit.target - 1);
};

/** One small step: a plane can only turn so fast, and flies on until it has room to turn. */
const step = (seed: number, unit: Unit, flight: Flight, tiles: number): Unit => {
  const goal = goalOf(seed, unit, flight);
  const off = wrapped(Math.atan2(goal.z - unit.z, goal.x - unit.x) - flight.heading);
  const side = Math.sign(off) || 1;
  const pivot = {
    x: unit.x - Math.sin(flight.heading) * side * TURN_RADIUS,
    z: unit.z + Math.cos(flight.heading) * side * TURN_RADIUS,
  };
  const tooTight = flight.stage !== 'scoop' && gapTo(pivot, goal) < TURN_RADIUS * 0.95;
  const most = tiles / TURN_RADIUS;
  const emptying = flight.stage === 'drop' && unit.mode !== 'back';
  const turn = tooTight || emptying ? 0 : Math.max(-most, Math.min(most, off));
  const heading = wrapped(flight.heading + turn);
  const x = unit.x + Math.cos(heading) * tiles;
  const z = unit.z + Math.sin(heading) * tiles;
  const moved = { ...unit, x, z, flight: { ...flight, heading } };
  if (unit.mode === 'back') return moved;
  switch (flight.stage) {
    case 'approach': {
      const start = fairway(seed, flight.run.start);
      const next = fairway(seed, flight.run.start + flight.run.way);
      const lined = Math.abs(wrapped(Math.atan2(next.z - start.z, next.x - start.x) - heading)) < 0.5;
      const joined = lined && gapTo({ x, z }, start) < 1.5;
      return joined ? { ...moved, flight: { ...moved.flight, stage: 'scoop' } } : moved;
    }
    case 'scoop': {
      const along = runProgress(seed, { x, z }, flight.run);
      const water = Math.max(flight.water, Math.min(1, Math.max(0, (along - RUN.descend) / RUN.skim)));
      const stage = along >= RUN_LENGTH ? 'attack' : 'scoop';
      return { ...moved, flight: { ...moved.flight, water, stage } };
    }
    case 'attack': {
      const ahead = Math.cos(wrapped(Math.atan2(goal.z - z, goal.x - x) - heading));
      const lined = ahead > 0.8 && gapTo({ x, z }, goal) < DROP_LENGTH / 2;
      return lined ? { ...moved, mode: 'working', flight: { ...moved.flight, stage: 'drop' } } : moved;
    }
    case 'drop':
      return {
        ...moved,
        flight: { ...moved.flight, water: Math.max(0, flight.water - tiles / DROP_LENGTH) },
      };
  }
};

/** Flies a plane for part of a day. The view uses this too, to move it smoothly between days. */
export const glide = (seed: number, unit: Unit, days: number): Unit => {
  const pace = unit.flight?.stage === 'scoop' ? SKIM_SPEED : BOMBER_SPEED;
  const tiles = pace * days;
  const count = Math.ceil(tiles / STEP);
  return Array.from({ length: count }).reduce<Unit>(
    (at, _, i) => (at.flight ? step(seed, at, at.flight, Math.min(STEP, tiles - i * STEP)) : at),
    unit,
  );
};

/** Gives orders for the day, then flies. Returns undefined once the plane has left. */
export const flyBomber = (state: CityState, unit: Unit, taken: ReadonlySet<number>): Unit | undefined => {
  const { blazes, seed } = state;
  const { flight } = unit;
  if (!flight) return undefined;
  const ordered = ((): Unit => {
    if (unit.mode === 'back') return unit;
    if (blazes.length === 0) return { ...unit, mode: 'back' };
    if (flight.stage === 'drop')
      return flight.water > 0.01
        ? unit
        : {
            ...unit,
            mode: 'out',
            flight: {
              ...flight,
              water: 0,
              stage: 'approach',
              run: chooseRun(state, unit, patchCentre(-unit.target - 1)),
            },
          };
    // The fire has moved on by the time the tank is full, so the target is picked again.
    const gone = !blazes.some(({ patch }) => patch === -unit.target - 1);
    const fresh = gone ? chooseFire(blazes, unit, taken) : undefined;
    return fresh === undefined ? unit : { ...unit, target: -fresh - 1 };
  })();
  const moved = glide(seed, ordered, 1);
  const along = alongFairway(seed, moved);
  const left = moved.mode === 'back' && (along < -45 || along > GRID + 45);
  return left ? undefined : moved;
};

/** The region sends two planes to a wildfire, and a third if the city has an air base to run it from. */
/** With the river very low, only one plane at a time can fill up safely. */
const TOO_LOW = -0.55;

export const bombersWanted = ({
  blazes,
  lots,
  weather,
}: Pick<CityState, 'blazes' | 'lots' | 'weather'>): number =>
  blazes.length < WORTH_CALLING
    ? 0
    : weather.river < TOO_LOW
      ? 1
      : lots.some((lot) => lot.service === 'airbase' && lot.status === 'active')
        ? 3
        : 2;

/** Calls in the planes that are still missing. */
export const callBombers = (state: CityState, units: readonly Unit[]): readonly Unit[] => {
  const flying = units.filter((unit) => unit.kind === 'bomber' && unit.mode !== 'back');
  if (flying.length >= bombersWanted(state)) return units;
  const taken = new Set(flying.map((unit) => -unit.target - 1));
  const forwards = flying.length % 2 === 0;
  const from = fairway(state.seed, forwards ? -16 : GRID + 16);
  const patch = chooseFire(state.blazes, from, taken);
  if (patch === undefined) return units;
  const run = chooseRun(state, from, patchCentre(patch));
  const id = units.reduce((max, unit) => Math.max(max, unit.id), state.day * 100) + 1;
  const flight: Flight = {
    stage: 'approach',
    heading: wrapped(fairwayHeading(state.seed) + (forwards ? 0 : Math.PI)),
    water: 0,
    run,
  };
  return [
    ...units,
    { id, kind: 'bomber', home: 0, target: -patch - 1, mode: 'out', route: [], ...from, flight },
  ];
};

/** The woodland a plane has soaked in the last day: the line it flew along, and a little each side. */
export const soakedBy = (unit: Unit): readonly (readonly [number, number])[] => {
  const { flight } = unit;
  if (unit.kind !== 'bomber' || flight?.stage !== 'drop') return [];
  const under = new Set(
    Array.from({ length: Math.ceil(BOMBER_SPEED / PATCH) + 1 }, (_, i) => {
      const back = Math.min(BOMBER_SPEED, i * PATCH);
      return patchAt(unit.x - Math.cos(flight.heading) * back, unit.z - Math.sin(flight.heading) * back);
    }),
  );
  const beside = new Set([...under].flatMap(neighbours).filter((patch) => !under.has(patch)));
  return [...[...under].map((p) => [p, 1] as const), ...[...beside].map((p) => [p, 0.45] as const)];
};
