import { GRID } from '../config.ts';
import { clamp } from './random.ts';
import { riverDistance } from './terrain.ts';
import type { CityState, Demand, Lot, Zone } from './types.ts';

export const MAX_LEVEL: Readonly<Record<Zone, number>> = {
  residential: 4,
  commercial: 4,
  industrial: 3,
  park: 1,
  service: 1,
};

/** Residents or workers in one lot at each level. */
export const CAPACITY: Readonly<Record<Zone, readonly number[]>> = {
  residential: [0, 5, 12, 70, 260],
  commercial: [0, 10, 34, 110, 420],
  industrial: [0, 16, 38, 80],
  park: [0, 0],
  service: [0, 0],
};

export const COST = {
  roadCell: 10,
  bridgeCell: 60,
  lot: 25,
  bulldoze: 20,
  clearRoad: 2,
  service: 600,
} as const;

export const capacity = (lot: Lot): number =>
  lot.status === 'active' || lot.status === 'burning' ? (CAPACITY[lot.zone][lot.level] ?? 0) : 0;

const total = (lots: readonly Lot[], zone: Zone): number =>
  lots.reduce((sum, lot) => (lot.zone === zone ? sum + capacity(lot) : sum), 0);

export const census = (lots: readonly Lot[]) => ({
  population: total(lots, 'residential'),
  jobs: { commercial: total(lots, 'commercial'), industrial: total(lots, 'industrial') },
});

/** Demand from -1 (far too much) to 1 (far too little). Half the residents want jobs. */
export const demandFor = (
  population: number,
  jobs: { readonly commercial: number; readonly industrial: number },
): Demand => {
  const gap = (wanted: number, have: number) => clamp((wanted - have) / (have * 0.25 + 30), -1, 1);
  return {
    residential: gap((jobs.commercial + jobs.industrial) * 2.08 + 45, population),
    commercial: gap(population * 0.26 + 6, jobs.commercial),
    industrial: gap(population * 0.24 + 14, jobs.industrial),
  };
};

const UPKEEP = { roadCell: 0.03, service: 3, park: 0.4 } as const;

/** What the city earns or loses each day. */
export const dailyBalance = ({ population, jobs, roads, lots }: CityState): number => {
  const tax = 8 + population * 0.02 + (jobs.commercial + jobs.industrial) * 0.02;
  const people = population * 0.014;
  const standing = lots.reduce(
    (sum, lot) => sum + (lot.zone === 'service' ? UPKEEP.service : lot.zone === 'park' ? UPKEEP.park : 0),
    0,
  );
  return tax - people - standing - roads.length * UPKEEP.roadCell;
};

/** How desirable a lot is, from 0 to about 1.4. Denser buildings need higher values. */
export const landValue = (seed: number, lot: Lot, lots: readonly Lot[], population: number): number => {
  const reach = 9 + Math.sqrt(population) * 0.12;
  const centrality = Math.exp(-Math.hypot(lot.x + 1 - GRID / 2, lot.z + 1 - GRID / 2) / reach);
  const size = clamp(Math.log10(population + 10) / 4.2, 0, 1);
  const near = (zone: Zone, distance: number) =>
    lots.filter((o) => o.zone === zone && Math.hypot(o.x - lot.x, o.z - lot.z) < distance).length;
  const riverside = riverDistance(seed, lot.x + 1, lot.z + 1) < 6 ? 0.12 : 0;
  const parks = Math.min(0.2, near('park', 7) * 0.07);
  const smoke = lot.zone === 'industrial' ? 0 : Math.min(0.35, near('industrial', 6) * 0.05);
  return clamp(centrality * size * 1.25 + riverside + parks - smoke, 0, 1.6);
};

/** The land value a lot needs before it can grow to the given level. */
export const valueNeeded = (zone: Zone, level: number): number =>
  zone === 'industrial' ? ([0, 0, 0.03, 0.14][level] ?? 9) : ([0, 0, 0.18, 0.5, 0.84][level] ?? 9);
