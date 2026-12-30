import { APP_NAME, GRID } from '../config.ts';
import { DISASTER_NAMES, DISASTERS } from '../sim/disasters.ts';
import { ERA_NAMES, eraHint, isWilderness } from '../sim/eras.ts';
import { budgetOf, cityScale, dailyBalance, economyAt, LOANS, MAX_LOANS } from '../sim/finance.ts';
import { PROOFING, RATIONING, unprotected } from '../sim/grid.ts';
import { TEST_SEED } from '../sim/landscape.ts';
import {
  crimeScenes,
  emptyHomes,
  homelessIn,
  jobless,
  STREET_WORDS,
  shutShops,
  streetLevel,
} from '../sim/streets.ts';
import type { CityState, DisasterKind, WeatherKind } from '../sim/types.ts';
import { peopleInTheCold, peopleInTheDark, suppliesOf, UTILITIES, type Utility } from '../sim/utilities.ts';
import { isExtreme, monthOf, temperatureAt, WEATHER_NAMES } from '../sim/weather.ts';
import type { SavedCity } from '../storage.ts';
import { amountOf, type Description } from './describe.ts';
import { LAYER_GROUPS, type LayerId, layerName, type Reading } from './layers.ts';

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
export const dateText = (day: number): string => `${MONTHS[monthOf(day)]}, year ${Math.floor(day / 360) + 1}`;

/** A power cut, when nothing worse is happening. */
const blackout = (state: CityState) => {
  const dark = state.lots.find((lot) => lot.dark);
  const cold = peopleInTheCold(state);
  const text = [
    state.blackout !== undefined
      ? 'The grid is down'
      : state.strain > 0.5
        ? 'Grid close to collapse'
        : 'Power cuts',
    `${peopleInTheDark(state).toLocaleString('en-GB')} people without power`,
    ...(cold > 0 ? [`${cold.toLocaleString('en-GB')} without heating`] : []),
  ].join(' · ');
  return dark && { text, x: dark.x + 1, z: dark.z + 1 };
};

/** A one-line summary of any emergency, and where to look. */
export const alertFor = (
  state: CityState,
): { readonly text: string; readonly x: number; readonly z: number } | undefined => {
  const { disaster, lots, units, weather, blazes, broken } = state;
  const fires = lots.filter((lot) => lot.status === 'burning');
  const ruins = lots.filter((lot) => lot.status === 'ruined');
  const trapped = ruins.reduce((sum, lot) => sum + (lot.trapped ?? 0), 0);
  const lot = fires[0] ?? ruins[0];
  const gap = broken[0] && { x: broken[0].cell % GRID, z: Math.floor(broken[0].cell / GRID) };
  const spot = disaster ?? weather.funnel ?? (lot ? { x: lot.x + 1, z: lot.z + 1 } : gap);
  if (!spot) return blackout(state);
  const title = disaster
    ? `${disaster.magnitude ? `Magnitude ${disaster.magnitude} ` : ''}${disaster.magnitude ? DISASTER_NAMES[disaster.kind].toLowerCase() : DISASTER_NAMES[disaster.kind]}`
    : weather.funnel
      ? 'Tornado'
      : fires.length
        ? 'Fire'
        : 'Recovery';
  const parts = [
    blazes.length ? `${(blazes.length * 9).toLocaleString('en-GB')} tiles of woodland alight` : '',
    fires.length ? `${fires.length} on fire` : '',
    ruins.length ? `${ruins.length} wrecked` : '',
    broken.length ? `${broken.length} road${broken.length === 1 ? '' : 's'} cut` : '',
    trapped ? `${trapped} to rescue` : '',
    units.length ? `${units.length} crew${units.length === 1 ? '' : 's'} out` : '',
  ].filter(Boolean);
  return { text: [title, ...parts].join(' · '), x: spot.x, z: spot.z };
};

/** Run by the automatic mayor, or a bare town centre for the player to build out. */
export type Start = 'watch' | 'build';

