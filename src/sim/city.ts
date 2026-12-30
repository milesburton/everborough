import { GRID } from '../config.ts';
import { chatterToday } from './chatter.ts';
import { applyCommand, withItem, withNews } from './commands.ts';
import { shaking, stepDisaster } from './disasters.ts';
import { census, demandFor } from './economy.ts';
import { eraFor, isEnding, leavingToday, reclaim, shouldSettle } from './eras.ts';
import { cellsOpening, openRoads, stepRoads } from './fault.ts';
import { paidShare, RESCUE, settle, TAX, taxEffect } from './finance.ts';
import { goalsReached } from './goals.ts';
import { gridNews, stepGrid, stepPlants, switchPower } from './grid.ts';
import { growLot } from './growth.ts';
import { mayorCommands } from './mayor.ts';
import { districtAt, districtName, reasonText } from './needs.ts';
import { type Block, createPlan, type Plan } from './plan.ts';
import { SERVICE_NAMES, stepUnits } from './response.ts';
import { CARE, stepNeglect, streetNews } from './streets.ts';
import { createTerrain, type Terrain } from './terrain.ts';
import type { CityState, Command, Era, Lot, Tally } from './types.ts';
import { hardship, utilityNews } from './utilities.ts';
import { stepWeather } from './weather.ts';
import { regrow } from './wildfire.ts';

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
  version: 2,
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
  disasters: true,
  units: [],
  era: 'village',
  eraSince: 60,
  generation: 1,
  reclaimed: [],
  broken: [],
  taxRate: TAX.usual,
  loans: [],
  care: CARE.usual,
  neglect: 0,
  grace: 0,
  strain: 0,
  rationing: 0,
  blazes: [],
  scorched: [],
  goals: [],
  peak: 0,
  tally: { rescued: 0, saved: 0, lost: 0, rebuilt: 0 },
  news: [],
});

const TOWN_FUNDS = 12_000;

/** A small town centre and some money, with nobody in charge: the start of a city you build yourself. */
export const createTown = (seed: number, { terrain, plan }: World): CityState => {
  const empty: CityState = { ...createCity(seed), autoMayor: false, funds: 1_000_000 };
  const fromCentre = ({ x, z, width, depth }: Block) =>
    Math.hypot(x + width / 2 - GRID / 2, z + depth / 2 - GRID / 2);
  const [first, ...others] = plan.blocks
    .filter((block) => block.sites.length >= 4)
    .toSorted((a, b) => fromCentre(a) - fromCentre(b));
  const second = others.find((block) => block.roads.some((cell) => first?.roads.includes(cell)));
  const blocks = [first, second].filter((block) => block !== undefined);
  const commands = blocks.flatMap((block, b): readonly Command[] => [
    {
      type: 'buildRoad',
      cells: block.roads,
      ...(block.diagonals ? { diagonals: block.diagonals } : {}),
    },
    {
      type: 'zone',
      zone: b === 0 ? 'commercial' : 'residential',
      sites: block.sites.slice(0, b === 0 ? 3 : 8),
      why: { kind: 'founding' },
    },
    {
      type: 'zone',
      zone: b === 0 ? 'residential' : 'park',
      sites: block.sites.slice(b === 0 ? 3 : 8),
      why: { kind: 'founding' },
    },
  ]);
  const built = commands.reduce((city, command) => applyCommand(city, terrain, command), empty);
  const lots = built.lots.map((lot): Lot => ({ ...lot, status: 'active', level: 1, progress: 1 }));
  const { population, jobs } = census(lots);
  return withNews(
    {
      ...built,
      lots,
      population,
      jobs,
      peak: population,
      demand: demandFor(population, jobs),
      funds: TOWN_FUNDS,
    },
    'You are the new mayor. Draw a road, then zone land beside it.',
  );
};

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
  flood: 'The water is rising. Flood warning in force.',
  snow: 'Snow is falling across the borough.',
  fog: 'Thick fog has settled over the streets.',
  freeze: 'A deep freeze is on its way. Heating will need far more power than usual.',
  heatwave: 'A heatwave has begun. Every fan in the borough is on.',
  drought: 'There has been no rain for weeks, and the river is falling.',
} as const;

