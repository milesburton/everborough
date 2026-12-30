import { DataTexture, NearestFilter, SRGBColorSpace } from 'three';
import { GRID } from '../config.ts';
import type { Lot } from '../sim/types.ts';
import type { Atmosphere } from './materials.ts';

/** One pixel for each tile. Every material reads it, so an overlay recolours the city without redrawing it. */
export const planMap = (): DataTexture => {
  const map = new DataTexture(new Uint8Array(GRID * GRID * 4), GRID, GRID);
  map.magFilter = NearestFilter;
  map.minFilter = NearestFilter;
  map.colorSpace = SRGBColorSpace;
  map.needsUpdate = true;
  return map;
};

/** Paints an overlay: a colour for each plot, or undefined for the usual view. */
export const createPlan = ({ uPlan, uPlanMap }: Pick<Atmosphere, 'uPlan' | 'uPlanMap'>) => {
  let wanted = 0;
  const paint = (lots: readonly Lot[], colours: readonly (number | undefined)[] | undefined): void => {
    wanted = colours ? 1 : 0;
    if (!colours) return;
    const data = uPlanMap.value.image.data as Uint8Array;
    data.fill(0);
    lots.forEach(({ x, z }, i) => {
      const colour = colours[i];
      if (colour === undefined) return;
      const pixel = [colour >> 16, (colour >> 8) & 255, colour & 255, 255];
      for (const cell of [z * GRID + x, z * GRID + x + 1, (z + 1) * GRID + x, (z + 1) * GRID + x + 1])
        data.set(pixel, cell * 4);
    });
    uPlanMap.value.needsUpdate = true;
  };
  const update = (dt: number, isCalm: boolean): void => {
    const step = isCalm ? 1 : dt * 5;
    uPlan.value += Math.max(-step, Math.min(step, wanted - uPlan.value));
  };
  return { paint, update, isOn: () => wanted === 1 };
};
