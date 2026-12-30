import { GRID } from '../config.ts';
import { roadCost } from './commands.ts';
import { COST, capacity, serviceCost } from './economy.ts';
import { isEnding, launchSite } from './eras.ts';
import { budgetOf, cityScale, dailyBalance, LOANS, MAX_LOANS, TAX } from './finance.ts';
import { PROOFING, rationingNeeded, unprotected } from './grid.ts';
import { isVaried } from './landscape.ts';
import { cellsOf, cellsTaken } from './lots.ts';
import {
  COVER,
  COVERS,
  type Cover,
  type District,
  districtOf,
  homesWithout,
  needsOf,
  peopleReached,
  SHOP_REACH,
  stationsOf,
  surveyDistricts,
  WORK_REACH,
} from './needs.ts';
import type { Block, Bridge, Plan } from './plan.ts';
import { hash } from './random.ts';
import { CARE } from './streets.ts';
import { riverDistance, type Terrain } from './terrain.ts';
import type { CityState, Command, Lot, LotSite, Reason, Zone } from './types.ts';
import { plannedSupply, REGION, suppliesOf, UTILITIES, usualNeed, WATERSIDE } from './utilities.ts';

/** The mayor makes at most one decision every this many days. */
const MEETING_EVERY = 12;

const middle = (block: Block) => ({
  x: block.x + block.width / 2 - GRID / 2,
  z: block.z + block.depth / 2 - GRID / 2,
});

/** Industry gathers on one side of town, chosen by the seed. */
const industrySide = (seed: number): number => hash(seed, 501) * Math.PI * 2;

/** Where the wanted zone is most needed, and by how many people. */
interface Focus {
  readonly x: number;
  readonly z: number;
  readonly why: Reason;
}

const focusFor = (districts: readonly District[], zone: Zone): Focus | undefined => {
  const lack = (district: District): number =>
    zone === 'industrial'
      ? district.workless
      : zone === 'commercial'
        ? district.shopless
        : district.vacancies;
  const worst = cheapest(districts, (district) => -lack(district));
  const kind = zone === 'industrial' ? 'work' : zone === 'commercial' ? 'shops' : 'homes';
  return worst && lack(worst) >= 10
    ? { x: worst.x, z: worst.z, why: { kind, people: lack(worst), district: worst.id } }
    : undefined;
};

/** Lower is better: close to whoever needs it, but still a sensible place for that kind of building. */
const score = (state: CityState, block: Block, zone: Zone, focus: Focus | undefined): number => {
  const { x, z } = middle(block);
  const distance = Math.hypot(x, z);
  const angle = industrySide(state.seed);
  const towards = x * Math.cos(angle) + z * Math.sin(angle);
  const whim = hash(state.seed, block.id, 502) * 9;
  const sense = zone === 'industrial' ? distance * 0.6 - towards * 1.1 : distance + towards * 0.35;
  const gap = focus ? Math.hypot(x + GRID / 2 - focus.x, z + GRID / 2 - focus.z) : 0;
  return sense * (focus ? 0.6 : 1) + gap * 0.7 + whim;
};

const cheapest = <T>(items: readonly T[], cost: (item: T) => number): T | undefined =>
  items.reduce<T | undefined>(
    (best, item) => (best === undefined || cost(item) < cost(best) ? item : best),
    undefined,
  );

/** What to zone next: whatever is most wanted and has the least spare land. */
const pressing = (state: CityState): Exclude<Zone, 'park' | 'service'> | undefined => {
  const zones = ['residential', 'commercial', 'industrial'] as const;
  const spare = (zone: Zone) =>
    state.lots.filter((lot) => lot.zone === zone && lot.status === 'empty').length;
  const short = zones.filter((zone) => state.demand[zone] > 0.12 && spare(zone) < 3);
  return cheapest(short, (zone) => -state.demand[zone]);
};

/** Mostly the wanted zone, with a few parks and corner shops mixed in. */
const zoneFor = (state: CityState, block: Block, site: LotSite, wanted: Zone, i: number): Zone => {
  const roll = hash(state.seed, block.id, i, 503);
  if (wanted === 'industrial') return 'industrial';
  if (roll < 0.09) return 'park';
  return wanted === 'residential' && roll > 0.92 && site.x === block.x ? 'commercial' : wanted;
};

