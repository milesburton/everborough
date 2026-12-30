import { isEnding } from './eras.ts';
import { TAX } from './finance.ts';
import { GOALS, isMet } from './goals.ts';
import { CARE } from './streets.ts';
import type { CityState } from './types.ts';
import { GRACE_DAYS } from './utilities.ts';

const GRACE_NEWS =
  'Cities now need power, water and refuse plants. The region will cover you for two years while you build them.';

export const serialise = (state: CityState): string => JSON.stringify(state);

/** Brings a save from an older version up to date. */
const upgrade = (data: Omit<CityState, 'version'> & { readonly version: number }): CityState => {
  const city: CityState = {
    ...data,
    version: 2,
    disasters: data.disasters ?? true,
    units: data.units ?? [],
    // Older cities join the story where their size puts them.
    era: data.era ?? (data.population >= 8000 ? 'city' : data.population >= 1000 ? 'town' : 'village'),
    eraSince: data.eraSince ?? data.day,
    generation: data.generation ?? 1,
    reclaimed: data.reclaimed ?? [],
    broken: data.broken ?? [],
    taxRate: data.taxRate ?? TAX.usual,
    loans: data.loans ?? [],
    care: data.care ?? CARE.usual,
    neglect: data.neglect ?? 0,
    // A city built before utilities gets time to catch up.
    grace: data.grace ?? data.day + GRACE_DAYS,
    strain: data.strain ?? 0,
    rationing: data.rationing ?? 0,
    blazes: data.blazes ?? [],
    scorched: data.scorched ?? [],
    peak: data.peak ?? data.population,
    goals: data.goals ?? [],
    tally: data.tally ?? { rescued: 0, saved: 0, lost: 0, rebuilt: 0 },
  };
  // A city from before goals existed has already done these, so they are not paid for again.
  const kept = data.goals
    ? city
    : { ...city, goals: GOALS.filter((goal) => isMet(goal, city)).map(({ id }) => id) };
  return data.grace === undefined && city.population > 1000 && !isEnding(city)
    ? { ...kept, news: [{ day: city.day, text: GRACE_NEWS }, ...city.news].slice(0, 40) }
    : kept;
};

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
