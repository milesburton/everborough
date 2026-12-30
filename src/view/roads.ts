import { GRID } from '../config.ts';
import type { Neighbours } from '../sim/network.ts';
import type { ModelId } from './assets.ts';

/** Road openings as bits: east, north, west, south. Turning a tile a quarter moves each bit up one. */
export const EAST = 1;
export const NORTH = 2;
export const WEST = 4;
export const SOUTH = 8;

/** Diagonal openings, in the same turning order. */
const [NORTH_EAST, NORTH_WEST, SOUTH_WEST, SOUTH_EAST] = [16, 32, 64, 128] as const;
export const DIAGONAL_WAYS = NORTH_EAST | NORTH_WEST | SOUTH_WEST | SOUTH_EAST;
export const ALL_WAYS = 255;

/** Every way out of a tile, as a bit, a step across the grid and a turn that faces that way. */
export const WAYS = (
  [
    [EAST, 1, 0],
    [NORTH, 0, -1],
    [WEST, -1, 0],
    [SOUTH, 0, 1],
    [NORTH_EAST, 1, -1],
    [NORTH_WEST, -1, -1],
    [SOUTH_WEST, -1, 1],
    [SOUTH_EAST, 1, 1],
  ] as const
).map(([bit, x, z]) => ({ bit, step: [x, z] as const, cells: z * GRID + x }));

export interface RoadTile {
  readonly model: ModelId;
  readonly quarterTurns: number;
}

const TILES: readonly (readonly [ModelId, number])[] = [
  ['roads/road-crossroad-path', EAST | NORTH | WEST | SOUTH],
  ['roads/road-intersection-path', EAST | WEST | SOUTH],
  ['roads/road-straight', EAST | WEST],
  ['roads/road-bend-sidewalk', WEST | SOUTH],
  ['roads/road-end-round', EAST],
];

export const turnBits = (bits: number, turns: number): number =>
  (((bits & 15) << turns) | ((bits & 15) >> (4 - turns))) & 15;

const turnAll = (bits: number, turns: number): number =>
  turnBits(bits, turns) | (turnBits(bits >> 4, turns) << 4);

/** The lowest number for a tile's shape, and the quarter turns that lead back from it. */
export const canonical = (bits: number): { readonly bits: number; readonly quarterTurns: number } =>
  [0, 1, 2, 3]
    .map((back) => ({ bits: turnAll(bits, back), quarterTurns: (4 - back) % 4 }))
    .reduce((a, b) => (b.bits < a.bits ? b : a));

export const openings = (neighbours: Neighbours, cell: number): number =>
  neighbours(cell).reduce(
    (bits, next) => bits | (WAYS.find(({ cells }) => cells === next - cell)?.bit ?? 0),
    0,
  );

/** The tile and rotation whose openings match the neighbouring roads. */
export const tileFor = (bits: number): RoadTile => {
  if (bits & DIAGONAL_WAYS) {
    const found = canonical(bits);
    return { model: `roads/slant-${found.bits}`, quarterTurns: found.quarterTurns };
  }
  const match = TILES.flatMap(([model, open]) =>
    [0, 1, 2, 3].map((quarterTurns) => ({ model, quarterTurns, open: turnBits(open, quarterTurns) })),
  ).find((tile) => tile.open === bits);
  return match ?? { model: 'roads/road-straight', quarterTurns: 0 };
};