const openBlock = (state: CityState, block: Block, wanted: Zone, why: Reason): readonly Command[] => {
  const zones = block.sites.map((site, i) => ({ site, zone: zoneFor(state, block, site, wanted, i) }));
  const kinds = [...new Set(zones.map(({ zone }) => zone))];
  return [
    {
      type: 'buildRoad',
      cells: block.roads,
      ...(block.diagonals ? { diagonals: block.diagonals } : {}),
    },
    ...kinds.map(
      (zone): Command => ({
        type: 'zone',
        zone,
        why: zone === 'park' ? { kind: 'park' } : zone === wanted ? why : { kind: 'shops' },
        sites: zones.filter((entry) => entry.zone === zone).map(({ site }) => site),
      }),
    ),
  ];
};

/** A station is worth building once it would bring cover to this many people. */
const WORTHWHILE: Readonly<Record<Cover, number>> = {
  fire: 260,
  police: 700,
  hospital: 700,
  refuse: 1200,
  substation: 700,
};

/** Population needed for the first military base, and for each one after that. */
const BASES: readonly (readonly ['army' | 'airbase', number, number])[] = [
  ['army', 2500, 30000],
  ['airbase', 4000, 40000],
];

/** Stations take over a vacant or small plot. */
const plotsForStations = (state: CityState): readonly Lot[] =>
  state.lots.filter(
    (lot) =>
      lot.zone !== 'park' &&
      lot.zone !== 'service' &&
      (lot.status === 'empty' || (lot.status === 'active' && lot.level === 1)),
  );

const fromCentre = (lot: Lot): number => Math.hypot(lot.x - GRID / 2, lot.z - GRID / 2);

/** Builds a service now, or borrows for it. Returns nothing while saving up. */
const affordable = (
  state: CityState,
  command: Extract<Command, { type: 'buildService' }>,
  /** Worth a loan even when the town is losing money, because doing without costs more. */
  isVital = false,
): readonly Command[] => {
  const price = serviceCost(command.service) * 1.2;
  if (state.funds >= price) return [command];
  // A growing town can borrow for something this important instead of waiting years.
  const loan = LOANS.find(({ amount, from }) => amount + state.funds >= price && state.peak >= from);
  const canBorrow = loan && state.loans.length === 0 && (isVital || dailyBalance(state) > 8);
  return canBorrow ? [{ type: 'takeLoan', amount: loan.amount }, command] : [];
};

/** The mayor builds this far ahead of what the city needs. */
const HEADROOM = 1.08;

/**
 * New plants, before anything runs short. Returns undefined when there is enough, and nothing
 * while saving up for a plant the city cannot do without.
 */
/** Solar farms cost more for what they supply, so they wait until there is this much in hand. */
const CLEAN_POWER_FUNDS = 12_000;

const utilityCommand = (state: CityState): readonly Command[] | undefined => {
  const supplies = suppliesOf(state);
  const lacking = UTILITIES.map((utility) => {
    const need = usualNeed(state, utility);
    const planned = plannedSupply(state, utility) + REGION[utility];
    return { utility, need, gap: need * HEADROOM - planned, share: need > 0 ? planned / need : 9 };
  })
    .filter(({ gap }) => gap > 0)
    .toSorted((a, b) => a.share - b.share)[0];
  if (!lacking) return undefined;
  const { utility, share } = lacking;
  // Once people ask for cleaner air, new power comes from the sun and wind if there is money for it.
  const isClean = utility === 'power' && ['clean', 'launch'].includes(state.era) && share > 0.9;
  const service = isClean && state.funds > CLEAN_POWER_FUNDS ? 'solar' : utility;
  const homes = state.lots.filter((lot) => lot.zone === 'residential' && lot.status === 'active');
  const crowd = (lot: Lot): number =>
    homes.filter((home) => Math.hypot(home.x - lot.x, home.z - lot.z) < 6).length;
  const others = stationsOf(state.lots, service, true);
  const spacing = (lot: Lot): number =>
    others.reduce((least, other) => Math.min(least, Math.hypot(other.x - lot.x, other.z - lot.z)), 40);
  const site = cheapest(plotsForStations(state), (lot) => {
    if (service === 'water')
      return Math.max(WATERSIDE, riverDistance(state.seed, lot.x + 1, lot.z + 1)) * 3 + crowd(lot);
    // Nobody wants to live beside these. Refuse centres also have to be within reach.
    return crowd(lot) * 2 - (service === 'refuse' ? spacing(lot) * 0.6 : fromCentre(lot) * 0.5);
  });
  if (!site) return undefined;
  const order = { type: 'buildService', lot: site.id, service, why: { kind: utility } } as const;
  const orders = affordable(state, order, supplies[utility].bought > 0);
  // Growth can carry on for as long as the region can fill the gap.
  return orders.length > 0 || share < 0.9 ? orders : undefined;
};

/**
 * Emergency services go where most people are out of reach. The military stays at the edge.
 * Returns undefined when no station is needed, and nothing while saving up for one.
 */
