import { APP_NAME } from '../config.ts';
import { capacity } from '../sim/economy.ts';
import type { CityState, Lot, WeatherKind, Zone } from '../sim/types.ts';
import { monthOf, WEATHER_NAMES } from '../sim/weather.ts';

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
};
const CAUSES = {
  fire: 'Destroyed by fire',
  tornado: 'Destroyed by a tornado',
  flood: 'Destroyed by flooding',
} as const;

export const dateText = (day: number): string => `${MONTHS[monthOf(day)]}, year ${Math.floor(day / 360) + 1}`;

export const lotText = (lot: Lot): readonly [string, string] => {
  const homes = lot.zone === 'residential';
  switch (lot.status) {
    case 'empty':
      return [ZONES[lot.zone], 'Vacant plot'];
    case 'building':
      return [ZONES[lot.zone], `Under construction, ${Math.floor(lot.progress * 100)}%`];
    case 'ruined':
      return [ZONES[lot.zone], lot.cause ? CAUSES[lot.cause] : 'Destroyed'];
    case 'active':
      return [
        ZONES[lot.zone],
        lot.zone === 'park'
          ? 'Raises nearby land value'
          : `Density ${lot.level} · ${capacity(lot)} ${homes ? 'residents' : 'jobs'}`,
      ];
  }
};

export interface HudActions {
  readonly setSpeed: (speed: number) => void;
  readonly setWeather: (kind: WeatherKind) => void;
  readonly setAlwaysDay: (on: boolean) => void;
  readonly newCity: () => void;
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
  for (const [kind, label] of Object.entries(WEATHER_NAMES)) weather.append(new Option(label, kind));
  weather.addEventListener('change', () => {
    if (weather.value) actions.setWeather(weather.value as WeatherKind);
    weather.value = '';
    weather.blur();
  });
  const day = element<HTMLInputElement>('always-day');
  day.addEventListener('change', () => actions.setAlwaysDay(day.checked));
  element('zoom-in').addEventListener('click', () => actions.zoom(0.75));
  element('zoom-out').addEventListener('click', () => actions.zoom(1.33));

  const fresh = element<HTMLButtonElement>('new-city');
  let armed = 0;
  fresh.addEventListener('click', () => {
    if (Date.now() - armed < 4000) return actions.newCity();
    armed = Date.now();
    fresh.textContent = 'Replace this city?';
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
  return { update, showSpeed, showLot, progress, ready, fail };
};
