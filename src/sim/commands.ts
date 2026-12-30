import { beginDisaster } from './disasters.ts';
import { COST, serviceCost } from './economy.ts';
import { isEnding, isWilderness } from './eras.ts';
import { createLoan, LOANS, MAX_LOANS, TAX } from './finance.ts';
import { isUnlocked, lockedText } from './goals.ts';
import { PROOFING, unprotected } from './grid.ts';
import { cellsOf, cellsTaken, hasRoad, isFree } from './lots.ts';
import { besideDiagonal, diagonalBetween, endsOf, keptDiagonals } from './network.ts';
import { clamp, hash } from './random.ts';
import { CARE } from './streets.ts';
import type { Terrain } from './terrain.ts';
import type { CityState, Command, Lot, LotSite, NewsItem, Reason, Service, Zone } from './types.ts';
import { beginWeather } from './weather.ts';

export const withItem = (state: CityState, item: Omit<NewsItem, 'day'>): CityState => ({
  ...state,
  news: [{ day: state.day, ...item }, ...state.news].slice(0, 40),
});

export const withNews = (state: CityState, text: string): CityState => withItem(state, { text });

/** The city after a command and what it cost, or why it was refused. */
export type Outcome =
  { readonly state: CityState; readonly cost: number } | { readonly problem: string; readonly cost: number };

/** Commands without a stated reason come from the player. */
const PLAYER: Reason = { kind: 'player' };
const NO_MONEY = 'Not enough money';

const pay = (state: CityState, cost: number, change: Partial<CityState>): Outcome =>
  cost > 0 && cost > state.funds
    ? { problem: NO_MONEY, cost }
    : { state: { ...state, ...change, funds: state.funds - cost }, cost };

export const roadCost = (terrain: Terrain, cells: readonly number[]): number =>
  cells.reduce((sum, cell) => sum + (terrain.cells[cell] === 'water' ? COST.bridgeCell : COST.roadCell), 0);

/** The diagonals of a command that are possible and not there yet. */
const freshDiagonals = (
  state: CityState,
  roads: ReadonlySet<number>,
  wanted: readonly number[],
): readonly number[] => {
  const known = new Set(state.diagonals);
  return [...new Set(wanted)].filter((one) => {
    const [a, b] = endsOf(one);
    const [left, right] = besideDiagonal(one);
    const across = diagonalBetween(left, right);
    return (
      diagonalBetween(a, b) === one &&
      roads.has(a) &&
      roads.has(b) &&
      !known.has(one) &&
      !(across !== undefined && known.has(across))
    );
  });
};

const buildRoad = (
  state: CityState,
  terrain: Terrain,
  cells: readonly number[],
  wanted: readonly number[],
): Outcome => {
  const built = new Set(state.roads);
  const taken = cellsTaken(state.lots);
  const fresh = [...new Set(cells)].filter((cell) => !built.has(cell));
  const cost = roadCost(terrain, fresh);
  const diagonals = freshDiagonals(state, new Set([...built, ...fresh]), wanted);
  if (fresh.length + diagonals.length === 0) return { problem: 'There is already a road here', cost: 0 };
  if (
    [...fresh, ...diagonals.flatMap(besideDiagonal)].some(
      (cell) => terrain.cells[cell] === undefined || terrain.cells[cell] === 'hill',
    )
  )
    return { problem: 'Too steep for a road', cost };
  if (fresh.some((cell) => taken.has(cell))) return { problem: 'A plot is in the way', cost };
  return pay(state, cost, {
    roads: fresh.length > 0 ? [...state.roads, ...fresh] : state.roads,
    ...(diagonals.length > 0 ? { diagonals: [...(state.diagonals ?? []), ...diagonals] } : {}),
  });
};

const createLot = (
  state: CityState,
  site: LotSite,
  id: number,
  zone: Zone,
  extra: Partial<Lot> = {},
): Lot => ({
  x: site.x,
  z: site.z,
  facing: site.facing,
  id,
  zone,
  level: 0,
  variant: hash(state.seed, 201, id),
  status: 'empty',
  progress: 0,
  since: state.day,
  ...extra,
});

/** Ids are never reused while a vehicle could still be heading for one. */
const nextId = ({ lots, units }: CityState): number =>
  Math.max(0, ...lots.map((lot) => lot.id), ...units.flatMap((unit) => [unit.home, unit.target])) + 1;

const zoneLots = (
  state: CityState,
  terrain: Terrain,
  sites: readonly LotSite[],
  zone: Zone,
  why: Reason,
): Outcome => {
  const roads = new Set(state.roads);
  const taken = cellsTaken(state.lots);
  const open = sites.filter((site) => isFree(terrain, roads, taken, site));
  const free = open.filter((site) => hasRoad(roads, site));
  const cost = free.length * COST.lot;
  if (open.length === 0) return { problem: 'No free, flat land here', cost };
  if (free.length === 0) return { problem: 'Plots must be beside a road', cost };
  const id = nextId(state);
  return pay(state, cost, {
    lots: [...state.lots, ...free.map((site, i) => createLot(state, site, id + i, zone, { why }))],
  });
};