const serviceCommand = (state: CityState): readonly Command[] | undefined => {
  const free = plotsForStations(state);
  for (const cover of COVERS) {
    if (state.population < COVER[cover].from) continue;
    const without = homesWithout(state.lots, cover);
    const first = stationsOf(state.lots, cover, true).length === 0;
    const uncovered = without.reduce((total, home) => total + capacity(home), 0);
    if (!first && uncovered < WORTHWHILE[cover]) continue;
    const helped = new Map(free.map((lot) => [lot.id, peopleReached(without, cover, lot)]));
    const best = cheapest(free, (lot) => -(helped.get(lot.id) ?? 0) + fromCentre(lot) * 0.5);
    const people = best ? (helped.get(best.id) ?? 0) : 0;
    if (best && (first || people >= WORTHWHILE[cover]))
      return affordable(state, {
        type: 'buildService',
        lot: best.id,
        service: cover,
        why: first ? { kind: cover } : { kind: cover, people, district: districtOf(best) },
      });
  }
  const base = BASES.find(([service, from, more]) => {
    const wanted = state.population < from ? 0 : 1 + Math.floor((state.population - from) / more);
    return state.lots.filter((lot) => lot.service === service).length < wanted;
  });
  const site = base && cheapest(free, (lot) => -fromCentre(lot));
  // Bases can wait until there is money to spare.
  return base && site && state.funds >= COST.service * 3
    ? [{ type: 'buildService', lot: site.id, service: base[0], why: { kind: base[0] } }]
    : undefined;
};

/** When the time comes, the launch site goes on the edge of town. */
const launchCommand = (state: CityState): readonly Command[] => {
  if (state.era !== 'launch' || launchSite(state.lots)) return [];
  // A struggling city can still reach for the stars, on credit.
  const loan = LOANS.find(({ amount }) => amount + state.funds >= COST.launch * 1.05);
  if (state.funds < COST.launch)
    return loan && state.loans.length < MAX_LOANS ? [{ type: 'takeLoan', amount: loan.amount }] : [];
  const site = cheapest(plotsForStations(state), (lot) => -fromCentre(lot));
  return site ? [{ type: 'buildService', lot: site.id, service: 'launch', why: { kind: 'launch' } }] : [];
};

const PROOFING_FUNDS = 5_000;

/** Days of spending the mayor likes to keep in hand. */
const REVIEW = 60;
const HIGHEST_TAX = 12;

/**
 * Real budgets, badly balanced. When money runs short, street services are cut first, because nobody
 * notices for months. Taxes follow. When money returns, the streets get it back before taxpayers do.
 */
const budgetCommand = (state: CityState): readonly Command[] => {
  const { day, funds, population, taxRate, care, neglect } = state;
  if (day % REVIEW !== 0 || population < 200) return [];
  const { total, tax, grant, bills } = budgetOf(state);
  const cover = funds / (tax + grant + bills - total);
  const tight = cover < 25 || (total < 0 && funds / -total < 240);
  const small = cityScale(population) < 0.1;
  if (tight) {
    if (care > 50 && !small) return [{ type: 'setCare', percent: care - CARE.step }];
    if (taxRate < HIGHEST_TAX && total < 5) return [{ type: 'setTax', rate: taxRate + 1 }];
    return care > 25 && total < 0 && !small ? [{ type: 'setCare', percent: care - CARE.step }] : [];
  }
  const step = (tax * 0.25) / 4;
  if (care < CARE.usual && total > step * 0.5 && cover > 35)
    return [{ type: 'setCare', percent: care + CARE.step }];
  if (neglect > 0.2 && care < CARE.highest && total > step && cover > 90)
    return [{ type: 'setCare', percent: care + CARE.step }];
  if (care > CARE.usual && neglect < 0.08) return [{ type: 'setCare', percent: care - CARE.step }];
  const spare = total > tax / taxRate;
  if (taxRate > TAX.usual && neglect < 0.3 && cover > 60 && spare)
    return [{ type: 'setTax', rate: taxRate - 1 }];
  return taxRate > 8 && neglect < 0.12 && cover > 200 && spare ? [{ type: 'setTax', rate: taxRate - 1 }] : [];
};

/** With no land left, small homes make way for whatever a district badly lacks. */
const REDEVELOP_EVERY = 60;
const BADLY_NEEDED = 700;

