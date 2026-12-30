import { SAVE_KEY } from './config.ts';
import { deserialise, serialise } from './sim/save.ts';
import type { CityState } from './sim/types.ts';

/** What the player was looking at, so a city reopens exactly as it was left. */
export interface Session {
  readonly hour: number;
  readonly speed: number;
  readonly alwaysDay: boolean;
  readonly camera?: { readonly position: readonly number[]; readonly target: readonly number[] };
}

export interface SavedCity {
  readonly seed: number;
  readonly population: number;
  readonly day: number;
  readonly at: number;
}

export interface Loaded {
  readonly state: CityState;
  readonly session?: Session;
}

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export const MAX_CITIES = 5;
const INDEX_KEY = 'cities-v2';
const cityKey = (seed: number): string => `city-v2:${seed}`;

/** Keeps the most recent cities in the browser. Storage can be full or blocked, so nothing here throws. */
export const createSaves = (store: () => Store) => {
  const read = (key: string): string | null => {
    try {
      return store().getItem(key);
    } catch {
      return null;
    }
  };
  const write = (key: string, value: string): boolean => {
    try {
      store().setItem(key, value);
      return true;
    } catch {
      return false;
    }
  };
  const remove = (key: string): void => {
    try {
      store().removeItem(key);
    } catch {
      // Nothing to remove if storage is blocked.
    }
  };

  /** Saved cities, most recent first. */
  const list = (): readonly SavedCity[] => {
    try {
      const cities: unknown = JSON.parse(read(INDEX_KEY) ?? '[]');
      return Array.isArray(cities) ? cities.filter((city) => typeof city?.seed === 'number') : [];
    } catch {
      return [];
    }
  };

  const load = (seed: number): Loaded | undefined => {
    const text = read(cityKey(seed));
    if (!text) return undefined;
    try {
      const { state, session } = JSON.parse(text) as { state?: string; session?: Session };
      const city = deserialise(state ?? null);
      return city?.seed === seed ? { state: city, ...(session ? { session } : {}) } : undefined;
    } catch {
      return undefined;
    }
  };

  const save = (state: CityState, session: Session): boolean => {
    const entry = { seed: state.seed, population: state.population, day: state.day, at: Date.now() };
    const cities = [entry, ...list().filter((city) => city.seed !== state.seed)];
    for (const old of cities.slice(MAX_CITIES)) remove(cityKey(old.seed));
    const text = JSON.stringify({ state: serialise(state), session });
    return write(cityKey(state.seed), text) && write(INDEX_KEY, JSON.stringify(cities.slice(0, MAX_CITIES)));
  };

  /** Deletes a city, so that its seed can start again. */
  const forget = (seed: number): void => {
    write(INDEX_KEY, JSON.stringify(list().filter((city) => city.seed !== seed)));
    remove(cityKey(seed));
  };

  /** Moves the single save used by the first version into the list. */
  const migrate = (): void => {
    const old = deserialise(read(SAVE_KEY));
    if (old && !load(old.seed)) {
      if (!save(old, { hour: 10, speed: 1, alwaysDay: false })) return;
    }
    remove(SAVE_KEY);
  };

  return { list, load, save, forget, migrate };
};
