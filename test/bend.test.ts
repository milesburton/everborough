import { describe, expect, it } from 'vitest';
import { GRID } from '../src/config.ts';
import { TEST_SEED } from '../src/sim/landscape.ts';
import { layoutOf } from '../src/sim/streetplan.ts';
import { createBend } from '../src/view/bend.ts';

const seeds = Array.from({ length: 60 }, (_, i) => 1_000_000 + i * 137_911);
const curved = seeds.filter((seed) => layoutOf(seed) !== 'grid');
const line = (from: number, to: number, step: number) =>
  Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => from + i * step);
/** How a place's surroundings are stretched and turned. */
const around = (seed: number, x: number, z: number) => {
  const { to } = createBend(seed);
  const [at, east, south] = [to(x, z), to(x + 0.01, z), to(x, z + 0.01)];
  const [a, b] = [(east[0] - at[0]) * 100, (south[0] - at[0]) * 100];
  const [c, d] = [(east[1] - at[1]) * 100, (south[1] - at[1]) * 100];
  return { area: a * d - b * c, turn: Math.atan2(c, a), east: Math.hypot(a, c), south: Math.hypot(b, d) };
};

describe('curved streets', () => {
  it('leaves the first maps, the test map and planned grids straight', () => {
    for (const seed of [TEST_SEED, 7, 2027, ...seeds.filter((one) => layoutOf(one) === 'grid')])
      expect(createBend(seed).isStraight).toBe(true);
    expect(curved.length).toBeGreaterThan(30);
  });

  it('finds the tile under the mouse again, right across the map', () => {
    for (const seed of curved) {
      const { to, from } = createBend(seed);
      for (const x of line(-5, GRID + 5, 13))
        for (const z of line(-5, GRID + 5, 13)) {
          const [backX, backZ] = from(...to(x, z));
          expect(Math.hypot(backX - x, backZ - z)).toBeLessThan(0.001);
        }
    }
  });

  it('never folds the land over, out to the far hills', () => {
    for (const seed of curved)
      for (const x of line(-70, 190, 10))
        for (const z of line(-70, 190, 10)) expect(around(seed, x, z).area).toBeGreaterThan(0.1);
  });

  it('turns streets well away from the square, without squashing buildings', () => {
    for (const seed of curved) {
      const places = line(20, 100, 8).flatMap((x) => line(20, 100, 8).map((z) => around(seed, x, z)));
      const turns = places.map(({ turn }) => turn);
      expect(Math.max(...turns) - Math.min(...turns)).toBeGreaterThan(0.4);
      for (const { east, south } of places) {
        expect(Math.min(east, south)).toBeGreaterThan(0.45);
        expect(Math.max(east, south)).toBeLessThan(1.7);
      }
    }
  });

  it('keeps the town centre where it was', () => {
    for (const seed of curved) {
      const [x, z] = createBend(seed).to(GRID / 2, GRID / 2);
      expect(Math.hypot(x - GRID / 2, z - GRID / 2)).toBeLessThan(1e-9);
    }
  });
});