export interface HudActions {
  readonly setSpeed: (speed: number) => void;
  readonly setWeather: (kind: WeatherKind) => void;
  readonly setAlwaysDay: (on: boolean) => void;
  readonly startDisaster: (kind: DisasterKind) => void;
  readonly setDisasters: (on: boolean) => void;
  readonly newCity: (start: Start, testMap: boolean) => void;
  readonly setAutoMayor: (on: boolean) => void;
  readonly undo: () => void;
  readonly setTax: (rate: number) => void;
  readonly setCare: (percent: number) => void;
  readonly takeLoan: (amount: number) => void;
  readonly invite: () => void;
  readonly setRationing: (level: 0 | 1 | 2) => void;
  readonly weatherproof: () => void;
  readonly repayLoan: (id: number) => void;
  /** The building panel was opened or closed. */
  readonly building: (open: boolean) => void;
  readonly openCity: (seed: number) => void;
  readonly goTo: (x: number, z: number) => void;
  readonly zoom: (factor: number) => void;
  readonly showLayer: (id: LayerId | undefined) => void;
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

const careNote = (care: number): string =>
  care < 50
    ? 'Deep cuts. Rubbish, homelessness and crime will build up.'
    : care < 100
      ? 'Savings that will show on the streets in time.'
      : care > 100
        ? 'Extra cleaning, shelter places and patrols.'
        : 'Cleaning, shelters and neighbourhood policing.';

const economyText = (state: CityState): string => {
  const change = Math.round((economyAt(state) - 1) * 100);
  if (cityScale(state.population) < 0.05)
    return 'The economy is steady. Bigger cities have good years and bad.';
  if (Math.abs(change) < 3) return 'The economy is steady.';
  return change > 0
    ? `A good year: tax income is up ${change}%.`
    : `A bad year: tax income is down ${-change}%.`;
};

const UTILITY_NAMES: Readonly<Record<Utility, string>> = {
  power: 'Power',
  water: 'Water',
  refuse: 'Bin collections',
};
const supplyRows = (state: CityState): readonly (readonly [string, string])[] => [
  ...UTILITIES.map((utility): readonly [string, string] => {
    const { need, own, region, short } = suppliesOf(state)[utility];
    const needed = amountOf(utility, need).replace(/ \D+$/, '');
    const verdict =
      short > 0 ? `, ${Math.ceil(short * 100)}% short` : own + region < need ? ', buying in' : '';
    return [UTILITY_NAMES[utility], `${needed} of ${amountOf(utility, own + region)}${verdict}`];
  }),
  ['Grid strain', state.blackout === undefined ? `${Math.round(state.strain * 100)}%` : 'Collapsed'],
  ...(state.lots.some((lot) => lot.outage)
    ? [['Plants out of action', String(state.lots.filter((lot) => lot.outage).length)] as const]
    : []),
];
/** The worst of the three, in a word or two. */
const supplyWord = (state: CityState): { readonly text: string; readonly isShort: boolean } => {
  if (state.blackout !== undefined) return { text: 'Grid down', isShort: true };
  const supplies = suppliesOf(state);
  const short = UTILITIES.filter((utility) => supplies[utility].short > 0);
  if (short.length > 0)
    return {
      text: `Short of ${short.map((u) => (u === 'refuse' ? 'bin lorries' : u)).join(', ')}`,
      isShort: true,
    };
  return {
    text: UTILITIES.some((utility) => supplies[utility].bought > 0) ? 'Buying in' : 'Enough',
    isShort: false,
  };
};

const streetRows = (state: CityState): readonly (readonly [string, string])[] => {
  const incidents = crimeScenes(state).length;
  return [
    ['Condition', STREET_WORDS[streetLevel(state.neglect)] ?? ''],
    ['Sleeping rough', homelessIn(state).toLocaleString('en-GB')],
    ['Out of work', `${Math.round(jobless(state) * 100)}%`],
    ['Businesses shut', shutShops(state).toLocaleString('en-GB')],
    ['Homes left empty', emptyHomes(state).toLocaleString('en-GB')],
    ['Crimes being attended', String(incidents)],
  ];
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
  const violent = ['freeze', 'heatwave', 'drought', 'tornado', 'flood'];
  for (const [kind, label] of Object.entries(WEATHER_NAMES))
    if (!violent.includes(kind)) weather.append(new Option(label, kind));
  weather.addEventListener('change', () => {
    if (weather.value) actions.setWeather(weather.value as WeatherKind);
    weather.value = '';
    weather.blur();
  });
  const layer = element<HTMLSelectElement>('layer');
  layer.append(
    ...LAYER_GROUPS.map(({ label, layers }) => {
      const group = document.createElement('optgroup');
      group.label = label;
      group.append(...layers.map(([id, name]) => new Option(name, id)));
      return group;
    }),
  );
  layer.addEventListener('change', () => {
    actions.showLayer((layer.value || undefined) as LayerId | undefined);
    layer.blur();
  });
  element('legend-close').addEventListener('click', () => actions.showLayer(undefined));
  const legend = element('legend');
  /** Shows what the colours on the map mean, or puts the legend away. */
  const showLegend = (id: LayerId | undefined, reading?: Reading): void => {
    layer.value = id ?? '';
    legend.hidden = !id;
    if (!id || !reading) return;
    element('legend-title').textContent = layerName(id);
    if (element('legend-summary').textContent !== reading.summary)
      element('legend-summary').textContent = reading.summary;
    if (legend.dataset.layer === id) return;
    legend.dataset.layer = id;
    element('legend-keys').replaceChildren(
      ...reading.keys.map(({ label, colour }) => {
        const item = document.createElement('li');
        const swatch = document.createElement('i');
        swatch.style.background = `#${colour.toString(16).padStart(6, '0')}`;
        item.append(swatch, label);
        return item;
      }),
    );
  };

  const disaster = element<HTMLSelectElement>('disaster');
  for (const [kind, label] of DISASTERS.map((id) => [id, DISASTER_NAMES[id]] as const))
    disaster.append(new Option(label, kind));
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

  const dialog = element<HTMLDialogElement>('start');
  let full = false;
  const testMap = element('test-map') as HTMLInputElement;
  const askStart = (first: boolean): void => {
    element('start-cancel').hidden = first;
    element('start-kept').hidden = first;
    element('start-warning').hidden = first || !full;
    testMap.checked = false;
    dialog.showModal();
  };
  element('new-city').addEventListener('click', () => askStart(false));
  element('start-cancel').addEventListener('click', () => dialog.close());
  dialog.addEventListener('cancel', () => {
    if (element('start-cancel').hidden) actions.newCity('watch', false);
  });
  for (const start of ['build', 'watch'] as const)
    element(`start-${start}`).addEventListener('click', () => {
      dialog.close();
      actions.newCity(start, testMap.checked);
    });

  const panel = element('build');
  const toggle = element('build-toggle');
  const showBuild = (open: boolean): void => {
    panel.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
  };
  toggle.addEventListener('click', () => {
    showBuild(Boolean(panel.hidden));
    actions.building(!panel.hidden);
  });
  const mayor = element<HTMLInputElement>('auto-mayor');
  mayor.addEventListener('change', () => actions.setAutoMayor(mayor.checked));
  const undo = element<HTMLButtonElement>('undo');
  undo.addEventListener('click', actions.undo);
  const hint = element('hint');
  const showHint = (text: string, isProblem = false): void => {
    hint.hidden = text === '';
    element('news').hidden = text !== '';
    if (hint.textContent !== text) hint.textContent = text;
    hint.classList.toggle('problem', isProblem);
  };

  const invite = element('invite');
  invite.addEventListener('click', actions.invite);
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
    const balance = Math.round(dailyBalance(state));
    element('balance').textContent =
      `${balance < 0 ? '−' : '+'}£${Math.abs(balance).toLocaleString('en-GB')} /day`;
    element('balance').classList.toggle('loss', balance < 0);
    mayor.checked = state.autoMayor;
    element('sky').textContent = `${WEATHER_NAMES[state.weather.kind]}, ${temperatureAt(state)}°C`.replace(
      '-',
      '−',
    );
    element('sky').classList.toggle('loss', isExtreme(state.weather.kind));
    element('era').textContent = ERA_NAMES[state.era];
    element('era-hint').textContent = eraHint(state);
    invite.hidden = !isWilderness(state);
    document.body.dataset.era = state.era;
    element('news').textContent = state.news[0]
      ? `${dateText(state.news[0].day)}: ${state.news[0].text}`
      : 'A new borough is founded.';
    const level = streetLevel(state.neglect);
    element('streets').textContent = state.population === 0 ? 'Empty' : (STREET_WORDS[level] ?? '');
    element('streets').classList.toggle('loss', level >= 2);
    const supply = supplyWord(state);
    element('supply').textContent = supply.text;
    element('supply').classList.toggle('loss', supply.isShort);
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
  const showLot = (lot: Description | undefined, at?: { readonly x: number; readonly y: number }): void => {
    card.hidden = !lot;
    if (!lot) return;
    element('lot-title').textContent = lot.title;
    element('lot-place').textContent = lot.place;
    element('lot-rows').replaceChildren(
      ...lot.rows.map(({ label, value, tone }) => {
        const row = document.createElement('div');
        const name = document.createElement('dt');
        const detail = document.createElement('dd');
        name.textContent = label;
        detail.textContent = value;
        if (tone) detail.className = tone;
        row.append(name, detail);
        return row;
      }),
    );
    element('lot-why').textContent = lot.why.join(' ');
    element('lot-why').hidden = lot.why.length === 0;
    // Beside the pointer, or in the corner after a tap.
    card.classList.toggle('floating', Boolean(at));
    if (!at) {
      card.style.removeProperty('translate');
      return;
    }
    const room = card.parentElement?.getBoundingClientRect();
    if (!room) return;
    const [w, h] = [card.offsetWidth, card.offsetHeight];
    const x = at.x + 18 + w > room.width ? at.x - w - 18 : at.x + 18;
    const y = Math.max(8, Math.min(at.y + 14, room.height - h - 8));
    card.style.translate = `${Math.max(8, x)}px ${y}px`;
  };

  interface GoalView {
    readonly title: string;
    readonly reward: number;
    readonly progress: readonly [number, number];
  }
  const goalList = element('goals');
  const showGoals = (goals: readonly GoalView[]): void => {
    const key = goals.map((goal) => `${goal.title}${goal.progress[0]}`).join('|');
    if (goalList.dataset.key === key) return;
    goalList.dataset.key = key;
    element('goals-panel').hidden = goals.length === 0;
    goalList.replaceChildren(
      ...goals.map(({ title, reward, progress: [have, want] }) => {
        const item = document.createElement('li');
        const name = document.createElement('span');
        const prize = document.createElement('small');
        const bar = document.createElement('progress');
        name.textContent = title;
        prize.textContent = `£${reward.toLocaleString('en-GB')}`;
        bar.max = want;
        bar.value = Math.max(0, Math.min(have, want));
        bar.title = `${Math.max(0, Math.round(have)).toLocaleString('en-GB')} of ${want.toLocaleString('en-GB')}`;
        bar.setAttribute('aria-label', title);
        item.append(name, prize, bar);
        return item;
      }),
    );
  };

  const rationing = element<HTMLSelectElement>('rationing');
  for (const [level, label] of RATIONING.entries()) rationing.append(new Option(label, String(level)));
  rationing.addEventListener('change', () => {
    actions.setRationing(Number(rationing.value) as 0 | 1 | 2);
    rationing.blur();
  });
  const proof = element<HTMLButtonElement>('weatherproof');
  proof.addEventListener('click', actions.weatherproof);
  const report = element('report');
  const reportToggle = element('report-toggle');
  const showReport = (open: boolean): void => {
    report.hidden = !open;
    reportToggle.setAttribute('aria-expanded', String(open));
  };
  reportToggle.addEventListener('click', () => showReport(Boolean(report.hidden)));
  element('report-close').addEventListener('click', () => showReport(false));

  const finances = element('finances');
  const financesToggle = element('finances-toggle');
  const showFinances = (open: boolean): void => {
    finances.hidden = !open;
    financesToggle.setAttribute('aria-expanded', String(open));
    if (open) showReport(false);
  };
  financesToggle.addEventListener('click', () => showFinances(Boolean(finances.hidden)));
  reportToggle.addEventListener('click', () => showFinances(false));
  element('finances-close').addEventListener('click', () => showFinances(false));
  const tax = element<HTMLInputElement>('tax');
  tax.addEventListener('input', () => actions.setTax(Number(tax.value)));
  const care = element<HTMLInputElement>('care');
  care.addEventListener('input', () => actions.setCare(Number(care.value)));
  const offers = LOANS.map(({ amount, from }) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.addEventListener('click', () => actions.takeLoan(amount));
    element('loan-offers').append(button);
    return { amount, from, button };
  });
  const pounds = (n: number): string => `£${Math.round(n).toLocaleString('en-GB')}`;
  let loansShown = '';
  const updateFinances = (state: CityState): void => {
    if (finances.hidden) return;
    const budget = budgetOf(state);
    if (document.activeElement !== tax || state.autoMayor) tax.value = String(state.taxRate);
    tax.disabled = state.autoMayor;
    element('tax-rate').textContent = `${state.taxRate}%`;
    element('tax-note').textContent = state.autoMayor
      ? 'Set by the automatic mayor.'
      : state.taxRate > 12
        ? 'Punishing. Homes and businesses will empty, and people will dodge what they can.'
        : state.taxRate > 10
          ? 'High taxes drive some people and businesses away.'
          : state.taxRate < 9
            ? 'Low taxes attract people and business.'
            : 'A fair rate.';
    if (document.activeElement !== care || state.autoMayor) care.value = String(state.care);
    care.disabled = state.autoMayor;
    element('care-level').textContent = `${state.care}%`;
    element('care-note').textContent = careNote(state.care);
    element('economy').textContent = economyText(state);
    const lines: readonly (readonly [string, number])[] = [
      ['Taxes', budget.tax],
      ['Power, water and refuse bills', budget.bills],
      ['Government grant', budget.grant],
      ['Schools and services', -budget.people],
      ['Street services', -budget.streets],
      ['Emergency stations', -budget.stations],
      ['Power, water and refuse plants', -budget.utilities],
      ['Bought in from the region', -budget.bought],
      ['Roads', -budget.roads],
      ['Parks', -budget.parks],
      ['Disaster repairs', -budget.repairs],
      ['Loan payments', -budget.loans],
      ['Pay claims and pet projects', -budget.claims],
    ];
    element('budget').replaceChildren(
      ...[...lines.filter(([, amount]) => Math.abs(amount) >= 0.5), ['Each day', budget.total] as const].map(
        ([label, amount]) => {
          const row = document.createElement('div');
          const name = document.createElement('dt');
          const value = document.createElement('dd');
          name.textContent = label;
          value.textContent = `${amount < 0 ? '−' : '+'}${pounds(Math.abs(amount))}`;
          row.append(name, value);
          return row;
        },
      ),
    );
    for (const { amount, from, button } of offers) {
      const locked = state.peak < from;
      button.disabled = locked || state.loans.length >= MAX_LOANS;
      const label = locked
        ? `${pounds(amount)} at ${from.toLocaleString('en-GB')} people`
        : `Borrow ${pounds(amount)}`;
      if (button.textContent !== label) button.textContent = label;
    }
    const key = state.loans.map(({ id, owed }) => `${id}:${Math.ceil(owed)}:${state.funds >= owed}`).join();
    if (key === loansShown) return;
    loansShown = key;
    element('loans').replaceChildren(
      ...state.loans.map(({ id, owed }) => {
        const item = document.createElement('li');
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = `Pay off ${pounds(Math.ceil(owed))}`;
        button.disabled = state.funds < owed;
        button.addEventListener('click', () => actions.repayLoan(id));
        item.append(button);
        return item;
      }),
    );
  };