const CAUSE_NEWS = {
  tornado: 'The tornado is tearing through buildings.',
  flood: 'Flood water has wrecked a waterside building.',
  earthquake: 'Buildings are collapsing in the earthquake.',
  meteor: 'The meteor has landed. Emergency crews are on their way.',
  saucer: 'The saucer has destroyed a building.',
  fire: 'Fire has destroyed a building.',
  wildfire: 'The wildfire has destroyed a building.',
} as const;

const DISASTER_NEWS = {
  fire: 'A major fire has broken out.',
  wildfire: 'A wildfire is burning in the woods, and the wind is blowing it towards town.',
  earthquake: 'An earthquake is shaking the borough!',
  meteor: 'A meteor is heading for the borough!',
  saucer: 'An alien saucer has been sighted. The air force is on its way.',
} as const;

/** Lots whose status changed today, paired with how they were yesterday. */
const changes = (before: CityState, after: CityState): readonly (readonly [Lot, Lot])[] =>
  after.lots.flatMap((lot, i) => {
    const old = before.lots[i];
    return old && old.status !== lot.status ? [[old, lot] as const] : [];
  });

const headlines = (before: CityState, after: CityState): readonly string[] => {
  const changed = changes(before, after);
  const wrecked = changed.filter(([, lot]) => lot.status === 'ruined');
  const causes = [...new Set(wrecked.flatMap(([, lot]) => (lot.cause ? [lot.cause] : [])))];
  const alight = changed.filter(([, lot]) => lot.status === 'burning');
  const opened = changed.filter(([old, lot]) => old.status === 'building' && lot.status === 'active');
  const station = opened.find(([, lot]) => lot.service);
  const milestone = MILESTONES.find(([size]) => before.population < size && after.population >= size);
  const { kind } = after.weather;
  const newWeather = after.weather.since === after.day && kind in WEATHER_NEWS;
  const started = after.disaster?.since === after.day ? after.disaster.kind : undefined;
  const calm = !started && !after.disaster;
  return [
    ...(newWeather ? [WEATHER_NEWS[kind as keyof typeof WEATHER_NEWS]] : []),
    ...(newWeather && (after.weather.force ?? 0) > 0.85
      ? ['Forecasters say it may be the worst in living memory.']
      : []),
    ...(opened.some(([, lot]) => lot.level === 4) ? ['A new tower has opened.'] : []),
    ...(station?.[1].service ? [`${SERVICE_NAMES[station[1].service]} opened.`] : []),
    ...(milestone ? [`Population passes ${milestone[0].toLocaleString('en-GB')}: now ${milestone[1]}.`] : []),
    ...(changed.some(([old, lot]) => old.status === 'burning' && lot.status === 'active')
      ? ['Firefighters have saved a building.']
      : []),
    ...(calm && alight.length > 0
      ? [after.weather.strike ? 'Lightning has set a building on fire.' : 'A building is on fire.']
      : []),
    ...causes.map((cause) => CAUSE_NEWS[cause]),
    ...(started === 'earthquake'
      ? [`A magnitude ${after.disaster?.magnitude} earthquake is shaking the borough!`]
      : started
        ? [DISASTER_NEWS[started]]
        : []),
    ...(before.disaster?.kind === 'earthquake' &&
    shaking(after.day - before.disaster.since) > 0 &&
    shaking(after.day - before.disaster.since - 1) === 0 &&
    !started
      ? ['An aftershock is shaking the borough.']
      : []),
  ];
};

const count = (tally: Tally, before: CityState, after: CityState): Tally => {
  const changed = changes(before, after);
  const rescued = before.lots.reduce((sum, old, i) => {
    const lot = after.lots[i];
    return old.status === 'ruined' ? sum + Math.max(0, (old.trapped ?? 0) - (lot?.trapped ?? 0)) : sum;
  }, 0);
  const total = (test: (old: Lot, lot: Lot) => boolean) =>
    changed.filter(([old, lot]) => test(old, lot)).length;
  return {
    rescued: tally.rescued + rescued,
    saved: tally.saved + total((old, lot) => old.status === 'burning' && lot.status === 'active'),
    lost: tally.lost + total((_, lot) => lot.status === 'ruined'),
    rebuilt: tally.rebuilt + total((old, lot) => old.status === 'ruined' && lot.status === 'building'),
  };
};

