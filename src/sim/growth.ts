import { landValue, MAX_LEVEL, valueNeeded } from './economy.ts';
import { hash } from './random.ts';
import type { CityState, Lot } from './types.ts';
import { damageTo } from './weather.ts';

const CLEARING_DAYS = 45;
const SETTLED_DAYS = 120;
/** After this long a building may be replaced by a newer one of the same size. */
const DATED_DAYS = 900;

const startBuilding = (lot: Lot, level: number, state: CityState): Lot => {
  const { cause: _, ...rest } = lot;
  return {
    ...rest,
    level,
    status: 'building',
    progress: 0,
    since: state.day,
    variant: hash(state.seed, state.day, lot.id, 401),
  };
};

const wantedBy = (state: CityState, lot: Lot): number => (lot.zone === 'park' ? 1 : state.demand[lot.zone]);

/** Moves one lot on by a day: clearing, building, upgrading or being wrecked. */
export const growLot = (state: CityState, lot: Lot): Lot => {
  const cause = damageTo(state, lot);
  if (cause) return { ...lot, status: 'ruined', progress: 0, since: state.day, cause };

  const roll = hash(state.seed, state.day, lot.id, 402);
  switch (lot.status) {
    case 'ruined':
      return state.day - lot.since < CLEARING_DAYS
        ? lot
        : { ...lot, status: 'empty', level: 0, since: state.day };
    case 'empty':
      return roll < wantedBy(state, lot) * 0.05 ? startBuilding(lot, 1, state) : lot;
    case 'building': {
      const progress = lot.progress + 1 / (14 + lot.level * 12);
      return progress >= 1
        ? { ...lot, status: 'active', progress: 1, since: state.day }
        : { ...lot, progress };
    }
    case 'active': {
      const next = lot.level + 1;
      const settled = state.day - lot.since > SETTLED_DAYS;
      const dated = state.day - lot.since > DATED_DAYS && lot.zone !== 'park';
      if (dated && roll > 0.9994) return startBuilding(lot, lot.level, state);
      if (!settled || next > MAX_LEVEL[lot.zone] || roll > 0.007 * wantedBy(state, lot)) return lot;
      return landValue(state.seed, lot, state.lots, state.population) >= valueNeeded(lot.zone, next)
        ? startBuilding(lot, next, state)
        : lot;
    }
  }
};
