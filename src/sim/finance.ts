import { isEnding } from './eras.ts';
import { clamp, noise, smoothstep } from './random.ts';
import type { CityState, Loan } from './types.ts';
import { isPlant, peopleInTheDark, utilityMoney } from './utilities.ts';

export const TAX = { lowest: 5, usual: 10, highest: 15 } as const;

/** Upkeep each day. */
const COSTS = {
  person: 0.014,
  roadCell: 0.03,
  service: 3,
  park: 0.4,
  /** Street services for each resident of a big city. */
  street: 0.0075,
  ruin: 1.5,
  brokenRoad: 2,
} as const;

/** From 0 for a small town to 1 for a big city. Everything about a big city costs more per head. */
export const cityScale = (population: number): number => smoothstep(600, 14_000, population);
const BIG_CITY_EXTRA = 0.5;

/** Good years and bad: how much tax comes in compared with normal. Big cities feel it most. */
export const economyAt = ({
  seed,
  day,
  population,
}: Pick<CityState, 'seed' | 'day' | 'population'>): number =>
  1 + (noise(seed + 61, day / 520, 0.5) - 0.5) * 0.46 * cityScale(population);

/** The rate that actually comes in. The higher the rate, the harder people work to avoid it. */
const collected = (taxRate: number): number => taxRate * (1 - Math.max(0, taxRate - TAX.usual) * 0.03);

/** Days of spending a city can keep in hand before everybody has ideas for the money. */
const RESERVE_DAYS = 120;
const LEAST_RESERVE = 30_000;
const SPENT_FROM_SPARE = 0.002;

export interface Budget {
  readonly tax: number;
  readonly grant: number;
  /** Paid by residents and businesses for power, water and refuse collection. */
  readonly bills: number;
  readonly people: number;
  readonly streets: number;
  readonly stations: number;
  readonly parks: number;
  readonly roads: number;
  readonly repairs: number;
  readonly utilities: number;
  /** Power, water and refuse collection bought from outside at a high price. */
  readonly bought: number;
  readonly loans: number;
  /** Pay claims and pet projects, once the city is known to have money to spare. */
  readonly claims: number;
  readonly total: number;
}

/** What the city earns and spends each day. Costs are positive numbers. */
export const budgetOf = (state: CityState): Budget => {
  const { population, jobs, roads, lots, taxRate, loans, care, broken } = state;
  // Nobody trades in the dark.
  const open = [1, 0.97, 0.4][state.rationing] ?? 1;
  const work = (jobs.commercial + jobs.industrial) * open;
  const lit = Math.max(0, population + work - peopleInTheDark(state) * 0.6);
  const tax = lit * 0.002 * collected(taxRate) * economyAt(state);
  const { bills, running, bought } = utilityMoney(state);
  const scale = cityScale(population);
  const count = (zone: string) => lots.reduce((n, lot) => (lot.zone === zone ? n + 1 : n), 0);
  const costs = {
    people: population * COSTS.person * (1 + BIG_CITY_EXTRA * scale),
    streets: population * COSTS.street * scale * (care / 100),
    // Plants have running costs of their own.
    stations: lots.reduce((n, lot) => (lot.service && !isPlant(lot.service) ? n + 1 : n), 0) * COSTS.service,
    parks: count('park') * COSTS.park,
    roads: roads.length * COSTS.roadCell,
    repairs:
      lots.reduce((n, lot) => (lot.status === 'ruined' ? n + 1 : n), 0) * COSTS.ruin +
      broken.length * COSTS.brokenRoad,
    utilities: running,
    bought,
    loans: loans.reduce((sum, loan) => sum + Math.min(loan.daily, loan.owed), 0),
  };
  const grant = 8;
  const needed = Object.values(costs).reduce((sum, cost) => sum + cost, 0);
  const spare = Math.max(0, state.funds - Math.max(LEAST_RESERVE, needed * RESERVE_DAYS));
  const claims = spare * SPENT_FROM_SPARE;
  const spent = needed + claims;
  return { tax, grant, bills, ...costs, claims, total: tax + grant + bills - spent };
};

/** The share of today's bills that the city can pay. Anything unpaid shows on the streets. */
export const paidShare = (state: CityState): number => {
  const { total, tax, grant, bills } = budgetOf(state);
  const income = tax + grant + bills;
  return state.funds + total >= 0 ? 1 : clamp((state.funds + income) / (income - total), 0, 1) ** 3;
};

export const dailyBalance = (state: CityState): number => budgetOf(state).total;

/** How taxes move demand: low taxes attract people and business, high ones put them off a little. */
export const taxEffect = (taxRate: number): number => (TAX.usual - taxRate) * 0.03;

/** The share of homes and businesses that high taxes drive away in the end. Big cities lose the most. */
export const drivenAway = ({ taxRate, population }: Pick<CityState, 'taxRate' | 'population'>): number => {
  const over = Math.max(0, taxRate - TAX.usual);
  return (over * 0.01 + over ** 2 * 0.012) * (0.4 + 0.6 * cityScale(population));
};

export interface LoanOffer {
  readonly amount: number;
  /** The population a city must have reached. */
  readonly from: number;
}

export const LOANS: readonly LoanOffer[] = [
  { amount: 5_000, from: 0 },
  { amount: 20_000, from: 1_000 },
  { amount: 50_000, from: 5_000 },
];
export const MAX_LOANS = 2;
const LOAN_DAYS = 1080;
const INTEREST = 0.08;

export const createLoan = (day: number, amount: number): Loan => {
  const owed = amount * (1 + INTEREST);
  return {
    id: day * 10 + LOANS.findIndex((offer) => offer.amount === amount),
    owed,
    daily: owed / LOAN_DAYS,
  };
};

/** Help for a town that has run dry: at most one payment a year, and never a game over. */
export const RESCUE = { below: 150, amount: 2_500, every: 360 } as const;

export interface Settlement {
  readonly funds: number;
  readonly loans: readonly Loan[];
  readonly rescued?: number;
}

/** Closes the books for the day. Debts can wait: nothing is ever taken from an empty purse. */
export const settle = (state: CityState): Settlement => {
  const { funds, loans, day, rescued } = state;
  // Nobody is left to send a bill.
  if (state.era === 'wild') return { funds, loans: [] };
  const { total, loans: payment } = budgetOf(state);
  const short = funds + total < 0;
  const paid = short
    ? loans
    : loans.map((loan) => ({ ...loan, owed: loan.owed - loan.daily })).filter((loan) => loan.owed > 0.01);
  const after = short ? Math.max(Math.min(funds, 0), funds + total + payment) : funds + total;
  const needy =
    after < RESCUE.below &&
    total < 5 &&
    state.population > 0 &&
    !isEnding(state) &&
    day - (rescued ?? -RESCUE.every) >= RESCUE.every;
  return {
    funds: needy ? after + RESCUE.amount : after,
    loans: paid,
    ...(needy ? { rescued: day } : rescued === undefined ? {} : { rescued }),
  };
};
