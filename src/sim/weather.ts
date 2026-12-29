import { DAYS_PER_MONTH, GRID } from '../config.ts';
import { clamp, hash } from './random.ts';
import { riverDistance } from './terrain.ts';
import type { Cause, CityState, Funnel, Lot, Weather, WeatherKind } from './types.ts';

export const monthOf = (day: number): number => Math.floor(day / DAYS_PER_MONTH) % 12;

export const WEATHER_NAMES: Readonly<Record<WeatherKind, string>> = {
  clear: 'Clear',
  cloudy: 'Cloudy',
  fog: 'Fog',
  rain: 'Rain',
  storm: 'Thunderstorm',
  snow: 'Snow',
  tornado: 'Tornado',
  flood: 'Flood',
};

const isWinter = (month: number): boolean => month === 11 || month <= 1;
const isSummer = (month: number): boolean => month >= 5 && month <= 7;

/** How likely each kind of weather is in a given month. */
export const weatherOdds = (month: number): Readonly<Record<WeatherKind, number>> => ({
  clear: isWinter(month) ? 26 : 44,
  cloudy: 24,
  fog: month >= 9 || month <= 1 ? 9 : 3,
  rain: isWinter(month) ? 14 : 18,
  storm: isSummer(month) ? 10 : 4,
  snow: isWinter(month) ? 22 : 0,
  tornado: isSummer(month) ? 2 : 0.5,
  flood: month >= 1 && month <= 4 ? 2.5 : 0.8,
});

const choose = (month: number, roll: number): WeatherKind => {
  const odds = Object.entries(weatherOdds(month)) as readonly (readonly [WeatherKind, number])[];
  const sum = odds.reduce((total, [, weight]) => total + weight, 0);
  const pickAt = (i: number, left: number): WeatherKind => {
    const [kind, weight] = odds[i] as readonly [WeatherKind, number];
    return left < weight || i === odds.length - 1 ? kind : pickAt(i + 1, left - weight);
  };
  return pickAt(0, roll * sum);
};

const newFunnel = (seed: number, day: number): Funnel => {
  const angle = hash(seed, day, 301) * Math.PI * 2;
  const centre = GRID / 2;
  const aim = (hash(seed, day, 302) - 0.5) * 0.5;
  return {
    x: centre - Math.cos(angle) * 34,
    z: centre - Math.sin(angle) * 34,
    heading: angle + aim,
  };
};

export const beginWeather = (
  { seed, day, weather }: Pick<CityState, 'seed' | 'day' | 'weather'>,
  kind: WeatherKind,
): Weather => ({
  kind,
  since: day,
  until: day + (kind === 'tornado' ? 75 : 40 + Math.floor(hash(seed, day, 303) * 60)),
  river: weather.river,
  snow: weather.snow,
  ...(kind === 'tornado' ? { funnel: newFunnel(seed, day) } : {}),
});

const moveFunnel = (seed: number, day: number, { x, z, heading }: Funnel): Funnel => {
  const next = heading + (hash(seed, day, 304) - 0.5) * 0.5;
  return { x: x + Math.cos(next) * 0.95, z: z + Math.sin(next) * 0.95, heading: next };
};

export const stepWeather = (state: CityState): Weather => {
  const { seed, day, weather } = state;
  const current =
    day >= weather.until ? beginWeather(state, choose(monthOf(day), hash(seed, day, 305))) : weather;
  const standing = state.lots.filter(
    (lot) => lot.status === 'active' && lot.zone !== 'park' && lot.zone !== 'service',
  );
  const strikes = current.kind === 'storm' && standing.length > 0 && hash(seed, day, 306) < 0.07;
  const { strike: _, funnel, ...rest } = current;
  return {
    ...rest,
    river: clamp(current.river + (current.kind === 'flood' ? 0.05 : -0.03), 0, 1),
    snow: clamp(
      current.snow + (current.kind === 'snow' ? 0.03 : isWinter(monthOf(day)) ? -0.004 : -0.03),
      0,
      1,
    ),
    ...(funnel ? { funnel: moveFunnel(seed, day, funnel) } : {}),
    ...(strikes ? { strike: (standing[Math.floor(hash(seed, day, 307) * standing.length)] as Lot).id } : {}),
  };
};

/** Why a lot is wrecked today, if it is. */
export const damageTo = (state: CityState, lot: Lot): Cause | undefined => {
  if (lot.zone === 'park' || lot.status === 'empty' || lot.status === 'ruined') return undefined;
  const { seed, day, weather } = state;
  if (weather.strike === lot.id) return 'fire';
  const { funnel } = weather;
  if (
    funnel &&
    Math.hypot(lot.x + 1 - funnel.x, lot.z + 1 - funnel.z) < 1.9 &&
    hash(seed, day, lot.id, 308) < 0.55
  )
    return 'tornado';
  const floodReach = weather.river * 5 - 1;
  if (
    weather.river > 0.6 &&
    riverDistance(seed, lot.x + 1, lot.z + 1) < floodReach &&
    hash(seed, day, lot.id, 309) < 0.012
  )
    return 'flood';
  return undefined;
};
