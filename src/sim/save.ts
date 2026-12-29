import type { CityState } from './types.ts';

export const serialise = (state: CityState): string => JSON.stringify(state);

/** Brings a save from an older version up to date. */
const upgrade = (data: Omit<CityState, 'version'> & { readonly version: number }): CityState => ({
  ...data,
  version: 2,
  disasters: data.disasters ?? true,
  units: data.units ?? [],
  tally: data.tally ?? { rescued: 0, saved: 0, lost: 0, rebuilt: 0 },
});

/** Reads a save. Anything unreadable or from an unknown version is ignored. */
export const deserialise = (text: string | null): CityState | undefined => {
  if (!text) return undefined;
  try {
    const data = JSON.parse(text) as Partial<Omit<CityState, 'version'>> & { version?: number };
    const valid =
      (data?.version === 1 || data?.version === 2) &&
      typeof data.seed === 'number' &&
      typeof data.day === 'number' &&
      Array.isArray(data.lots) &&
      Array.isArray(data.roads) &&
      Array.isArray(data.news) &&
      data.weather !== undefined &&
      data.demand !== undefined;
    return valid ? upgrade(data as CityState) : undefined;
  } catch {
    return undefined;
  }
};
