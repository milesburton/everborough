import { GRID } from '../config.ts';
import { FIRST_AVENUE_SEED } from './landscape.ts';
import { cellsOf, faceRoad } from './lots.ts';
import { besideDiagonal, diagonalBetween } from './network.ts';
import type { Block, Bridge, Plan } from './plan.ts';
import { hash, pick } from './random.ts';
import { cellIndex, cellX, cellZ, groundAt, inGrid, type Terrain } from './terrain.ts';
import type { LotSite } from './types.ts';

/** The roads round a block, as the lines they run along. */
interface Ring {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

/** Lines closer than this leave no room for two rows of buildings. */
const NARROW = 5;
const CENTRE = GRID / 2;
const range = (from: number, to: number): readonly number[] =>
  Array.from({ length: Math.max(0, to - from) }, (_, i) => from + i);
const pairs = (line: readonly number[]) =>
  line.slice(1).map((end, i): readonly [number, number] => [line[i] as number, end]);

const LAYOUTS = ['old', 'boroughs', 'boroughs', 'grid'] as const;
export type Layout = (typeof LAYOUTS)[number];
/** Winding old streets, boroughs that each have their own pattern, or one planned grid. */
export const layoutOf = (seed: number): Layout => pick(LAYOUTS, hash(seed, 931));

/** Main roads along one axis, spreading out from the centre. */
const mainRoads = (seed: number, axis: number): readonly number[] => {
  const walk = (at: number, way: 1 | -1, i: number): readonly number[] => {
    const next = at + way * (15 + Math.floor(hash(seed, axis, i, 932) * 11));
    const last = way > 0 ? GRID - 2 : 1;
    if ((last - next) * way < NARROW * 2) return [at, last];
    return [at, ...walk(next, way, i + way)];
  };
  const start = CENTRE - 4 - Math.floor(hash(seed, axis, 933) * 8);
  return [...new Set([...walk(start, 1, 1), ...walk(start, -1, -1)])].sort((a, b) => a - b);
};

/** Cuts a length into parts as near to the wanted size as they fit. */
const evenly = (from: number, to: number, size: number): readonly number[] => {
  const count = Math.max(1, Math.min(Math.floor((to - from) / NARROW), Math.round((to - from) / size)));
  return Array.from({ length: count + 1 }, (_, i) => Math.round(from + ((to - from) * i) / count));
};

/** Long blocks in rows, running one way or the other. */
const rows = ({ left, right, top, bottom }: Ring, long: number, across: boolean): readonly Ring[] => {
  const xs = evenly(left, right, across ? long : NARROW);
  const zs = evenly(top, bottom, across ? NARROW : long);
  return pairs(xs).flatMap(([l, r]) => pairs(zs).map(([t, b]) => ({ left: l, right: r, top: t, bottom: b })));
};

/** Splits an area at random until only small blocks are left, as if it had grown lane by lane. */
const lanes = (seed: number, ring: Ring): readonly Ring[] => {
  const { left, right, top, bottom } = ring;
  const [wide, deep] = [right - left, bottom - top];
  const roll = (salt: number): number => hash(seed, left * GRID + top, right * GRID + bottom, salt);
  const [long, short] = [Math.max(wide, deep), Math.min(wide, deep)];
  const settled = long < NARROW * 2 || (long <= 12 && short <= 6 && roll(934) < 0.6);
  if (settled) return [ring];
  const cut = NARROW + Math.floor(roll(935) * (long - NARROW * 2 + 1));
  const parts =
    wide >= deep
      ? [
          { ...ring, right: left + cut },
          { ...ring, left: left + cut },
        ]
      : [
          { ...ring, bottom: top + cut },
          { ...ring, top: top + cut },
        ];
  return parts.flatMap((part) => lanes(seed, part));
};

const ringCells = ({ left, right, top, bottom }: Ring): readonly number[] => [
  ...range(left, right + 1).flatMap((x) => [cellIndex(x, top), cellIndex(x, bottom)]),
  ...range(top + 1, bottom).flatMap((z) => [cellIndex(left, z), cellIndex(right, z)]),
];

/** Pulls a block back from water or a hill, so that its roads follow the edge in steps. */
const fitted = (terrain: Terrain, ring: Ring): Ring | undefined => {
  const isDry = (candidate: Ring): boolean =>
    ringCells(candidate).every((cell) => terrain.cells[cell] === 'land');
  if (isDry(ring)) return ring;
  // One tile back would only lay a second road beside the first.
  const spare = (size: number): readonly number[] => [0, ...range(2, size - NARROW + 1)];
  const { left, right, top, bottom } = ring;
  const [wide, deep] = [spare(right - left), spare(bottom - top)];
  return wide
    .flatMap((x) => deep.map((z) => [x, z] as const))
    .toSorted(
      ([ax, az], [bx, bz]) =>
        ax * (bottom - top) + az * (right - left) - bx * (bottom - top) - bz * (right - left),
    )
    .flatMap(([x, z]) => [
      { left: left + x, right, top: top + z, bottom },
      { left, right: right - x, top: top + z, bottom },
      { left: left + x, right, top, bottom: bottom - z },
      { left, right: right - x, top, bottom: bottom - z },
    ])
    .find(isDry);
};

/** Plots all round the inside of a block. Anything left in the middle is garden. */
const sitesOf = (terrain: Terrain, { left, right, top, bottom }: Ring): readonly LotSite[] => {
  const along = (from: number, to: number) => range(0, Math.floor((to - from) / 2)).map((i) => from + i * 2);
  const rowsOf = along(left + 1, right).flatMap((x): readonly LotSite[] => [
    { x, z: top + 1, facing: 'north' },
    { x, z: bottom - 2, facing: 'south' },
  ]);
  const sides = along(top + 3, bottom - 2).flatMap((z): readonly LotSite[] => [
    { x: left + 1, z, facing: 'west' },
    { x: right - 2, z, facing: 'east' },
  ]);
  const isFree = ({ x, z }: LotSite) =>
    [0, 1].every((dx) => [0, 1].every((dz) => groundAt(terrain, x + dx, z + dz) === 'land'));
  return [...rowsOf, ...sides].filter(isFree);
};

const ringsFor = (seed: number): readonly Ring[] => {
  const layout = layoutOf(seed);
  const [xs, zs] = [mainRoads(seed, 1), mainRoads(seed, 2)];
  const long = pick([7, 9, 11, 13], hash(seed, 936));
  const across = hash(seed, 937) < 0.5;
  return pairs(xs).flatMap(([left, right]) =>
    pairs(zs).flatMap(([top, bottom]) => {
      const area = { left, right, top, bottom };
      const far = Math.hypot((left + right) / 2 - CENTRE, (top + bottom) / 2 - CENTRE);
      const roll = (salt: number): number => hash(seed, left * GRID + top, salt);
      if (layout === 'grid') return rows(area, long, across);
      // Old streets in the middle, and planned ones further out.
      if (far < (layout === 'old' ? 38 : 14) || roll(938) < 0.2) return lanes(seed, area);
      return rows(area, pick([7, 9, 11, 13], roll(939)), roll(940) < 0.5);
    }),
  );
};

/** Longest gap a bridge can span, and how far apart bridges stand. */
const SPAN = 26;
const APART = 9;

/** Straight crossings from a road on one bank to a road on the other. */
const bridgesFor = (terrain: Terrain, served: ReadonlySet<number>): readonly Bridge[] => {
  const crossing = (cell: number, [dx, dz]: readonly [number, number]): readonly number[] | undefined => {
    const [x, z] = [cellX(cell), cellZ(cell)];
    const at = (i: number): number | undefined =>
      inGrid(x + dx * i, z + dz * i) ? cellIndex(x + dx * i, z + dz * i) : undefined;
    const end = range(1, SPAN + 1).find((i) => {
      const next = at(i);
      return next === undefined || served.has(next) || terrain.cells[next] === 'hill';
    });
    const far = end === undefined ? undefined : at(end);
    if (end === undefined || end < 3 || far === undefined || !served.has(far)) return undefined;
    const cells = range(0, end + 1).map((i) => at(i) as number);
    const between = cells.slice(1, -1);
    const side = dx === 0 ? 1 : GRID;
    const clear = between.every((c) => !served.has(c + side) && !served.has(c - side));
    return clear && between.some((c) => terrain.cells[c] === 'water') ? cells : undefined;
  };
  const middleOf = (cells: readonly number[]): readonly [number, number] => {
    const cell = cells[Math.floor(cells.length / 2)] as number;
    return [cellX(cell), cellZ(cell)];
  };
  const found = [...served]
    .flatMap((cell) => [crossing(cell, [1, 0]), crossing(cell, [0, 1])])
    .filter((cells) => cells !== undefined)
    .toSorted((a, b) => a.length - b.length || (a[0] as number) - (b[0] as number));
  const chosen = found.reduce<readonly (readonly number[])[]>((kept, cells) => {
    const [x, z] = middleOf(cells);
    const crowded = kept.some((other) => {
      const [ox, oz] = middleOf(other);
      const beside = new Set(other.flatMap((c) => [c, c + 1, c - 1, c + GRID, c - GRID]));
      return Math.hypot(x - ox, z - oz) < APART || cells.some((c) => beside.has(c));
    });
    return crowded ? kept : kept.concat([cells]);
  }, []);
  const fromCentre = (cells: readonly number[]): number => {
    const [x, z] = middleOf(cells);
    return Math.hypot(x - CENTRE, z - CENTRE);
  };
  return chosen.toSorted((a, b) => fromCentre(a) - fromCentre(b)).map((roads, id) => ({ id, roads }));
};

/** The tiles of the avenue that slants through the town centre, if this map has one. */
export const avenueOf = (seed: number): readonly number[] => {
  if (seed < FIRST_AVENUE_SEED || hash(seed, 941) < 0.2) return [];
  const slope = hash(seed, 942) < 0.5 ? 1 : -1;
  const shift = Math.floor(hash(seed, 943) * 13) - 6;
  return range(-AVENUE, AVENUE + 1)
    .map((i) => [CENTRE + i, CENTRE + shift + slope * i] as const)
    .filter(([x, z]) => inGrid(x, z))
    .map(([x, z]) => cellIndex(x, z));
};
/** How far the avenue reaches each way. */
const AVENUE = 44;

/** Cuts the avenue through a block, and turns the plots beside it to face it. */
const withAvenue = (terrain: Terrain, block: Block, avenue: readonly number[]): Block => {
  const { x, z, width, depth } = block;
  const isInside = (cell: number): boolean =>
    cellX(cell) >= x && cellX(cell) < x + width && cellZ(cell) >= z && cellZ(cell) < z + depth;
  const ring = new Set(block.roads);
  const diagonals = avenue
    .slice(1)
    .map((cell, i) => [avenue[i] as number, cell] as const)
    .filter((pair) => pair.some(isInside) && pair.every((cell) => isInside(cell) || ring.has(cell)))
    .map(([a, b]) => diagonalBetween(a, b))
    .filter((one) => one !== undefined);
  const inside = avenue.filter(isInside);
  const beside = diagonals.flatMap(besideDiagonal);
  if (inside.length === 0 || [...inside, ...beside].some((cell) => terrain.cells[cell] !== 'land'))
    return block;
  const roads = [...block.roads, ...inside];
  const network = new Set(roads);
  const spots = range(z, z + depth - 1).flatMap((sz) =>
    range(x, x + width - 1).map((sx) => faceRoad(network, sx, sz)),
  );
  // Plots along the edge stay where they are, and any gaps beside the avenue are filled.
  const { sites } = [...block.sites, ...spots]
    .filter((site) => site !== undefined)
    .reduce<{ readonly sites: readonly LotSite[]; readonly taken: ReadonlySet<number> }>(
      (done, site) => {
        const cells = cellsOf(site);
        return cells.some(
          (cell) => network.has(cell) || done.taken.has(cell) || terrain.cells[cell] !== 'land',
        )
          ? done
          : { sites: done.sites.concat(site), taken: new Set([...done.taken, ...cells]) };
      },
      { sites: [], taken: new Set() },
    );
  return { ...block, roads, diagonals, sites };
};

/** The street plan of a varied map. */
export const variedPlan = (terrain: Terrain): Plan => {
  const avenue = avenueOf(terrain.seed);
  const blocks = ringsFor(terrain.seed)
    .map((ring) => fitted(terrain, ring))
    .filter((ring) => ring !== undefined)
    .map(
      (ring, id): Block => ({
        id,
        x: ring.left + 1,
        z: ring.top + 1,
        width: ring.right - ring.left - 1,
        depth: ring.bottom - ring.top - 1,
        roads: ringCells(ring),
        sites: sitesOf(terrain, ring),
      }),
    )
    .map((block) => (avenue.length > 0 ? withAvenue(terrain, block, avenue) : block));
  return { blocks, bridges: bridgesFor(terrain, new Set(blocks.flatMap(({ roads }) => roads))) };
};
