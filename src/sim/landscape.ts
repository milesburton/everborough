import { GRID } from '../config.ts';
import { clamp, fractal, hash, noise, pick, smoothstep } from './random.ts';

/** Seeds below this belong to the first maps, whose river always ran west to east. Saved cities rely on them. */
export const FIRST_VARIED_SEED = 1_000_000;
/** Maps from here up may have a diagonal avenue. */
export const FIRST_AVENUE_SEED = 10_000_000;
/** The same map every time, so people testing the game can compare like with like. */
export const TEST_SEED = 42;
/** Turns a number from 0 to 1 into the seed of a new city. */
export const newSeed = (roll: number): number => FIRST_AVENUE_SEED + Math.floor(roll * 9_000_000);
export const isVaried = (seed: number): boolean => seed >= FIRST_VARIED_SEED;

export interface Spot {
  readonly x: number;
  readonly z: number;
}

const KINDS = [
  'river',
  'river',
  'river',
  'lake',
  'lake',
  'fork',
  'fork',
  'coast',
  'estuary',
  'estuary',
] as const;
export type LandscapeKind = (typeof KINDS)[number];

/** A line across the map with a value every half tile, so that it is quick to look up. */
interface Course {
  readonly heading: number;
  readonly middle: Float32Array;
  readonly half: Float32Array;
  /** Shrinks sideways distances where the line runs at a slant. */
  readonly slant: Float32Array;
}

interface Round {
  readonly x: number;
  readonly z: number;
  readonly radius: number;
}

export interface Landscape {
  readonly kind: LandscapeKind;
  readonly rivers: readonly Course[];
  readonly shore?: Course;
  readonly lake?: Round;
  readonly knolls: readonly (Round & { readonly height: number })[];
  /** Where the hills round the edge stand back, by how much, and how tall they are. */
  readonly open: { readonly heading: number; readonly by: number; readonly tall: number };
  /** The water that planes fill up from. */
  readonly fairway: Course;
}

const CENTRE = GRID / 2;
const REACH = 210;
const STEP = 0.5;

const course = (heading: number, middleAt: (u: number) => number, halfAt: (u: number) => number): Course => {
  const points = Array.from({ length: (REACH * 2) / STEP + 1 }, (_, i) => i * STEP - REACH);
  const middle = Float32Array.from(points, middleAt);
  const slant = middle.map((value, i) => 1 / Math.hypot(1, ((middle[i + 1] ?? value) - value) / STEP));
  return { heading, middle, half: Float32Array.from(points, halfAt), slant };
};

const read = (table: Float32Array, u: number): number => {
  const at = clamp((u + REACH) / STEP, 0, table.length - 1.001);
  const i = Math.floor(at);
  const [a, b] = [table[i] as number, table[i + 1] as number];
  return a + (b - a) * (at - i);
};

/** How far along a line a place is, and how far to its right. */
const relative = (heading: number, x: number, z: number): readonly [number, number] => {
  const [dx, dz, cos, sin] = [x - CENTRE, z - CENTRE, Math.cos(heading), Math.sin(heading)];
  return [dx * cos + dz * sin, dz * cos - dx * sin];
};
const spotOn = (line: Course, u: number): Spot => {
  const [v, cos, sin] = [read(line.middle, u), Math.cos(line.heading), Math.sin(line.heading)];
  return { x: CENTRE + u * cos - v * sin, z: CENTRE + u * sin + v * cos };
};

const toRiver = (river: Course, x: number, z: number): number => {
  const [u, v] = relative(river.heading, x, z);
  return Math.abs(v - read(river.middle, u)) * read(river.slant, u) - read(river.half, u);
};
const toShore = (shore: Course, x: number, z: number): number => {
  const [u, v] = relative(shore.heading, x, z);
  return (read(shore.middle, u) - v) * read(shore.slant, u);
};
const toLake = (seed: number, { x: cx, z: cz, radius }: Round, x: number, z: number): number => {
  const far = Math.hypot(x - cx, z - cz);
  if (far > radius * 3) return far - radius;
  const [ux, uz] = far > 0 ? [(x - cx) / far, (z - cz) / far] : [0, 0];
  return far - radius * (0.72 + noise(seed + 71, ux * 1.6 + 5, uz * 1.6 + 5) * 0.56);
};

/** Distance to the nearest water in tiles. Negative on the water. */
export const waterDistance = (seed: number, land: Landscape, x: number, z: number): number => {
  const shore = land.shore ? toShore(land.shore, x, z) : Number.POSITIVE_INFINITY;
  const lake = land.lake ? toLake(seed, land.lake, x, z) : Number.POSITIVE_INFINITY;
  return land.rivers.reduce(
    (nearest, river) => Math.min(nearest, toRiver(river, x, z)),
    Math.min(shore, lake),
  );
};

export const landHeight = (seed: number, land: Landscape, x: number, z: number): number => {
  const { knolls, open } = land;
  const [dx, dz] = [x - CENTRE, z - CENTRE];
  const radius = Math.hypot(dx, dz) / CENTRE;
  const water = waterDistance(seed, land, x, z);
  const edge =
    0.84 +
    (noise(seed + 21, x / 20, z / 20) - 0.5) * 0.36 +
    open.by * Math.cos(Math.atan2(dz, dx) - open.heading);
  const ring =
    smoothstep(edge, edge + 0.75, radius) * (3 + 15 * open.tall * fractal(seed + 31, x / 26, z / 26));
  const inland = knolls.reduce((sum, knoll) => {
    const far = Math.hypot(x - knoll.x, z - knoll.z) / knoll.radius;
    if (far > 1.4) return sum;
    return sum + knoll.height * smoothstep(1, 0.1, far + (noise(seed + 72, x / 5, z / 5) - 0.5) * 0.5);
  }, 0);
  return (ring + inland) * smoothstep(1, 16, water) - 0.9 * smoothstep(0.6, -1.6, water);
};