const PROJECTS = {
  residential: 'New homes',
  commercial: 'New shops',
  industrial: 'New industry',
  park: 'A new park',
};

/** Reports what the mayor just did, where, and why. */
const announce = (start: CityState, end: CityState, orders: readonly Command[]): CityState => {
  const before = start;
  const borrowed =
    end.loans.length > start.loans.length
      ? withNews(end, 'The mayor has taken a small loan to pay for essential services.')
      : end;
  const cared =
    end.care === start.care
      ? borrowed
      : withNews(
          borrowed,
          end.care > start.care
            ? `The mayor is spending more on street services: now ${end.care}% of the usual.`
            : `The mayor has cut street services to ${end.care}% of the usual to save money.`,
        );
  const after =
    end.taxRate === start.taxRate
      ? cared
      : withNews(
          cared,
          end.taxRate > start.taxRate
            ? `Money is tight, so the mayor has raised taxes to ${end.taxRate}%.`
            : `The borough is doing well, so the mayor has cut taxes to ${end.taxRate}%.`,
        );
  const order = orders.find(
    (command) =>
      'why' in command && command.why !== undefined && command.why.kind !== 'park' && !isCornerShop(command),
  );
  if (!order || !('why' in order) || !order.why || end === start) return after;
  const why = reasonText(after.seed, order.why);
  const report = (what: string, x: number, z: number): CityState =>
    withItem(after, {
      text: `${what} in ${districtName(after.seed, districtAt(x, z))}. ${why}.`,
      x,
      z,
      plan: true,
    });
  switch (order.type) {
    case 'buildRoad': {
      const cell = order.cells[Math.floor(order.cells.length / 2)] ?? 0;
      return after.roads === before.roads
        ? after
        : report('A new bridge', cell % GRID, Math.floor(cell / GRID));
    }
    case 'zone': {
      const [site] = order.sites;
      const zone = order.zone === 'service' ? 'park' : order.zone;
      return site && after.lots !== before.lots ? report(PROJECTS[zone], site.x + 1, site.z + 1) : after;
    }
    case 'rezone': {
      const lot = after.lots.find((candidate) => candidate.id === order.lots[0]);
      return lot && after.lots !== before.lots
        ? report('Shops and offices are replacing small homes', lot.x + 1, lot.z + 1)
        : after;
    }
    case 'buildService': {
      const lot = after.lots.find((candidate) => candidate.id === order.lot);
      return lot?.service ? report(SERVICE_NAMES[order.service], lot.x + 1, lot.z + 1) : after;
    }
    default:
      return after;
  }
};

/** Shops mixed into a new street of homes are not news in themselves. */
const isCornerShop = (command: Command): boolean =>
  command.type === 'zone' &&
  command.why?.kind === 'shops' &&
  command.why.people === undefined &&
  command.sites.length < 4;

