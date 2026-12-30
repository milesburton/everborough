import { GRID } from '../config.ts';
import { frontage } from '../sim/lots.ts';
import { crossingPoint, neighboursIn, type Streets } from '../sim/network.ts';
import type { Facing, LotSite } from '../sim/types.ts';

/** How a lot's buildings stand: usually square to the road, but turned where a diagonal clips a corner. */
export interface Stance {
  readonly turn: number;
  readonly scale: number;
  readonly dx: number;
  readonly dz: number;
}

const TURNS: Readonly<Record<Facing, number>> = {
  south: 0,
  east: Math.PI / 2,
  north: Math.PI,
  west: -Math.PI / 2,
};
/** Small enough for a turned building to clear both the road and the next plot. */
const TURNED = 0.74;
const SQUEEZED = 0.8;
const SHIFT = 0.15;

let clipped: ReadonlySet<number> = new Set();
let square: ReadonlySet<number> = new Set();
const pointKey = (x: number, z: number): number => z * (GRID + 1) + x;

/** Notes where the diagonals run. The page shows one city, so this is kept once for the whole view. */
export const layOut = (streets: Streets): void => {
  const diagonals = streets.diagonals ?? [];
  clipped = new Set(
    diagonals.map((one) => {
      const { x, z } = crossingPoint(one);
      return pointKey(x, z);
    }),
  );
  if (diagonals.length === 0) return;
  const neighbours = neighboursIn(streets);
  const isStraight = (cell: number): boolean => {
    const next = neighbours(cell).map((other) => Math.abs(other - cell));
    return next.includes(1) || next.includes(GRID);
  };
  square = new Set(streets.roads.filter(isStraight));
};

const CORNERS = [
  [-1, -1],
  [1, -1],
  [-1, 1],
  [1, 1],
] as const;

export const stanceOf = (lot: LotSite): Stance => {
  const turn = TURNS[lot.facing];
  const cut =
    clipped.size === 0
      ? []
      : CORNERS.filter(([dx, dz]) => clipped.has(pointKey(lot.x + 1 + dx, lot.z + 1 + dz)));
  const [first] = cut;
  if (!first) return { turn, scale: 1, dx: 0, dz: 0 };
  const faces = frontage(lot).every((cell) => square.has(cell));
  if (cut.length === 1 && faces)
    return { turn, scale: SQUEEZED, dx: -first[0] * SHIFT, dz: -first[1] * SHIFT };
  const isSlanted =
    cut.length === 1 || (cut.length === 2 && cut[1]?.[0] === -first[0] && cut[1][1] === -first[1]);
  return isSlanted
    ? { turn: Math.atan2(first[0], first[1]), scale: TURNED, dx: 0, dz: 0 }
    : { turn, scale: 0.68, dx: 0, dz: 0 };
};

/** Turns a position on a lot, where +z faces the road, into a position on the map. */
export const onLot = (lot: LotSite, x: number, z: number): { readonly x: number; readonly z: number } => {
  const { turn, scale, dx, dz } = stanceOf(lot);
  const [cos, sin] = [Math.cos(turn) * scale, Math.sin(turn) * scale];
  return { x: lot.x + 1 + dx + x * cos + z * sin, z: lot.z + 1 + dz - x * sin + z * cos };
};
