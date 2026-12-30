import { GRID } from '../config.ts';
import { diagonalBetween } from './network.ts';
import { cellIndex, groundAt, type Terrain } from './terrain.ts';
import type { Facing, Lot, LotSite } from './types.ts';

export const FACINGS: readonly Facing[] = ['south', 'north', 'east', 'west'];

/** The four cells a lot covers. */
export const cellsOf = ({ x, z }: Pick<LotSite, 'x' | 'z'>): readonly number[] => [
  cellIndex(x, z),
  cellIndex(x + 1, z),
  cellIndex(x, z + 1),
  cellIndex(x + 1, z + 1),
];

/** The two cells in front of a lot, where its road should be. */
export const frontage = ({ x, z, facing }: LotSite): readonly number[] => {
  switch (facing) {
    case 'north':
      return [cellIndex(x, z - 1), cellIndex(x + 1, z - 1)];
    case 'south':
      return [cellIndex(x, z + 2), cellIndex(x + 1, z + 2)];
    case 'east':
      return [cellIndex(x + 2, z), cellIndex(x + 2, z + 1)];
    case 'west':
      return [cellIndex(x - 1, z), cellIndex(x - 1, z + 1)];
  }
};

export const hasRoad = (roads: ReadonlySet<number>, site: LotSite): boolean =>
  frontage(site).some((cell) => roads.has(cell));

export const cellsTaken = (lots: readonly Lot[]): ReadonlySet<number> => new Set(lots.flatMap(cellsOf));

export const isFree = (
  terrain: Terrain,
  roads: ReadonlySet<number>,
  taken: ReadonlySet<number>,
  { x, z }: Pick<LotSite, 'x' | 'z'>,
): boolean =>
  [0, 1].every((dx) => [0, 1].every((dz) => groundAt(terrain, x + dx, z + dz) === 'land')) &&
  cellsOf({ x, z }).every((cell) => !roads.has(cell) && !taken.has(cell));

/** A lot at this corner, turned to face the best road beside it. */
export const faceRoad = (roads: ReadonlySet<number>, x: number, z: number): LotSite | undefined => {
  const touching = (facing: Facing) => frontage({ x, z, facing }).filter((cell) => roads.has(cell)).length;
  const best = FACINGS.reduce((a, b) => (touching(b) > touching(a) ? b : a));
  return touching(best) > 0 ? { x, z, facing: best } : undefined;
};

export interface Area {
  readonly x0: number;
  readonly z0: number;
  readonly x1: number;
  readonly z1: number;
}

export const areaBetween = (a: { x: number; z: number }, b: { x: number; z: number }): Area => ({
  x0: Math.max(0, Math.min(a.x, b.x)),
  z0: Math.max(0, Math.min(a.z, b.z)),
  x1: Math.min(GRID - 1, Math.max(a.x, b.x)),
  z1: Math.min(GRID - 1, Math.max(a.z, b.z)),
});

export const cellsIn = ({ x0, z0, x1, z1 }: Area): readonly number[] =>
  Array.from({ length: Math.max(0, z1 - z0 + 1) }, (_, j) =>
    Array.from({ length: Math.max(0, x1 - x0 + 1) }, (_, i) => cellIndex(x0 + i, z0 + j)),
  ).flat();

/** Fills an area with as many roadside lots as fit. Lots squarely on a road are placed first. */
export const sitesIn = (
  terrain: Terrain,
  roads: ReadonlySet<number>,
  lots: readonly Lot[],
  area: Area,
): readonly LotSite[] => {
  const spots = cellsIn({ ...area, x1: area.x1 - 1, z1: area.z1 - 1 })
    .map((cell) => faceRoad(roads, cell % GRID, Math.floor(cell / GRID)))
    .filter((site) => site !== undefined);
  const square = (site: LotSite) => frontage(site).every((cell) => roads.has(cell));
  const taken = new Set(cellsTaken(lots));
  return [...spots.filter(square), ...spots.filter((site) => !square(site))].filter((site) => {
    if (!isFree(terrain, roads, taken, site)) return false;
    for (const cell of cellsOf(site)) taken.add(cell);
    return true;
  });
};

/** A diagonal road between two points, with a straight stretch at the end if they do not line up. */
export const diagonalPath = (
  from: { x: number; z: number },
  to: { x: number; z: number },
): { readonly cells: readonly number[]; readonly diagonals: readonly number[] } => {
  const [wide, deep] = [to.x - from.x, to.z - from.z];
  const slant = Math.min(Math.abs(wide), Math.abs(deep));
  const toward = (gap: number, i: number) => Math.sign(gap) * Math.min(i, Math.abs(gap));
  const cells = Array.from({ length: Math.max(Math.abs(wide), Math.abs(deep)) + 1 }, (_, i) =>
    cellIndex(from.x + toward(wide, i), from.z + toward(deep, i)),
  );
  const diagonals = cells
    .slice(1, slant + 1)
    .map((cell, i) => diagonalBetween(cells[i] as number, cell))
    .filter((one) => one !== undefined);
  return { cells, diagonals };
};

/** A road between two points with at most one corner, along the longer side first. */
export const roadPath = (from: { x: number; z: number }, to: { x: number; z: number }): readonly number[] => {
  const line = (a: number, b: number) =>
    Array.from({ length: Math.abs(b - a) + 1 }, (_, i) => a + Math.sign(b - a) * i);
  const wide = Math.abs(to.x - from.x) >= Math.abs(to.z - from.z);
  const cells = wide
    ? [
        ...line(from.x, to.x).map((x) => cellIndex(x, from.z)),
        ...line(from.z, to.z).map((z) => cellIndex(to.x, z)),
      ]
    : [
        ...line(from.z, to.z).map((z) => cellIndex(from.x, z)),
        ...line(from.x, to.x).map((x) => cellIndex(x, to.z)),
      ];
  return [...new Set(cells)];
};