const station = (service: Service, day: number) =>
  ({ zone: 'service', service, level: 1, status: 'building', progress: 0, since: day }) as const;

const placeService = (state: CityState, terrain: Terrain, site: LotSite, service: Service): Outcome => {
  const roads = new Set(state.roads);
  if (!isFree(terrain, roads, cellsTaken(state.lots), site))
    return { problem: 'No free, flat land here', cost: serviceCost(service) };
  if (!isUnlocked(state, service))
    return {
      problem: lockedText(service),
      cost: serviceCost(service),
    };
  if (!hasRoad(roads, site)) return { problem: 'It must be beside a road', cost: serviceCost(service) };
  const lot = createLot(state, site, nextId(state), 'service', {
    ...station(service, state.day),
    why: PLAYER,
  });
  return pay(state, serviceCost(service), { lots: [...state.lots, lot] });
};

const convertToService = (state: CityState, id: number, service: Service, why: Reason): Outcome => {
  const lot = state.lots.find((candidate) => candidate.id === id);
  const free = lot && lot.zone !== 'service' && (lot.status === 'empty' || lot.status === 'active');
  if (!free) return { problem: 'That plot is not available', cost: serviceCost(service) };
  return pay(state, serviceCost(service), {
    lots: state.lots.map((other) =>
      other === lot
        ? createLot(state, lot, lot.id, 'service', { ...station(service, state.day), why })
        : other,
    ),
  });
};

/** Clears small buildings and hands their plots to another use. */
const rezone = (state: CityState, ids: readonly number[], zone: Zone, why: Reason): Outcome => {
  const wanted = new Set(ids);
  const lots = state.lots.filter((lot) => wanted.has(lot.id));
  const small = (lot: Lot) => lot.status === 'empty' || (lot.status === 'active' && lot.level <= 2);
  const cost = lots.length * (COST.lot + COST.bulldoze);
  if (lots.length === 0 || !lots.every((lot) => small(lot) && lot.zone !== 'service' && lot.zone !== zone))
    return { problem: 'These plots cannot be redeveloped', cost };
  return pay(state, cost, {
    lots: state.lots.map((lot) => (wanted.has(lot.id) ? createLot(state, lot, lot.id, zone, { why }) : lot)),
  });
};

/** The diagonals left once some roads, or the diagonals themselves, are taken away. */
const withoutDiagonals = (
  state: CityState,
  roads: ReadonlySet<number>,
  removed: readonly number[] = [],
): Pick<CityState, 'diagonals'> => {
  const kept = keptDiagonals(state.diagonals, roads)?.filter((one) => !removed.includes(one));
  return kept ? { diagonals: kept } : {};
};

const demolish = (state: CityState, cells: readonly number[]): Outcome => {
  const area = new Set(cells);
  const lots = state.lots.filter((lot) => cellsOf(lot).some((cell) => area.has(cell)));
  const roads = new Set(state.roads.filter((cell) => area.has(cell)));
  const cost =
    lots.filter((lot) => lot.status !== 'empty').length * COST.bulldoze + roads.size * COST.clearRoad;
  if (lots.length + roads.size === 0) return { problem: 'Nothing to demolish here', cost: 0 };
  if (lots.some((lot) => lot.status === 'burning' || (lot.trapped ?? 0) > 0))
    return { problem: 'Emergency crews are still needed here', cost };
  const gone = new Set(lots.map((lot) => lot.id));
  return pay(state, cost, {
    broken: state.broken.filter(({ cell }) => !roads.has(cell)),
    lots: gone.size > 0 ? state.lots.filter((lot) => !gone.has(lot.id)) : state.lots,
    roads: roads.size > 0 ? state.roads.filter((cell) => !roads.has(cell)) : state.roads,
    ...withoutDiagonals(state, roads),
    // Crews lose their way if their road or station goes, and new ones are sent.
    units: state.units.filter((unit) => !gone.has(unit.home) && !unit.route.some((cell) => roads.has(cell))),
  });
};

/** Takes back building work for a full refund, as long as nobody has moved in. */
const cancelBuild = (
  state: CityState,
  terrain: Terrain,
  cells: readonly number[],
  ids: readonly number[],
  diagonals: readonly number[] = [],
): Outcome => {
  const wanted = new Set(ids);
  const roads = new Set(cells);
  const lots = state.lots.filter((lot) => wanted.has(lot.id));
  const untouched = (lot: Lot) => lot.status === 'empty' || (lot.status === 'building' && lot.level === 1);
  const added = cellsTaken(state.lots.filter((lot) => !wanted.has(lot.id)));
  const known = new Set(state.roads);
  if (lots.length !== wanted.size || !lots.every(untouched) || !cells.every((cell) => known.has(cell)))
    return { problem: 'Too late to undo', cost: 0 };
  const left = new Set(state.roads.filter((cell) => !roads.has(cell)));
  const stranded = state.lots.some(
    (lot) => !wanted.has(lot.id) && hasRoad(known, lot) && !hasRoad(left, lot),
  );
  if (roads.size > 0 && added.size > 0 && stranded)
    return { problem: 'Too late to undo: plots use that road', cost: 0 };
  const refund =
    roadCost(terrain, cells) +
    lots.reduce((sum, lot) => sum + (lot.service ? serviceCost(lot.service) : COST.lot), 0);
  return {
    cost: -refund,
    state: {
      ...state,
      funds: state.funds + refund,
      roads: roads.size > 0 ? [...left] : state.roads,
      ...withoutDiagonals(state, roads, diagonals),
      lots: wanted.size > 0 ? state.lots.filter((lot) => !wanted.has(lot.id)) : state.lots,
    },
  };
};