const between = (low: number, high: number, roll: number): number => low + (high - low) * roll;

/** One try at a map. The kind of map stays the same, and the other rolls differ each time. */
const draft = (seed: number, attempt: number): Landscape => {
  const roll = (salt: number): number => hash(seed, attempt, salt, 921);
  const kind = pick(KINDS, hash(seed, 922));
  const heading = roll(2) * Math.PI * 2;
  const wander = (salt: number, size: number) => (u: number) =>
    (noise(seed + salt, u / 34 + attempt * 50, 0) - 0.5) * size +
    (noise(seed + salt + 1, u / 13, 0) - 0.5) * 7;
  const width = between(2, 3.6, roll(3));
  const breadth = (scale: number) => (u: number) => (width + noise(seed + 13, u / 22, 0) * 2.4) * scale;

  const bends = wander(11, between(14, 38, roll(4)));
  const away = (roll(5) < 0.5 ? -1 : 1) * between(13, kind === 'lake' ? 34 : 24, roll(6));
  const main = (u: number): number => away + bends(u) - bends(0);
  const river = course(heading, main, breadth(1));

  const beach = wander(15, between(12, 30, roll(7)));
  const inland = kind === 'estuary' ? between(28, 42, roll(8)) : between(20, 38, roll(8));
  const line = (out: number) => (u: number) => inland + beach(u) - beach(0) + out;
  const shore = course(heading, line(0), () => 0);
  const seaLane = course(heading, line(8), () => 6);

  const open = {
    heading: roll(9) * Math.PI * 2,
    by: between(0.04, 0.24, roll(10)),
    tall: between(0.4, 1.5, roll(11)),
  };
  const knolls = Array.from({ length: Math.floor(roll(12) * 4) }, (_, i) => {
    const [angle, far] = [roll(20 + i) * Math.PI * 2, between(22, 46, roll(30 + i))];
    return {
      x: CENTRE + Math.cos(angle) * far,
      z: CENTRE + Math.sin(angle) * far,
      radius: between(6, 13, roll(40 + i)),
      height: between(2.5, 6.5, roll(50 + i)),
    };
  });
  const common = { kind, knolls, open };

  switch (kind) {
    case 'river':
      return { ...common, rivers: [river], fairway: river };
    case 'lake': {
      const at = spotOn(river, between(-26, 26, roll(13)));
      return {
        ...common,
        rivers: [river],
        lake: { ...at, radius: between(9, 16, roll(14)) },
        fairway: river,
      };
    }
    case 'fork': {
      const from = between(-30, 10, roll(13));
      const side = Math.sign(away) * (roll(14) < 0.65 ? -1 : 1);
      const spread = between(0.55, 0.95, roll(15));
      const apart = (u: number): number => side * spread * (Math.hypot(Math.max(0, u - from), 9) - 9);
      const branch = course(heading, (u) => main(u) + apart(u), breadth(0.75));
      return { ...common, rivers: [river, branch], fairway: river };
    }
    case 'coast':
      return { ...common, rivers: [], shore, fairway: seaLane };
    case 'estuary': {
      const inflow = course(heading + Math.PI / 2 + between(-0.35, 0.35, roll(13)), main, breadth(0.85));
      return { ...common, rivers: [inflow], shore, fairway: seaLane };
    }
  }
};

const SAMPLE = 4;
const TRIES = 80;
/** Whether there is a dry centre to start from, and room for a city around it. */
const isLiveable = (seed: number, land: Landscape): boolean => {
  const flat = (x: number, z: number): boolean => Math.abs(landHeight(seed, land, x, z)) < 0.02;
  const steps = (from: number, to: number) =>
    Array.from({ length: Math.floor((to - from) / SAMPLE) + 1 }, (_, i) => from + i * SAMPLE);
  const share = (from: number, to: number): number => {
    const spots = steps(from, to).flatMap((x) => steps(from, to).map((z) => flat(x, z)));
    return spots.filter(Boolean).length / spots.length;
  };
  return share(CENTRE - 8, CENTRE + 8) === 1 && share(2, GRID - 2) > 0.5;
};

const known = new Map<number, Landscape>();
/** The lie of the land for a seed: where its rivers, shores and hills are. */
export const landscapeOf = (seed: number): Landscape => {
  const found = known.get(seed);
  if (found) return found;
  const tries = Array.from({ length: TRIES }, (_, attempt) => attempt);
  const good = tries.find((attempt) => isLiveable(seed, draft(seed, attempt)));
  const land = draft(seed, good ?? 0);
  known.set(seed, land);
  return land;
};

/** A point on the water that planes fill up from. Counted in tiles from one edge of the map to the other. */
export const varied = {
  spot: (seed: number, along: number): Spot => spotOn(landscapeOf(seed).fairway, along - CENTRE),
  along: (seed: number, { x, z }: Spot): number =>
    relative(landscapeOf(seed).fairway.heading, x, z)[0] + CENTRE,
  sideways: (seed: number, along: number): number => read(landscapeOf(seed).fairway.middle, along - CENTRE),
  heading: (seed: number): number => landscapeOf(seed).fairway.heading,
};
