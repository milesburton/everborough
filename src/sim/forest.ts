import { GRID } from '../config.ts';
import { clamp, fractal, hash } from './random.ts';
import { heightAt, riverDistance } from './terrain.ts';

/** Woodland is simulated in patches of three by three tiles, reaching past the edge of the city grid. */
export const PATCH = 3;
export const MARGIN = 45;
export const PATCHES_ACROSS = (GRID + MARGIN * 2) / PATCH;
/** Days before burnt woodland can burn again, by when it has grown back. */
export const REGROWTH = 1080;

/** Whether a tree stands on a tile. The view plants them here, and the simulation burns them. */
export const hasTree = (seed: number, x: number, z: number): boolean =>
  hash(seed, x, z, 702) < (fractal(seed + 51, x / 11, z / 11) > 0.53 ? 0.55 : 0.025) &&
  riverDistance(seed, x, z) > 1.6 &&
  heightAt(seed, x + 0.5, z + 0.5) < 9;

const along = (value: number): number => clamp(Math.floor((value + MARGIN) / PATCH), 0, PATCHES_ACROSS - 1);
export const patchAt = (x: number, z: number): number => along(z) * PATCHES_ACROSS + along(x);
export const patchCentre = (patch: number) => ({
  x: ((patch % PATCHES_ACROSS) + 0.5) * PATCH - MARGIN,
  z: (Math.floor(patch / PATCHES_ACROSS) + 0.5) * PATCH - MARGIN,
});

/** The eight patches around one. */
export const neighbours = (patch: number): readonly number[] => {
  const [px, pz] = [patch % PATCHES_ACROSS, Math.floor(patch / PATCHES_ACROSS)];
  return [-1, 0, 1].flatMap((dz) =>
    [-1, 0, 1].flatMap((dx) => {
      const [x, z] = [px + dx, pz + dz];
      const outside = x < 0 || z < 0 || x >= PATCHES_ACROSS || z >= PATCHES_ACROSS;
      return outside || (dx === 0 && dz === 0) ? [] : [z * PATCHES_ACROSS + x];
    }),
  );
};

const countTrees = (seed: number, patch: number): number => {
  const { x, z } = patchCentre(patch);
  return [-1, 0, 1].flatMap((dz) =>
    [-1, 0, 1].filter((dx) => hasTree(seed, Math.floor(x) + dx, Math.floor(z) + dz)),
  ).length;
};

const surveys = new Map<number, readonly number[]>();
/** How wooded each patch is, from 0 to 1. Worked out once per map, as it follows from the seed. */
export const woodland = (seed: number): readonly number[] => {
  const known = surveys.get(seed);
  if (known) return known;
  const survey = Array.from({ length: PATCHES_ACROSS ** 2 }, (_, patch) =>
    Math.min(1, countTrees(seed, patch) / 5),
  );
  surveys.set(seed, survey);
  return survey;
};
