import { GRID } from '../config.ts';
import { COST } from './economy.ts';
import type { Block, Plan } from './plan.ts';
import { hash } from './random.ts';
import type { Terrain } from './terrain.ts';
import type { CityState, Command, LotSite, Zone } from './types.ts';

/** The mayor makes at most one decision every this many days. */
const MEETING_EVERY = 12;

const middle = (block: Block) => ({
  x: block.x + block.width / 2 - GRID / 2,
  z: block.z + block.depth / 2 - GRID / 2,
});

/** Industry gathers on one side of town, chosen by the seed. */
const industrySide = (seed: number): number => hash(seed, 501) * Math.PI * 2;

const score = (state: CityState, block: Block, zone: Zone): number => {
  const { x, z } = middle(block);
  const distance = Math.hypot(x, z);
  const angle = industrySide(state.seed);
  const towards = x * Math.cos(angle) + z * Math.sin(angle);
  const whim = hash(state.seed, block.id, 502) * 9;
  return zone === 'industrial' ? distance * 0.6 - towards * 1.1 + whim : distance + towards * 0.35 + whim;
};

const cheapest = <T>(items: readonly T[], cost: (item: T) => number): T | undefined =>
  items.reduce<T | undefined>(
    (best, item) => (best === undefined || cost(item) < cost(best) ? item : best),
    undefined,
  );

/** What to zone next: whatever is most wanted and has the least spare land. */
const pressing = (state: CityState): Exclude<Zone, 'park'> | undefined => {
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

const openBlock = (state: CityState, block: Block, wanted: Zone): readonly Command[] => {
  const zones = block.sites.map((site, i) => ({ site, zone: zoneFor(state, block, site, wanted, i) }));
  const kinds = [...new Set(zones.map(({ zone }) => zone))];
  return [
    { type: 'buildRoad', cells: block.roads },
    ...kinds.map(
      (zone): Command => ({
        type: 'zone',
        zone,
        sites: zones.filter((entry) => entry.zone === zone).map(({ site }) => site),
      }),
    ),
  ];
};

/**
 * The automatic mayor. It only looks at the city and returns commands, exactly
 * as a player's tools would, so the two can be swapped or used together.
 */
export const mayorCommands = (state: CityState, terrain: Terrain, plan: Plan): readonly Command[] => {
  if (!state.autoMayor || state.day % MEETING_EVERY !== 0) return [];
  const wanted = pressing(state);
  if (!wanted) return [];

  const roads = new Set(state.roads);
  const zoned = new Set(state.lots.map((lot) => lot.z * GRID + lot.x));
  const reachable = plan.blocks.filter(
    (block) =>
      block.sites.length > 0 &&
      !block.sites.some((site) => zoned.has(site.z * GRID + site.x)) &&
      (roads.size === 0 || block.roads.some((cell) => roads.has(cell))),
  );
  const crossing = plan.bridges.find(
    (bridge) =>
      state.population > 350 + 1500 * bridgesBuilt(plan, roads) &&
      roads.has(bridge.roads[0] as number) !== roads.has(bridge.roads.at(-1) as number),
  );
  const price = (cells: readonly number[]) =>
    cells
      .filter((cell) => !roads.has(cell))
      .reduce((sum, cell) => sum + (terrain.cells[cell] === 'water' ? COST.bridgeCell : COST.roadCell), 0);
  if (crossing && price(crossing.roads) < state.funds) return [{ type: 'buildRoad', cells: crossing.roads }];

  const affordable = reachable.filter(
    (block) => price(block.roads) + block.sites.length * COST.lot < state.funds,
  );
  const block = cheapest(affordable, (candidate) => score(state, candidate, wanted));
  return block ? openBlock(state, block, wanted) : [];
};

const bridgesBuilt = (plan: Plan, roads: ReadonlySet<number>): number =>
  plan.bridges.filter((bridge) => bridge.roads.every((cell) => roads.has(cell))).length;
