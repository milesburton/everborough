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
  freeze: 'Deep freeze',
  heatwave: 'Heatwave',
  drought: 'Drought',
};

const EXTREMES: ReadonlySet<WeatherKind> = new Set(['freeze', 'heatwave', 'drought']);
export const isExtreme = (kind: WeatherKind): boolean => EXTREMES.has(kind);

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
  freeze: isWinter(month) ? 8 : 0,
  heatwave: isSummer(month) ? 9 : 0,
  drought: month >= 4 && month <= 7 ? 5 : 0,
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

const lengthOf = (kind: WeatherKind, roll: number): number =>
  kind === 'tornado'
    ? 75
    : kind === 'drought'
      ? 100 + Math.floor(roll * 80)
      : kind === 'freeze'
        ? 50 + Math.floor(roll * 40)
        : 40 + Math.floor(roll * 60);

type Climate = Pick<CityState, 'day' | 'weather'>;
/** Extremes set in over a couple of weeks, and ease before they end. */
const setIn = ({ day, weather }: Climate): number =>
  clamp((day - weather.since) / 12, 0, 1) * clamp((weather.until - day) / 8, 0, 1);
const biteOf = (climate: Climate, kind: WeatherKind): number =>
  climate.weather.kind === kind ? (climate.weather.force ?? 0) * setIn(climate) : 0;
/** How hard a deep freeze is biting, 0 to 1. */
export const coldness = (climate: Climate): number => biteOf(climate, 'freeze');
/** How hard a heatwave is biting, 0 to 1. */
export const heatOf = (climate: Climate): number => biteOf(climate, 'heatwave');
/** How low the river has fallen, 0 to 1. */
export const dryness = ({ weather }: Pick<CityState, 'weather'>): number => Math.max(0, -weather.river);

const FEELS: Readonly<Partial<Record<WeatherKind, number>>> = { clear: 2, snow: -4, rain: -2, storm: -1 };
/** Degrees Celsius: the season, the sky, and any extreme on top. */
export const temperatureAt = (climate: Climate): number => {
  const { day, weather } = climate;
  const usual = 10 - 8 * Math.cos(((day - 15) / 360) * Math.PI * 2) + (FEELS[weather.kind] ?? 0);
  const force = weather.force ?? 0;
  const target =
    weather.kind === 'freeze'
      ? -6 - 16 * force
      : weather.kind === 'heatwave'
        ? 29 + 11 * force
        : weather.kind === 'drought'
          ? Math.max(usual, 24)
          : usual;
  return Math.round(usual + (target - usual) * setIn(climate));
};

export const beginWeather = (
  { seed, day, weather }: Pick<CityState, 'seed' | 'day' | 'weather'>,
  kind: WeatherKind,
  /** The least severe an extreme may be. */
  least = 0.35,
): Weather => ({
  kind,
  since: day,
  until: day + lengthOf(kind, hash(seed, day, 303)),
  ...(isExtreme(kind) ? { force: least + (1 - least) * hash(seed, day, 310) } : {}),
  river: weather.river,
  snow: weather.snow,
  ...(kind === 'tornado' ? { funnel: newFunnel(seed, day) } : {}),
});

const moveFunnel = (seed: number, day: number, { x, z, heading }: Funnel): Funnel => {
  const next = heading + (hash(seed, day, 304) - 0.5) * 0.5;
  return { x: x + Math.cos(next) * 0.95, z: z + Math.sin(next) * 0.95, heading: next };
};

const riverToday = ({ kind, river, force = 0 }: Weather): number => {
  if (kind === 'flood') return Math.min(1, river + 0.05);
  if (kind === 'drought') return Math.max(-force, river - 0.015);
  return river > 0 ? Math.max(0, river - 0.03) : Math.min(0, river + 0.03);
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
    river: riverToday(current),
    snow: clamp(
      current.snow +
        (current.kind === 'snow'
          ? 0.03
          : current.kind === 'freeze'
            ? 0.015
            : isWinter(monthOf(day))
              ? -0.004
              : -0.03),
      0,
      1,
    ),
    ...(funnel ? { funnel: moveFunnel(seed, day, funnel) } : {}),
    ...(strikes ? { strike: (standing[Math.floor(hash(seed, day, 307) * standing.length)] as Lot).id } : {}),
  };
};

/** How far from the river flood water comes, in tiles. */
export const floodReach = (river: number): number => river * 5 - 1;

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
  if (
    weather.river > 0.6 &&
    riverDistance(seed, lot.x + 1, lot.z + 1) < floodReach(weather.river) &&
    hash(seed, day, lot.id, 309) < 0.012
  )
    return 'flood';
  return undefined;
};
