import { catchesFire, harmTo, ignite } from './disasters.ts';
import { CAPACITY, MAX_LEVEL, valueNeeded } from './economy.ts';
import { decayOf, greening, isEnding, LAUNCH_SITE_DAYS } from './eras.ts';
import { hasRoad } from './lots.ts';
import { appeal } from './needs.ts';
import { clamp, hash } from './random.ts';
import { crewsAt } from './response.ts';
import { occupancyToday } from './streets.ts';
import type { Cause, CityState, Lot } from './types.ts';
import { suppliesOf } from './utilities.ts';
import { damageTo } from './weather.ts';
import { dampness } from './wildfire.ts';

const SETTLED_DAYS = 120;
/** After this long a building may be replaced by a newer one of the same size. */
const DATED_DAYS = 900;
/** Rubble is cleared by hand this slowly when no diggers come. */
const CLEARING_DAYS = 160;

const startBuilding = (lot: Lot, level: number, state: CityState, work?: Lot['work']): Lot => {
  const {
    cause: _,
    heat: __,
    damage: ___,
    trapped: ____,
    work: _____,
    shut: ______,
    dark: _______,
    outage: ________,
    ...rest
  } = lot;
  return {
    ...rest,
    level,
    status: 'building',
    progress: 0,
    since: state.day,
    variant: hash(state.seed, state.day, lot.id, 401),
    ...(work ? { work } : {}),
  };
};

/** Everyone has gone. The building stands empty until it falls. */
const abandon = (state: CityState, lot: Lot): Lot => {
  const {
    cause: _,
    heat: __,
    damage: ___,
    trapped: ____,
    shut: _____,
    dark: ______,
    outage: _______,
    ...rest
  } = lot;
  return { ...rest, status: 'abandoned', progress: lot.status === 'ruined' ? 0.6 : 0, since: state.day };
};

const wreck = (state: CityState, lot: Lot, cause: Cause): Lot => {
  const { heat: _, damage: __, outage: ___, ...rest } = lot;
  const people = lot.status === 'building' ? 0 : (CAPACITY[lot.zone][lot.level] ?? 0);
  const trapped = Math.ceil(people * (0.02 + hash(state.seed, state.day, lot.id, 403) * 0.06));
  return { ...rest, status: 'ruined', progress: 0, since: state.day, cause, trapped };
};

const wantedBy = (state: CityState, lot: Lot): number =>
  lot.zone === 'park' || lot.zone === 'service' ? 1 : state.demand[lot.zone];

const burn = (state: CityState, lot: Lot): Lot => {
  // Hydrants run low when the water works cannot keep up.
  const pressure = 1 - suppliesOf(state).water.short * 0.7;
  const water =
    crewsAt(state.units, lot, 'engine') * 0.15 * pressure + crewsAt(state.units, lot, 'helicopter') * 0.2;
  const heat = clamp((lot.heat ?? 0) + 0.045 * dampness(state) - 0.02 * (1 - dampness(state)) - water, 0, 1);
  const damage = (lot.damage ?? 0) + heat * 0.032;
  if (damage >= 1) return wreck(state, lot, lot.cause ?? 'fire');
  if (heat > 0) return { ...lot, heat, damage };
  const { heat: _, damage: __, cause: ___, ...rest } = lot;
  // A half-built site still has to be finished.
  return { ...rest, status: lot.progress < 1 ? 'building' : 'active', since: state.day };
};

const clear = (state: CityState, lot: Lot): Lot => {
  const rescuers = crewsAt(state.units, lot, 'ambulance') + crewsAt(state.units, lot, 'truck');
  const trapped = Math.max(0, (lot.trapped ?? 0) - Math.ceil(rescuers * (1 + (lot.trapped ?? 0) * 0.12)));
  const diggers = crewsAt(state.units, lot, 'digger');
  const progress = lot.progress + 1 / CLEARING_DAYS + (trapped === 0 ? diggers * 0.13 : 0);
  return progress >= 1
    ? startBuilding(lot, Math.max(1, lot.level), state, 'rebuilt')
    : { ...lot, trapped, progress };
};

/** Moves one lot on by a day: building, upgrading, burning, being wrecked or being cleared. */
export const growLot = (
  state: CityState,
  lot: Lot,
  burning: readonly Lot[],
  /** Roads that can be driven on. */
  roads: ReadonlySet<number>,
  /** Cells the ground opened under today. */
  opening: ReadonlySet<number>,
  /** Lots emptied by today's rocket. */
  leaving: ReadonlySet<number>,
): Lot => {
  if (lot.status === 'abandoned')
    return state.era === 'wild' ? { ...lot, progress: lot.progress + decayOf(state, lot) } : lot;
  if (leaving.has(lot.id)) return abandon(state, lot);
  const weather = damageTo(state, lot);
  if (weather && weather !== 'fire') return wreck(state, lot, weather);
  const harm = harmTo(state, lot, opening);
  if (harm?.wrecked) return wreck(state, lot, harm.cause);
  if (harm) return ignite(state, lot, harm.cause, 0.55);
  if (weather === 'fire' && lot.status === 'active') return ignite(state, lot, 'fire', 0.4);
  if (catchesFire(state, lot, burning)) return ignite(state, lot, 'fire');

  const roll = hash(state.seed, state.day, lot.id, 402);
  switch (lot.status) {
    case 'burning':
      return burn(state, lot);
    case 'ruined':
      return isEnding(state) && (lot.trapped ?? 0) === 0 ? abandon(state, lot) : clear(state, lot);
    case 'empty':
      if (isEnding(state)) return lot;
      return roll < wantedBy(state, lot) * 0.05 && hasRoad(roads, lot) ? startBuilding(lot, 1, state) : lot;
    case 'building': {
      const progress = lot.progress + 1 / (lot.service === 'launch' ? LAUNCH_SITE_DAYS : 14 + lot.level * 12);
      return progress >= 1
        ? { ...lot, status: 'active', progress: 1, since: state.day }
        : { ...lot, progress };
    }
    case 'active': {
      if (isEnding(state)) return lot;
      const cleaner = greening(state, lot);
      // Power stations change over without going dark.
      if (
        lot.service === 'power' &&
        !lot.green &&
        cleaner > 0 &&
        hash(state.seed, state.day, lot.id, 404) < cleaner
      )
        return { ...lot, green: true, work: 'greened', since: state.day };
      if (lot.zone !== 'service' && cleaner > 0 && hash(state.seed, state.day, lot.id, 404) < cleaner)
        return { ...startBuilding(lot, lot.level, state, 'greened'), green: true };
      const trading = occupancyToday(state, lot);
      if (trading !== lot || lot.shut) return trading;
      const next = lot.level + 1;
      const settled = state.day - lot.since > SETTLED_DAYS;
      const dated = state.day - lot.since > DATED_DAYS && lot.zone !== 'park' && lot.zone !== 'service';
      if (dated && roll > 0.9994) return startBuilding(lot, lot.level, state, 'renewed');
      if (
        !settled ||
        next > MAX_LEVEL[lot.zone] ||
        roll > 0.007 * wantedBy(state, lot) ||
        !hasRoad(roads, lot)
      )
        return lot;
      return appeal(state, lot) >= valueNeeded(lot.zone, next)
        ? startBuilding(lot, next, state, 'upgraded')
        : lot;
    }
  }
};
