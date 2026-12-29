import type { CityState } from './types.ts';

export const serialise = (state: CityState): string => JSON.stringify(state);

/** Reads a save. Anything unreadable or from another version is ignored. */
export const deserialise = (text: string | null): CityState | undefined => {
  if (!text) return undefined;
  try {
    const data = JSON.parse(text) as Partial<CityState> | null;
    const valid =
      data?.version === 1 &&
      typeof data.seed === 'number' &&
      typeof data.day === 'number' &&
      Array.isArray(data.lots) &&
      Array.isArray(data.roads) &&
      Array.isArray(data.news) &&
      data.weather !== undefined &&
      data.demand !== undefined;
    return valid ? (data as CityState) : undefined;
  } catch {
    return undefined;
  }
};
