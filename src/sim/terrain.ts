import { GRID } from '../config.ts';
import { isVaried, landHeight, landscapeOf, type Spot, varied, waterDistance } from './landscape.ts';
import { fractal, noise, smoothstep } from './random.ts';

export type Ground = 'land' | 'water' | 'hill';

export interface Terrain {
  readonly seed: number;
  readonly cells: readonly Ground[];
}

export const cellIndex = (x: number, z: number): number => z * GRID + x;
export const cellX = (index: number): number => index % GRID;
export const cellZ = (index: number): number => Math.floor(index / GRID);
export const inGrid = (x: number, z: number): boolean => x >= 0 && z >= 0 && x < GRID && z < GRID;

/** On the first maps the river runs west to east, meandering south of the town centre. */
const riverCentre = (seed: number, x: number): number =>
  GRID * 0.63 + (noise(seed + 11, x / 34, 0) - 0.5) * 26 + (noise(seed + 12, x / 13, 0) - 0.5) * 7;

const riverHalfWidth = (seed: number, x: number): number => 3 + noise(seed + 13, x / 22, 0) * 2.4;

/** Distance to the nearest water in tiles. Negative on the water. */
export const riverDistance = (seed: number, x: number, z: number): number =>
  isVaried(seed)
    ? waterDistance(seed, landscapeOf(seed), x, z)
    : Math.abs(z - riverCentre(seed, x)) - riverHalfWidth(seed, x);

/** The line that planes follow to fill up, counted in tiles from one side of the map to the other. */
export const fairway = (seed: number, along: number): Spot =>
  isVaried(seed) ? varied.spot(seed, along) : { x: along, z: riverCentre(seed, along) };
export const alongFairway = (seed: number, spot: Spot): number =>
  isVaried(seed) ? varied.along(seed, spot) : spot.x;
/** How far to the side the line has wandered. */
export const fairwayBend = (seed: number, along: number): number =>
  isVaried(seed) ? varied.sideways(seed, along) : riverCentre(seed, along);
export const fairwayHeading = (seed: number): number => (isVaried(seed) ? varied.heading(seed) : 0);

/** Ground height. The buildable plain is exactly 0, water is below it and hills ring the map. */
export const heightAt = (seed: number, x: number, z: number): number => {
  if (isVaried(seed)) return landHeight(seed, landscapeOf(seed), x, z);
  const centre = GRID / 2;
  const radius = Math.hypot(x - centre, z - centre) / centre;
  const edge = 0.8 + (noise(seed + 21, x / 20, z / 20) - 0.5) * 0.36;
  const river = riverDistance(seed, x, z);
  const valley = smoothstep(1, 16, river);
  const hills =
    smoothstep(edge, edge + 0.75, radius) * (3 + 15 * fractal(seed + 31, x / 26, z / 26)) * valley;
  return hills - 0.9 * smoothstep(0.6, -1.6, river);
};

const classify = (seed: number, x: number, z: number): Ground => {
  const corners = [
    [x, z],
    [x + 1, z],
    [x, z + 1],
    [x + 1, z + 1],
  ].map(([cx, cz]) => heightAt(seed, cx as number, cz as number));
  if (corners.some((h) => h < -0.02)) return 'water';
  return corners.some((h) => h > 0.02) ? 'hill' : 'land';
};

export const createTerrain = (seed: number): Terrain => ({
  seed,
  cells: Array.from({ length: GRID * GRID }, (_, i) => classify(seed, cellX(i), cellZ(i))),
});

export const groundAt = (terrain: Terrain, x: number, z: number): Ground =>
  inGrid(x, z) ? (terrain.cells[cellIndex(x, z)] as Ground) : 'hill';
