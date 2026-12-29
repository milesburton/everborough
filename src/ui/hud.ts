import { APP_NAME } from '../config.ts';
import { DISASTER_NAMES } from '../sim/disasters.ts';
import { capacity } from '../sim/economy.ts';
import { SERVICE_NAMES } from '../sim/response.ts';
import type { CityState, DisasterKind, Lot, WeatherKind, Zone } from '../sim/types.ts';
import { monthOf, WEATHER_NAMES } from '../sim/weather.ts';
import type { SavedCity } from '../storage.ts';

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
const ZONES: Readonly<Record<Zone, string>> = {
  residential: 'Homes',
  commercial: 'Shops and offices',
  industrial: 'Industry',
  park: 'Park',
  service: 'Public service',
};
const CAUSES = {
  fire: 'Destroyed by fire',
  tornado: 'Destroyed by a tornado',
  flood: 'Destroyed by flooding',
  earthquake: 'Destroyed by an earthquake',
  meteor: 'Destroyed by a meteor',
  saucer: 'Destroyed by aliens',
} as const;

export const dateText = (day: number): string => `${MONTHS[monthOf(day)]}, year ${Math.floor(day / 360) + 1}`;

export const lotText = (lot: Lot): readonly [string, string] => {
  const homes = lot.zone === 'residential';
  const name = lot.service ? SERVICE_NAMES[lot.service] : ZONES[lot.zone];
  switch (lot.status) {
    case 'empty':
      return [name, 'Vacant plot'];
    case 'building':
      return [name, `Under construction, ${Math.floor(lot.progress * 100)}%`];
    case 'ruined':
      return [
        name,
        `${lot.cause ? CAUSES[lot.cause] : 'Destroyed'}. ${lot.trapped ? `${lot.trapped} to rescue` : `Clearing, ${Math.floor(lot.progress * 100)}%`}`,
      ];
    case 'burning':
      return [name, `On fire, ${Math.floor((lot.damage ?? 0) * 100)}% damaged`];
    case 'active':
      return [
        name,
        lot.service
          ? 'Ready to respond'
          : lot.zone === 'park'
            ? 'Raises nearby land value'
            : `Density ${lot.level} · ${capacity(lot)} ${homes ? 'residents' : 'jobs'}`,
      ];
  }
};

/** A one-line summary of any emergency, and where to look. */
export const alertFor = (
  state: CityState,
): { readonly text: string; readonly x: number; readonly z: number } | undefined => {
  const { disaster, lots, units, weather } = state;
  const fires = lots.filter((lot) => lot.status === 'burning');
  const ruins = lots.filter((lot) => lot.status === 'ruined');
  const trapped = ruins.reduce((sum, lot) => sum + (lot.trapped ?? 0), 0);
  const lot = fires[0] ?? ruins[0];
  const spot = disaster ?? weather.funnel ?? (lot ? { x: lot.x + 1, z: lot.z + 1 } : undefined);
  if (!spot) return undefined;
  const title = disaster
    ? DISASTER_NAMES[disaster.kind]
    : weather.funnel
      ? 'Tornado'
      : fires.length
        ? 'Fire'
        : 'Recovery';
  const parts = [
    fires.length ? `${fires.length} on fire` : '',
    ruins.length ? `${ruins.length} wrecked` : '',
    trapped ? `${trapped} to rescue` : '',
    units.length ? `${units.length} crew${units.length === 1 ? '' : 's'} out` : '',
  ].filter(Boolean);
  return { text: [title, ...parts].join(' · '), x: spot.x, z: spot.z };
};

export interface HudActions {
  readonly setSpeed: (speed: number) => void;
  readonly setWeather: (kind: WeatherKind) => void;
  readonly setAlwaysDay: (on: boolean) => void;
  readonly startDisaster: (kind: DisasterKind) => void;
  readonly setDisasters: (on: boolean) => void;
  readonly newCity: () => void;
  readonly openCity: (seed: number) => void;
  readonly goTo: (x: number, z: number) => void;
  readonly zoom: (factor: number) => void;
}

const SPEEDS = [
  [0, '❚❚', 'Pause'],
  [1, '▶', 'Normal speed'],
  [4, '▶▶', 'Fast'],
  [14, '▶▶▶', 'Very fast'],
] as const;

const element = <T extends HTMLElement>(id: string): T => {
  const found = document.getElementById(id);
  if (!found) throw new Error(`Missing #${id}`);
  return found as T;
};