const takeLoan = (state: CityState, amount: number): Outcome => {
  const offer = LOANS.find((candidate) => candidate.amount === amount);
  if (!offer) return { problem: 'The bank does not offer that', cost: 0 };
  if (state.loans.length >= MAX_LOANS) return { problem: 'Pay off a loan first', cost: 0 };
  if (state.peak < offer.from)
    return { problem: `Needs a town of ${offer.from.toLocaleString('en-GB')} people`, cost: 0 };
  const loan = createLoan(state.day, amount);
  if (state.loans.some(({ id }) => id === loan.id)) return { problem: 'One loan a day is enough', cost: 0 };
  return { state: { ...state, funds: state.funds + amount, loans: [...state.loans, loan] }, cost: 0 };
};

/** Protects every plant that is not protected yet, or as many as there is money for. */
const weatherproof = (state: CityState): Outcome => {
  const open = unprotected(state.lots);
  if (open.length === 0) return { problem: 'Every plant is already protected', cost: 0 };
  const chosen = new Set(open.slice(0, Math.max(1, Math.floor(state.funds / PROOFING))));
  return pay(state, chosen.size * PROOFING, {
    lots: state.lots.map((lot) => (chosen.has(lot) ? { ...lot, proofed: true } : lot)),
  });
};

const free = (state: CityState): Outcome => ({ state, cost: 0 });

/** Building work that makes no sense once people are leaving. */
const BUILDING: ReadonlySet<Command['type']> = new Set([
  'buildRoad',
  'zone',
  'placeService',
  'buildService',
  'rezone',
]);

/** Works out what a command would do. */
export const attempt = (state: CityState, terrain: Terrain, command: Command): Outcome => {
  if (isEnding(state) && BUILDING.has(command.type))
    return {
      problem: state.era === 'wild' ? 'The land is resting' : 'Everyone is packing',
      cost: 0,
    };
  switch (command.type) {
    case 'buildRoad':
      return buildRoad(state, terrain, command.cells, command.diagonals ?? []);
    case 'zone':
      return zoneLots(state, terrain, command.sites, command.zone, command.why ?? PLAYER);
    case 'placeService':
      return placeService(state, terrain, command.site, command.service);
    case 'buildService':
      return convertToService(state, command.lot, command.service, command.why ?? PLAYER);
    case 'rezone':
      return rezone(state, command.lots, command.zone, command.why ?? PLAYER);
    case 'demolish':
      return demolish(state, command.cells);
    case 'cancelBuild':
      return cancelBuild(state, terrain, command.roads, command.lots, command.diagonals);
    case 'setAutoMayor':
      return free({ ...state, autoMayor: command.enabled });
    case 'invite':
      return isWilderness(state)
        ? free({ ...state, settling: true })
        : { problem: 'There is no room for a new town yet', cost: 0 };
    case 'setTax':
      return free({ ...state, taxRate: clamp(Math.round(command.rate), TAX.lowest, TAX.highest) });
    case 'setCare':
      return free({
        ...state,
        care: clamp(Math.round(command.percent / CARE.step) * CARE.step, CARE.lowest, CARE.highest),
      });
    case 'takeLoan':
      return takeLoan(state, command.amount);
    case 'repayLoan': {
      const loan = state.loans.find(({ id }) => id === command.loan);
      return loan
        ? pay(state, loan.owed, { loans: state.loans.filter((other) => other !== loan) })
        : { problem: 'That loan is already paid off', cost: 0 };
    }
    case 'startDisaster':
      return free(beginDisaster(state, command.kind));
    case 'setDisasters':
      return free({ ...state, disasters: command.enabled });
    case 'setWeather':
      return free({ ...state, weather: beginWeather(state, command.kind, 0.7) });
    case 'setRationing':
      return free({ ...state, rationing: command.level });
    case 'weatherproof':
      return weatherproof(state);
  }
};

/** Applies one command. A command that is not allowed leaves the city unchanged. */
export const applyCommand = (state: CityState, terrain: Terrain, command: Command): CityState => {
  const outcome = attempt(state, terrain, command);
  return 'state' in outcome ? outcome.state : state;
};
