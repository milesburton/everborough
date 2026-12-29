import { beginDisaster } from './disasters.ts';
import { COST } from './economy.ts';
import { hash } from './random.ts';
import { groundAt, type Terrain } from './terrain.ts';
import type { CityState, Command, Lot, LotSite, NewsItem } from './types.ts';
import { beginWeather } from './weather.ts';

export const withNews = (state: CityState, text: string): CityState => ({
  ...state,
  news: [{ day: state.day, text } satisfies NewsItem, ...state.news].slice(0, 30),
});

const cellsOf = (site: LotSite) =>
  [0, 1].flatMap((dx) => [0, 1].map((dz) => ({ x: site.x + dx, z: site.z + dz })));

const buildRoad = (state: CityState, terrain: Terrain, cells: readonly number[]): CityState => {
  const built = new Set(state.roads);
  const taken = new Set(state.lots.flatMap(cellsOf).map(({ x, z }) => `${x},${z}`));
  const fresh = [...new Set(cells)].filter((cell) => !built.has(cell));
  const blocked = fresh.some((cell) => terrain.cells[cell] === undefined || terrain.cells[cell] === 'hill');
  const width = Math.sqrt(terrain.cells.length);
  const onLot = fresh.some((cell) => taken.has(`${cell % width},${Math.floor(cell / width)}`));
  const cost = fresh.reduce(
    (sum, cell) => sum + (terrain.cells[cell] === 'water' ? COST.bridgeCell : COST.roadCell),
    0,
  );
  if (fresh.length === 0 || blocked || onLot || cost > state.funds) return state;
  return { ...state, funds: state.funds - cost, roads: [...state.roads, ...fresh] };
};

const zoneLots = (
  state: CityState,
  terrain: Terrain,
  command: Extract<Command, { type: 'zone' }>,
): CityState => {
  const width = Math.sqrt(terrain.cells.length);
  const roads = new Set(state.roads);
  const taken = new Set(state.lots.flatMap(cellsOf).map(({ x, z }) => z * width + x));
  const free = command.sites.filter((site) =>
    cellsOf(site).every(
      ({ x, z }) =>
        groundAt(terrain, x, z) === 'land' && !roads.has(z * width + x) && !taken.has(z * width + x),
    ),
  );
  const cost = free.length * COST.lot;
  if (free.length === 0 || cost > state.funds) return state;
  const nextId = state.lots.reduce((max, lot) => Math.max(max, lot.id), 0) + 1;
  const lots = free.map(
    (site, i): Lot => ({
      ...site,
      id: nextId + i,
      zone: command.zone,
      level: 0,
      variant: hash(state.seed, 201, nextId + i),
      status: 'empty',
      progress: 0,
      since: state.day,
    }),
  );
  return { ...state, funds: state.funds - cost, lots: [...state.lots, ...lots] };
};

/** Applies one command. A command that is not allowed leaves the city unchanged. */
export const applyCommand = (state: CityState, terrain: Terrain, command: Command): CityState => {
  switch (command.type) {
    case 'buildRoad':
      return buildRoad(state, terrain, command.cells);
    case 'zone':
      return zoneLots(state, terrain, command);
    case 'bulldoze':
      return state.funds < COST.bulldoze || !state.lots.some((lot) => lot.id === command.lot)
        ? state
        : {
            ...state,
            funds: state.funds - COST.bulldoze,
            lots: state.lots.filter((lot) => lot.id !== command.lot),
          };
    case 'setAutoMayor':
      return { ...state, autoMayor: command.enabled };
    case 'buildService': {
      const lot = state.lots.find((candidate) => candidate.id === command.lot);
      const free = lot && lot.zone !== 'service' && (lot.status === 'empty' || lot.status === 'active');
      if (!free || state.funds < COST.service) return state;
      const station: Lot = {
        ...lot,
        zone: 'service',
        service: command.service,
        level: 1,
        status: 'building',
        progress: 0,
        since: state.day,
      };
      return {
        ...state,
        funds: state.funds - COST.service,
        lots: state.lots.map((other) => (other === lot ? station : other)),
      };
    }
    case 'startDisaster':
      return beginDisaster(state, command.kind);
    case 'setDisasters':
      return { ...state, disasters: command.enabled };
    case 'setWeather':
      return { ...state, weather: beginWeather(state, command.kind) };
  }
};