export const createHud = (actions: HudActions) => {
  document.title = APP_NAME;
  element('name').textContent = APP_NAME;
  const built = new Date(__BUILD_DATE__);
  element('built').textContent =
    `Built ${built.toLocaleString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' })} · ${__BUILD_COMMIT__}`;

  const speeds = element('speeds');
  const buttons = SPEEDS.map(([speed, symbol, label]) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = symbol;
    button.title = label;
    button.setAttribute('aria-label', label);
    button.addEventListener('click', () => actions.setSpeed(speed));
    speeds.append(button);
    return { speed, button };
  });

  const weather = element<HTMLSelectElement>('weather');
  const violent = ['tornado', 'flood'];
  for (const [kind, label] of Object.entries(WEATHER_NAMES))
    if (!violent.includes(kind)) weather.append(new Option(label, kind));
  weather.addEventListener('change', () => {
    if (weather.value) actions.setWeather(weather.value as WeatherKind);
    weather.value = '';
    weather.blur();
  });
  const disaster = element<HTMLSelectElement>('disaster');
  for (const [kind, label] of Object.entries(DISASTER_NAMES)) disaster.append(new Option(label, kind));
  for (const kind of violent) disaster.append(new Option(WEATHER_NAMES[kind as WeatherKind], kind));
  disaster.addEventListener('change', () => {
    if (violent.includes(disaster.value)) actions.setWeather(disaster.value as WeatherKind);
    else if (disaster.value) actions.startDisaster(disaster.value as DisasterKind);
    disaster.value = '';
    disaster.blur();
  });
  const chance = element<HTMLInputElement>('disasters-on');
  chance.addEventListener('change', () => actions.setDisasters(chance.checked));
  const cities = element<HTMLSelectElement>('cities');
  cities.addEventListener('change', () => actions.openCity(Number(cities.value)));
  let alertSpot = { x: 0, z: 0 };
  element('alert-go').addEventListener('click', () => actions.goTo(alertSpot.x, alertSpot.z));
  const day = element<HTMLInputElement>('always-day');
  day.addEventListener('change', () => actions.setAlwaysDay(day.checked));
  element('zoom-in').addEventListener('click', () => actions.zoom(0.75));
  element('zoom-out').addEventListener('click', () => actions.zoom(1.33));

  const fresh = element<HTMLButtonElement>('new-city');
  let armed = 0;
  let full = false;
  fresh.addEventListener('click', () => {
    if (!full || Date.now() - armed < 4000) return actions.newCity();
    armed = Date.now();
    fresh.textContent = 'Replace oldest city?';
    setTimeout(() => {
      fresh.textContent = 'New city';
    }, 4000);
  });

  const card = element('lot');
  const bars = {
    residential: element('demand-r'),
    commercial: element('demand-c'),
    industrial: element('demand-i'),
  };

  const update = (state: CityState, hour: number): void => {
    element('date').textContent = dateText(state.day);
    element('clock').textContent =
      `${String(Math.floor(hour)).padStart(2, '0')}:${String(Math.floor((hour % 1) * 6) * 10).padStart(2, '0')}`;
    element('population').textContent = state.population.toLocaleString('en-GB');
    element('funds').textContent = `£${Math.round(state.funds).toLocaleString('en-GB')}`;
    element('sky').textContent = WEATHER_NAMES[state.weather.kind];
    element('news').textContent = state.news[0]
      ? `${dateText(state.news[0].day)}: ${state.news[0].text}`
      : 'A new borough is founded.';
    element('rescued').textContent = state.tally.rescued.toLocaleString('en-GB');
    element('rebuilt').textContent = state.tally.rebuilt.toLocaleString('en-GB');
    chance.checked = state.disasters;
    const alert = alertFor(state);
    element('alert').hidden = !alert;
    if (alert) {
      alertSpot = alert;
      element('alert-text').textContent = alert.text;
    }
    for (const [zone, bar] of Object.entries(bars)) {
      const demand = state.demand[zone as keyof typeof bars];
      bar.style.setProperty('--demand', String(Math.max(0.03, Math.abs(demand))));
      bar.classList.toggle('surplus', demand < 0);
    }
  };
  const showSpeed = (speed: number): void => {
    for (const entry of buttons) entry.button.setAttribute('aria-pressed', String(entry.speed === speed));
  };
  const showLot = (lot: Lot | undefined): void => {
    card.hidden = !lot;
    if (!lot) return;
    const [title, detail] = lotText(lot);
    element('lot-title').textContent = title;
    element('lot-detail').textContent = detail;
  };
  const progress = (done: number): void => {
    element('loading-bar').style.width = `${Math.round(done * 100)}%`;
  };
  const ready = (): void => element('loading').classList.add('done');
  const fail = (message: string): void => {
    element('loading-text').textContent = message;
  };
  const showSaves = (saved: readonly SavedCity[], current: number, ok: boolean, limit: number): void => {
    full = saved.length >= limit;
    cities.replaceChildren(
      ...saved.map((city) => {
        const label = `City ${city.seed} · ${city.population.toLocaleString('en-GB')}`;
        return new Option(label, String(city.seed), false, city.seed === current);
      }),
    );
    const time = new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
    element('saved').textContent = ok
      ? `Saved at ${time}`
      : 'Not saved: this browser is blocking storage or it is full';
  };
  const showAlwaysDay = (on: boolean): void => {
    day.checked = on;
  };
  return { update, showSaves, showAlwaysDay, showSpeed, showLot, progress, ready, fail };
};