  interface Entry {
    readonly text: string;
    readonly x: number;
    readonly z: number;
  }
  const fill = (id: string, entries: readonly Entry[], none: string): void => {
    const target = element(id);
    const key = entries.map((entry) => entry.text).join('|') || none;
    if (target.dataset.key === key) return;
    target.dataset.key = key;
    const items = entries.map(({ text, x, z }) => {
      const item = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = text;
      button.addEventListener('click', () => actions.goTo(x, z));
      item.append(button);
      return item;
    });
    if (items.length === 0) {
      const item = document.createElement('li');
      item.textContent = none;
      items.push(item);
    }
    target.replaceChildren(...items);
  };
  const tabulate = (id: string, rows: readonly (readonly [string, string])[]): void =>
    element(id).replaceChildren(
      ...rows.map(([label, value]) => {
        const row = document.createElement('div');
        const name = document.createElement('dt');
        const detail = document.createElement('dd');
        name.textContent = label;
        detail.textContent = value;
        row.append(name, detail);
        return row;
      }),
    );
  /** What people need, and what has just been built because of it. */
  const updateReport = (state: CityState, needs: readonly Entry[], plans: readonly Entry[]): void => {
    tabulate('supplies', supplyRows(state));
    if (document.activeElement !== rationing || state.autoMayor) rationing.value = String(state.rationing);
    rationing.disabled = state.autoMayor;
    const open = unprotected(state.lots).length;
    const chosen = Math.min(open, Math.max(1, Math.floor(state.funds / PROOFING)));
    proof.hidden = open === 0;
    proof.disabled = state.funds < PROOFING;
    const offer = `Weatherproof ${chosen === open ? 'all' : `${chosen} of`} ${open} plants: £${(chosen * PROOFING).toLocaleString('en-GB')}`;
    if (proof.textContent !== offer) proof.textContent = offer;
    tabulate('street-life', streetRows(state));
    fill('needs', needs, 'Nobody is going short at the moment.');
    fill('plans', plans, 'Nothing planned recently. Turn on the automatic mayor, or build it yourself.');
  };
  const isReportOpen = (): boolean => !report.hidden;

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
        const name = city.seed === TEST_SEED ? 'Test map' : `City ${city.seed}`;
        const label = `${name} · ${city.population.toLocaleString('en-GB')}`;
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
  const setUndo = (available: boolean): void => {
    undo.disabled = !available;
  };
  return {
    askStart,
    showBuild,
    showHint,
    showLegend,
    setUndo,
    update,
    showSaves,
    showAlwaysDay,
    showSpeed,
    showLot,
    showGoals,
    updateFinances,
    updateReport,
    isReportOpen,
    progress,
    ready,
    fail,
  };
};
