import { GRID } from '../config.ts';
import type { CityState } from './types.ts';

/**
 * Roads join along the sides of their tiles. A diagonal joins two tiles that only touch at a corner, and
 * has to be built on purpose. It is stored as one number: its upper tile times two, plus one if it runs
 * down to the left.
 */
export type Streets = Pick<CityState, 'roads' | 'diagonals'>;

const STEPS = [1, -1, GRID, -GRID] as const;
const isNear = (a: number, b: number): boolean => Math.abs((a % GRID) - (b % GRID)) <= 1;

export const diagonalBetween = (a: number, b: number): number | undefined => {
  const [top, low] = a < b ? [a, b] : [b, a];
  if (!isNear(top, low)) return undefined;
  if (low - top === GRID + 1) return top * 2;
  return low - top === GRID - 1 ? top * 2 + 1 : undefined;
};
export const endsOf = (diagonal: number): readonly [number, number] => {
  const top = Math.floor(diagonal / 2);
  return [top, top + GRID + (diagonal % 2 === 0 ? 1 : -1)];
};
/** The two tiles a diagonal squeezes between. */
export const besideDiagonal = (diagonal: number): readonly [number, number] => {
  const [top] = endsOf(diagonal);
  return [top + (diagonal % 2 === 0 ? 1 : -1), top + GRID];
};
/** The corner of the grid that a diagonal passes over. */
export const crossingPoint = (diagonal: number): { readonly x: number; readonly z: number } => {
  const [top] = endsOf(diagonal);
  return { x: (top % GRID) + (diagonal % 2 === 0 ? 1 : 0), z: Math.floor(top / GRID) + 1 };
};

/** Drops diagonals whose roads have gone. */
export const keptDiagonals = (
  diagonals: readonly number[] | undefined,
  gone: ReadonlySet<number>,
): readonly number[] | undefined =>
  diagonals?.some((one) => endsOf(one).some((cell) => gone.has(cell)))
    ? diagonals.filter((one) => !endsOf(one).some((cell) => gone.has(cell)))
    : diagonals;

const sideKey = (a: number, b: number): number => Math.min(a, b) * 2 + (Math.abs(a - b) === 1 ? 0 : 1);

export type Neighbours = (cell: number) => readonly number[];

const build = ({ roads, diagonals = [] }: Streets): Neighbours => {
  const built = new Set(roads);
  const straight = (cell: number) =>
    STEPS.map((step) => cell + step).filter((next) => built.has(next) && isNear(cell, next));
  const real = diagonals.filter((one) => endsOf(one).every((cell) => built.has(cell)));
  if (real.length === 0) return straight;
  const joined = new Map<number, readonly number[]>();
  const hidden = new Set<number>();
  /** Whether a street runs on past either of these tiles. */
  const runsOn = (a: number, b: number): boolean => built.has(b + (b - a)) || built.has(a - (b - a));
  for (const one of real) {
    const [a, b] = endsOf(one);
    joined.set(a, [...(joined.get(a) ?? []), b]);
    joined.set(b, [...(joined.get(b) ?? []), a]);
    // Where a diagonal meets a street it also brushes the next tile along. Only the street itself joins there.
    for (const corner of besideDiagonal(one)) {
      if (!built.has(corner) || runsOn(a, corner) === runsOn(b, corner)) continue;
      hidden.add(sideKey(corner, runsOn(a, corner) ? b : a));
    }
  }
  return (cell) => [
    ...straight(cell).filter((next) => !hidden.has(sideKey(cell, next))),
    ...(joined.get(cell) ?? []),
  ];
};

const known = new WeakMap<
  readonly number[],
  { readonly diagonals: Streets['diagonals']; readonly neighbours: Neighbours }
>();
/** Which road tiles each road tile leads to. Worked out once for each street plan. */
export const neighboursIn = (streets: Streets): Neighbours => {
  const found = known.get(streets.roads);
  if (found && found.diagonals === streets.diagonals) return found.neighbours;
  const work = build(streets);
  const worked = new Map<number, readonly number[]>();
  const neighbours = (cell: number): readonly number[] => {
    const before = worked.get(cell);
    if (before) return before;
    const next = work(cell);
    worked.set(cell, next);
    return next;
  };
  known.set(streets.roads, { diagonals: streets.diagonals, neighbours });
  return neighbours;
};
