import { capacity } from './economy.ts';
import { COVERS, type Cover, covers, needsOf, stationsOf, surveyDistricts } from './needs.ts';
import type { CityState, Service } from './types.ts';
import { ownSupply, UTILITIES } from './utilities.ts';

/** The population at which a player may build each service. Existing stations are never affected. */
export const UNLOCKS: Readonly<Record<Service, number>> = {
  fire: 0,
  police: 250,
  hospital: 400,
  army: 1200,
  airbase: 2500,
  launch: Number.POSITIVE_INFINITY,
  refuse: 400,
  water: 600,
  power: 800,
  substation: 800,
  solar: 1500,
};

/** The launch site waits for its era. Everything else needs a large enough town. */
export const isUnlocked = ({ peak, era }: Pick<CityState, 'peak' | 'era'>, service: Service): boolean =>
  service === 'launch' ? era === 'launch' : peak >= UNLOCKS[service];

export const lockedText = (service: Service): string =>
  service === 'launch'
    ? 'Nobody is thinking about leaving yet'
    : `Needs a town of ${UNLOCKS[service].toLocaleString('en-GB')} people`;

export interface Goal {
  readonly id: string;
  readonly title: string;
  readonly reward: number;
  /** How far along the city is, and how far it has to go. */
  readonly progress: (state: CityState) => readonly [number, number];
}

const people = (target: number, title: string, reward: number): Goal => ({
  id: `people-${target}`,
  title: `${title}: ${target.toLocaleString('en-GB')} people`,
  reward,
  progress: ({ population }) => [population, target],
});

/** The share of residents within reach of a working station, as a percentage. */
const protectedBy = ({ lots, population }: CityState, cover: Cover): number => {
  const stations = stationsOf(lots, cover);
  if (stations.length === 0 || population === 0) return 0;
  const safe = lots.reduce(
    (sum, lot) => (lot.zone === 'residential' && covers(stations, cover, lot) ? sum + capacity(lot) : sum),
    0,
  );
  return Math.floor((100 * safe) / population);
};

const cover = (service: Cover, title: string, percent: number, reward: number): Goal => ({
  id: `cover-${service}`,
  title,
  reward,
  progress: (state) => [protectedBy(state, service), percent],
});

const finished = (state: CityState, zone: string, level: number): number =>
  state.lots.filter((lot) => lot.zone === zone && lot.status === 'active' && lot.level >= level).length;

/** Roughly in the order a growing town meets them. Any can be met early. */
export const GOALS: readonly Goal[] = [
  people(120, 'A growing village', 800),
  cover('fire', 'Fire cover for 80% of residents', 80, 600),
  people(300, 'A small town', 1000),
  { id: 'parks', title: 'Open 5 parks', reward: 600, progress: (state) => [finished(state, 'park', 1), 5] },
  cover('police', 'Police cover for 80% of residents', 80, 1000),
  cover('hospital', 'Hospital cover for 80% of residents', 80, 1500),
  people(1000, 'A town', 2500),
  {
    id: 'plants',
    title: 'Your own power, water and refuse plants',
    reward: 3000,
    progress: (state) => [UTILITIES.filter((utility) => ownSupply(state, utility) > 0).length, 3],
  },
  {
    id: 'work',
    title: 'Industry employing 500 people',
    reward: 2000,
    progress: ({ jobs }) => [jobs.industrial, 500],
  },
  {
    id: 'rebuild',
    title: 'Rebuild 5 buildings after disasters',
    reward: 3000,
    progress: ({ tally }) => [tally.rebuilt, 5],
  },
  people(3000, 'A large town', 3000),
  {
    id: 'towers',
    title: 'A skyline of 5 towers',
    reward: 3000,
    progress: (state) => [finished(state, 'residential', 4) + finished(state, 'commercial', 4), 5],
  },
  {
    id: 'care',
    title: 'Every service within reach of 95% of 5,000 people',
    reward: 4000,
    progress: (state) =>
      state.population < 5000
        ? [0, 95]
        : [Math.min(...COVERS.map((service) => protectedBy(state, service))), 95],
  },
  people(10000, 'A city', 5000),
  {
    id: 'content',
    title: 'Fewer than 3 unmet needs in a city of 10,000',
    reward: 6000,
    progress: (state) => [
      state.population >= 10000 &&
      needsOf(surveyDistricts(state)).filter((need) => need.people > 300).length < 3
        ? 1
        : 0,
      1,
    ],
  },
  people(25000, 'A great city', 10000),
];

export const isMet = (goal: Goal, state: CityState): boolean => {
  const [have, want] = goal.progress(state);
  return have >= want;
};

/** The next few goals to aim for. */
export const openGoals = (state: CityState, count = 3): readonly Goal[] => {
  const met = new Set(state.goals);
  return GOALS.filter((goal) => !met.has(goal.id)).slice(0, count);
};

const CHECK_EVERY = 5;

/** Goals reached today. Only the next few are checked, so rewards arrive one step at a time. */
export const goalsReached = (state: CityState): readonly Goal[] =>
  state.day % CHECK_EVERY === 0 ? openGoals(state, 5).filter((goal) => isMet(goal, state)) : [];
