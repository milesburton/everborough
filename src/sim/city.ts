import { applyCommand, withNews } from './commands.ts';
import { census, dailyBalance, demandFor } from './economy.ts';
import { growLot } from './growth.ts';
import { mayorCommands } from './mayor.ts';
import { createPlan, type Plan } from './plan.ts';
import { createTerrain, type Terrain } from './terrain.ts';
import type { CityState, Command, Lot } from './types.ts';
import { stepWeather } from './weather.ts';

/** Fixed facts about the map. They follow from the seed, so they are never saved. */
export interface World {
  readonly terrain: Terrain;
  readonly plan: Plan;
}

export const createWorld = (seed: number): World => {
  const terrain = createTerrain(seed);
  return { terrain, plan: createPlan(terrain) };
};

export const createCity = (seed: number): CityState => ({
  version: 1,
  seed,
  day: 60,
  funds: 6000,
  autoMayor: true,
  roads: [],
  lots: [],
  population: 0,
  jobs: { commercial: 0, industrial: 0 },
  demand: demandFor(0, { commercial: 0, industrial: 0 }),
  weather: { kind: 'clear', since: 0, until: 120, river: 0, snow: 0 },
  news: [],
});

const MILESTONES = [
  [100, 'a village'],
  [500, 'a small town'],
  [2000, 'a town'],
  [6000, 'a large town'],
  [15000, 'a city'],
  [40000, 'a major city'],
] as const;

const WEATHER_NEWS = {
  storm: 'Thunderstorms are moving in.',
  tornado: 'Tornado warning! Take shelter.',
  flood: 'The river is rising. Flood warning in force.',
  snow: 'Snow is falling across the borough.',
  fog: 'Thick fog has settled over the streets.',
} as const;

const headlines = (before: CityState, after: CityState): readonly string[] => {
  const wrecked = after.lots.filter((lot, i) => {
    const old: Lot | undefined = before.lots[i];
    return lot.status === 'ruined' && old?.status !== 'ruined';
  });
  const towers = after.lots.filter(
    (lot, i) => lot.level === 4 && lot.status === 'active' && before.lots[i]?.status === 'building',
  );
  const milestone = MILESTONES.find(([size]) => before.population < size && after.population >= size);
  const { kind } = after.weather;
  const changed = after.weather.since === after.day && kind in WEATHER_NEWS;
  return [
    ...(changed ? [WEATHER_NEWS[kind as keyof typeof WEATHER_NEWS]] : []),
    ...(wrecked.some((lot) => lot.cause === 'fire') ? ['Lightning has set a building on fire.'] : []),
    ...(wrecked.some((lot) => lot.cause === 'tornado') ? ['The tornado is tearing through buildings.'] : []),
    ...(wrecked.some((lot) => lot.cause === 'flood')
      ? ['Flood water has wrecked a riverside building.']
      : []),
    ...(towers.length > 0 ? ['A new tower has opened.'] : []),
    ...(milestone ? [`Population passes ${milestone[0].toLocaleString('en-GB')}: now ${milestone[1]}.`] : []),
  ];
};

/** Advances the city by one day. Pure: the same state and commands always give the same result. */
export const tick = (state: CityState, world: World, commands: readonly Command[] = []): CityState => {
  const today = { ...state, day: state.day + 1 };
  const planned = [...commands, ...mayorCommands(today, world.terrain, world.plan)].reduce(
    (city, command) => applyCommand(city, world.terrain, command),
    today,
  );
  const weathered = { ...planned, weather: stepWeather(planned) };
  const lots = weathered.lots.map((lot) => growLot(weathered, lot));
  const { population, jobs } = census(lots);
  const next: CityState = {
    ...weathered,
    lots,
    population,
    jobs,
    demand: demandFor(population, jobs),
    funds: weathered.funds + dailyBalance(population, jobs, weathered.roads.length),
  };
  return headlines(weathered, next).reduce(withNews, next);
};

export const advance = (state: CityState, world: World, days: number): CityState =>
  Array.from({ length: days }).reduce<CityState>((city) => tick(city, world), state);