const redevelop = (state: CityState): readonly Command[] => {
  if (state.day % REDEVELOP_EVERY !== 0) return [];
  const need = needsOf(surveyDistricts(state)).find(
    ({ kind, people }) => (kind === 'work' || kind === 'shops') && people >= BADLY_NEEDED,
  );
  if (!need) return [];
  const reach = need.kind === 'work' ? WORK_REACH : SHOP_REACH;
  const gap = (lot: Lot) => Math.hypot(lot.x + 1 - need.x, lot.z + 1 - need.z);
  const plots = state.lots
    .filter((lot) => lot.zone === 'residential' && lot.level <= 2 && gap(lot) < reach * 0.8)
    .filter((lot) => lot.status === 'empty' || lot.status === 'active')
    .toSorted((a, b) => a.level - b.level || gap(a) - gap(b))
    .slice(0, 3);
  const why: Reason = {
    kind: need.kind === 'work' ? 'work' : 'shops',
    people: need.people,
    district: need.district,
  };
  return plots.length > 0
    ? [{ type: 'rezone', lots: plots.map((lot) => lot.id), zone: 'commercial', why }]
    : [];
};

/**
 * The automatic mayor. It only looks at the city and returns commands, exactly
 * as a player's tools would, so the two can be swapped or used together.
 */
export const mayorCommands = (state: CityState, terrain: Terrain, plan: Plan): readonly Command[] => {
  if (!state.autoMayor || state.day % MEETING_EVERY !== 0) return [];
  if (isEnding(state)) return [];
  const site = launchCommand(state);
  if (site.length > 0) return site;
  const level = rationingNeeded(state);
  if (level !== state.rationing) return [{ type: 'setRationing', level }];
  const taxes = budgetCommand(state);
  if (taxes.length > 0) return taxes;
  const utility = utilityCommand(state);
  if (utility) return utility;
  // Nobody spends money on frozen pipes until they have had some.
  const exposed = unprotected(state.lots).length;
  if (state.froze && exposed > 0 && state.funds > PROOFING_FUNDS + exposed * PROOFING)
    return [{ type: 'weatherproof' }];
  const service = serviceCommand(state);
  if (service) return service;
  const wanted = pressing(state);

  const roads = new Set(state.roads);
  const taken = cellsTaken(state.lots);
  const reachable = plan.blocks.filter(
    (block) =>
      block.sites.length > 0 &&
      // A player may have built across the plan, so only open blocks that are still clear.
      !block.roads.some((cell) => taken.has(cell)) &&
      !block.sites.some((site) => cellsOf(site).some((cell) => taken.has(cell) || roads.has(cell))) &&
      (roads.size === 0 || block.roads.some((cell) => roads.has(cell))),
  );
  const built = plan.bridges.filter((bridge) => bridge.roads.every((cell) => roads.has(cell)));
  // The first maps keep the habits their cities grew up with.
  const idle = isVaried(state.seed) ? built.filter((bridge) => !isUsed(plan, roads, bridge)) : [];
  const crossing = plan.bridges.find(
    (bridge) =>
      state.population > 350 + 1500 * built.length &&
      (reachable.length === 0 || idle.length === 0) &&
      roads.has(bridge.roads[0] as number) !== roads.has(bridge.roads.at(-1) as number),
  );
  const price = (cells: readonly number[]) =>
    roadCost(
      terrain,
      cells.filter((cell) => !roads.has(cell)),
    );
  if (
    wanted &&
    crossing &&
    price(crossing.roads) < state.funds &&
    !crossing.roads.some((cell) => taken.has(cell))
  )
    return [{ type: 'buildRoad', cells: crossing.roads, why: { kind: 'bridge' } }];

  if (reachable.length === 0) return redevelop(state);
  if (!wanted) return [];
  const affordable = reachable.filter(
    (block) => price(block.roads) + block.sites.length * COST.lot < state.funds,
  );
  const focus = focusFor(surveyDistricts(state), wanted);
  // A new bridge has to lead somewhere, so the block at its far end comes first.
  const beyond = affordable.filter((candidate) =>
    idle.some(({ roads: span }) =>
      [span[0], span.at(-1)].some((end) => candidate.roads.includes(end as number)),
    ),
  );
  const block = cheapest(beyond.length > 0 ? beyond : affordable, (candidate) =>
    score(state, candidate, wanted, focus),
  );
  const overall = { residential: 'homes', commercial: 'shops', industrial: 'work' } as const;
  return block ? openBlock(state, block, wanted, focus?.why ?? { kind: overall[wanted] }) : [];
};

/** Whether there are streets at both ends of a bridge yet. */
const isUsed = (plan: Plan, roads: ReadonlySet<number>, { roads: span }: Bridge): boolean =>
  [span[0], span.at(-1)].every((end) =>
    plan.blocks.some(
      (block) => block.roads.includes(end as number) && block.roads.every((cell) => roads.has(cell)),
    ),
  );
