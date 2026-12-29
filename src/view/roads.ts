import { GRID } from '../config.ts';
import type { ModelId } from './assets.ts';

/** Road openings as bits: east, north, west, south. Turning a tile a quarter moves each bit up one. */
export const EAST = 1;
export const NORTH = 2;
export const WEST = 4;
export const SOUTH = 8;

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
  ((bits << turns) | (bits >> (4 - turns))) & 15;

export const openings = (roads: ReadonlySet<number>, cell: number): number => {
  const x = cell % GRID;
  return (
    (x < GRID - 1 && roads.has(cell + 1) ? EAST : 0) |
    (roads.has(cell - GRID) ? NORTH : 0) |
    (x > 0 && roads.has(cell - 1) ? WEST : 0) |
    (roads.has(cell + GRID) ? SOUTH : 0)
  );
};

/** The tile and rotation whose openings match the neighbouring roads. */
export const tileFor = (bits: number): RoadTile => {
  const match = TILES.flatMap(([model, open]) =>
    [0, 1, 2, 3].map((quarterTurns) => ({ model, quarterTurns, open: turnBits(open, quarterTurns) })),
  ).find((tile) => tile.open === bits);
  return match ?? { model: 'roads/road-straight', quarterTurns: 0 };
};
