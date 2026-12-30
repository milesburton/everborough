import { GRID } from '../config.ts';
import { clamp } from './random.ts';
import { riverDistance } from './terrain.ts';
import type { Demand, Lot, Service, Zone } from './types.ts';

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
  launch: 20_000,
  power: 2500,
  solar: 1500,
  substation: 400,
  water: 1500,
  refuse: 1000,
} as const;

export const serviceCost = (service: Service): number =>
  service in COST ? COST[service as keyof typeof COST] : COST.service;

/** How much a neighbour lowers land value, by smoke, noise or smell. */
const nuisance = ({ zone, service, green }: Lot): number => {
  if (service === 'refuse') return 0.12;
  if (green) return 0;
  return zone === 'industrial' ? 0.05 : service === 'power' ? 0.15 : 0;
};

export const capacity = (lot: Lot): number =>
  !lot.shut && (lot.status === 'active' || lot.status === 'burning')
    ? (CAPACITY[lot.zone][lot.level] ?? 0)
    : 0;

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
  /** Shifts all demand, for example because of taxes. */
  mood = 0,
): Demand => {
  const gap = (wanted: number, have: number) => clamp((wanted - have) / (have * 0.25 + 30) + mood, -1, 1);
  return {
    residential: gap((jobs.commercial + jobs.industrial) * 2.08 + 45, population),
    commercial: gap(population * 0.26 + 6, jobs.commercial),
    industrial: gap(population * 0.24 + 14, jobs.industrial),
  };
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
  const smoke =
    lot.zone === 'industrial'
      ? 0
      : Math.min(
          0.35,
          lots.reduce((sum, o) => {
            const harm = nuisance(o);
            return harm > 0 && Math.hypot(o.x - lot.x, o.z - lot.z) < 6 ? sum + harm : sum;
          }, 0),
        );
  return clamp(centrality * size * 1.25 + riverside + parks - smoke, 0, 1.6);
};

/** The land value a lot needs before it can grow to the given level. */
export const valueNeeded = (zone: Zone, level: number): number =>
  zone === 'industrial' ? ([0, 0, 0.03, 0.14][level] ?? 9) : ([0, 0, 0.18, 0.5, 0.84][level] ?? 9);
