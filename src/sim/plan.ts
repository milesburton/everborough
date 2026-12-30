import { GRID } from '../config.ts';
import { isVaried } from './landscape.ts';
import { hash, pick } from './random.ts';
import { variedPlan } from './streetplan.ts';
import { cellIndex, groundAt, type Terrain } from './terrain.ts';
import type { LotSite } from './types.ts';

/** A city block: the roads around it and the lots inside. */
export interface Block {
  readonly id: number;
  readonly x: number;
  readonly z: number;
  readonly width: number;
  readonly depth: number;
  readonly roads: readonly number[];
  /** Where an avenue cuts through. */
  readonly diagonals?: readonly number[];
  readonly sites: readonly LotSite[];
}

/** A river crossing, from a road on one bank to a road on the other. */
export interface Bridge {
  readonly id: number;
  readonly roads: readonly number[];
}

export interface Plan {
  readonly blocks: readonly Block[];
  readonly bridges: readonly Bridge[];
}

const range = (from: number, to: number): readonly number[] =>
  Array.from({ length: Math.max(0, to - from) }, (_, i) => from + i);

/** Road positions along one axis, spaced by the given gaps and centred on the town. */
const lines = (gap: (i: number) => number): readonly number[] => {
  const walk = (at: number, step: 1 | -1, i: number): readonly number[] =>
    at < 1 || at > GRID - 2 ? [] : [at, ...walk(at + step * gap(i), step, i + step)];
  const centre = GRID / 2;
  return [...walk(centre, 1, 0), ...walk(centre - gap(-1), -1, -2)].sort((a, b) => a - b);
};

const createBlock = (
  terrain: Terrain,
  id: number,
  [left, right]: readonly [number, number],
  [top, bottom]: readonly [number, number],
): Block | undefined => {
  const [x, z, width, depth] = [left + 1, top + 1, right - left - 1, bottom - top - 1];
  const ring = [
    ...range(left, right + 1).flatMap((cx) => [cellIndex(cx, top), cellIndex(cx, bottom)]),
    ...range(top + 1, bottom).flatMap((cz) => [cellIndex(left, cz), cellIndex(right, cz)]),
  ];
  if (!ring.every((cell) => terrain.cells[cell] === 'land')) return undefined;
  const isFree = (cx: number, cz: number) =>
    [0, 1].every((dx) => [0, 1].every((dz) => groundAt(terrain, cx + dx, cz + dz) === 'land'));
  const sites = range(0, Math.floor(width / 2)).flatMap((i): readonly LotSite[] => [
    { x: x + i * 2, z, facing: 'north' },
    { x: x + i * 2, z: z + depth - 2, facing: 'south' },
  ]);
  return { id, x, z, width, depth, roads: ring, sites: sites.filter((s) => isFree(s.x, s.z)) };
};

export const createPlan = (terrain: Terrain): Plan => {
  if (isVaried(terrain.seed)) return variedPlan(terrain);
  const { seed } = terrain;
  const xs = lines((i) => pick([5, 7, 7, 9], hash(seed, 101, i)));
  const zs = lines((i) => pick([5, 5, 5, 7], hash(seed, 102, i)));
  const pairs = (line: readonly number[]) =>
    line.slice(1).map((end, i): readonly [number, number] => [line[i] as number, end]);
  const blocks = pairs(xs)
    .flatMap((across, i) => pairs(zs).map((down, j) => createBlock(terrain, i * 100 + j, across, down)))
    .filter((block) => block !== undefined);

  const served = new Set(blocks.flatMap((block) => block.roads));
  const bridges = xs.flatMap((x, i): readonly Bridge[] => {
    const crossing = zs.findIndex(
      (z, j) =>
        served.has(cellIndex(x, z)) &&
        !served.has(cellIndex(x, z + 1)) &&
        zs.slice(j + 1).some((far) => served.has(cellIndex(x, far))),
    );
    if (crossing < 0 || i % 2 === 1) return [];
    const from = zs[crossing] as number;
    const to = zs.slice(crossing + 1).find((far) => served.has(cellIndex(x, far))) as number;
    const cells = range(from, to + 1).map((z) => cellIndex(x, z));
    return cells.some((cell) => terrain.cells[cell] === 'hill') ? [] : [{ id: i, roads: cells }];
  });
  return { blocks, bridges };
};