/** Advances the city by one day. Pure: the same state and commands always give the same result. */
export const tick = (state: CityState, world: World, commands: readonly Command[] = []): CityState => {
  const today = { ...state, day: state.day + 1 };
  const orders = mayorCommands(today, world.terrain, world.plan);
  const asked = commands.reduce((city, command) => applyCommand(city, world.terrain, command), today);
  const planned = announce(
    asked,
    orders.reduce((city, command) => applyCommand(city, world.terrain, command), asked),
    orders,
  );
  const troubled = stepDisaster({ ...planned, scorched: regrow(planned), weather: stepWeather(planned) });
  const opening = cellsOpening(troubled);
  const torn = { ...troubled, broken: stepRoads(troubled, opening) };
  const ready = { ...torn, units: stepUnits(torn) };
  const leaving = leavingToday(ready);
  const burning = ready.lots.filter((lot) => lot.status === 'burning');
  const roads = openRoads(ready);
  const grown = ready.lots.map((lot) => growLot(ready, lot, burning, roads, opening, leaving));
  const { blackout: _, ...rest } = ready;
  const supplied = { ...rest, lots: stepPlants({ ...ready, lots: grown }) };
  const grid = stepGrid(ready.blackout === undefined ? supplied : { ...supplied, blackout: ready.blackout });
  const lots = switchPower({ ...supplied, ...grid });
  const { population, jobs } = census(lots);
  const next: CityState = {
    ...rest,
    ...grid,
    ...(ready.weather.kind === 'freeze' ? { froze: true } : {}),
    ...reclaim({ ...ready, lots }),
    ...(leaving.size > 0 ? { launched: ready.day } : {}),
    population,
    jobs,
    peak: Math.max(ready.peak, population),
    demand: isEnding(ready)
      ? { residential: 0, commercial: 0, industrial: 0 }
      : demandFor(population, jobs, taxEffect(ready.taxRate) - ready.neglect * 0.3 - hardship(ready) * 0.4),
    neglect: stepNeglect(ready, paidShare(ready)),
    ...settle({ ...ready, lots, population, jobs }),
  };
  const gone = state.disaster?.kind === 'saucer' && !next.disaster;
  const news = [
    ...headlines(ready, next),
    ...streetNews(state, next),
    ...utilityNews(state, next),
    ...gridNews(state, next),
    ...(gone
      ? [
          state.day < (state.disaster?.until ?? 0) - 1
            ? 'The air force has driven off the saucer!'
            : 'The saucer has left.',
        ]
      : []),
  ];
  const helped =
    next.rescued === next.day
      ? [`The government has sent £${RESCUE.amount.toLocaleString('en-GB')} to help the town.`]
      : [];
  const cutOff =
    ready.broken.length > state.broken.length && state.broken.length === 0
      ? ['The ground has opened and roads are cut. Crews are looking for another way round.']
      : [];
  const reopened = state.broken.length > 0 && next.broken.length === 0 ? ['Every road has reopened.'] : [];
  const extinguished = state.disaster?.kind === 'wildfire' && !next.disaster ? ['The wildfire is out.'] : [];
  const reported = [...news, ...extinguished, ...helped, ...cutOff, ...reopened].reduce(withNews, {
    ...next,
    tally: count(next.tally, ready, next),
  });
  const rewarded = goalsReached(reported).reduce(
    (city, goal) =>
      withNews(
        { ...city, goals: [...city.goals, goal.id], funds: city.funds + goal.reward },
        `Goal reached. ${goal.title}. Reward: £${goal.reward.toLocaleString('en-GB')}.`,
      ),
    reported,
  );
  return shouldSettle(rewarded) ? resettle(rewarded, world) : turnPage(rewarded);
};

const ERA_NEWS: Readonly<Record<Era, string>> = {
  village: 'A village is founded.',
  town: 'The village has become a town. There is talk of a second roundabout.',
  city: 'The town has become a city, and has started calling itself one.',
  clean: 'People want cleaner air. Old industry will make way for solar panels and wind turbines.',
  launch: 'With nothing left to build, people have started to look up.',
  departure: 'The launch site is open. The first families have packed.',
  wild: 'The last rocket has gone. Somebody left the kettle on.',
};

/** Moves on to the next era when the city is ready, and passes on the gossip. */
const turnPage = (state: CityState): CityState => {
  const era = eraFor(state);
  const gossip = chatterToday(state);
  if (era === state.era) return gossip ? withNews(state, gossip) : state;
  const standing = (zones: readonly string[]) =>
    state.lots.filter((lot) => zones.includes(lot.zone) && lot.status === 'active').length;
  const exodus =
    era === 'departure'
      ? { exodus: { homes: standing(['residential']), work: standing(['commercial', 'industrial']) } }
      : {};
  const streets = era === 'wild' ? { streets: state.roads } : {};
  return withNews({ ...state, ...exodus, ...streets, era, eraSince: state.day }, ERA_NEWS[era]);
};

/** People come back to the same land, years later, and start again. */
const resettle = (state: CityState, world: World): CityState => {
  const { seed, day, weather, scorched, reclaimed, disasters, autoMayor, news, generation, tally } = state;
  const start = autoMayor ? createCity(seed) : createTown(seed, world);
  const settled: CityState = {
    ...start,
    lots: start.lots.map((lot) => ({ ...lot, since: day })),
    day,
    eraSince: day,
    weather,
    scorched,
    reclaimed,
    disasters,
    tally,
    generation: generation + 1,
    news,
  };
  return withNews(
    settled,
    'Some people have arrived. They say it is a nice spot, and wonder why nobody lives here.',
  );
};

export const advance = (state: CityState, world: World, days: number): CityState =>
  Array.from({ length: days }).reduce<CityState>((city) => tick(city, world), state);
