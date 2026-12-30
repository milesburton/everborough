import { COST, serviceCost } from '../sim/economy.ts';
import { isUnlocked, lockedText, UNLOCKS } from '../sim/goals.ts';
import type { Tool } from '../sim/tools.ts';
import type { CityState, Service } from '../sim/types.ts';

interface Entry {
  /** A picture in public/icons. */
  readonly icon?: string;
  readonly label: string;
  readonly price?: number;
  readonly help: string;
  readonly tool?: Tool;
}

const zone = (
  icon: string,
  label: string,
  kind: 'residential' | 'commercial' | 'industrial' | 'park',
  help: string,
): Entry => ({
  icon,
  label,
  price: COST.lot,
  help,
  tool: { kind: 'zone', zone: kind },
});
const service = (icon: string, label: string, kind: Service, help: string): Entry => ({
  icon,
  label,
  price: serviceCost(kind),
  help,
  tool: { kind: 'service', service: kind },
});

const ENTRIES: readonly Entry[] = [
  { label: 'Look', help: 'Drag to move. Click a plot to see what is there.' },
  {
    icon: 'road',
    label: 'Road',
    price: COST.roadCell,
    help: `Drag to draw a road. Bridges cost £${COST.bridgeCell} a tile.`,
    tool: { kind: 'road' },
  },
  {
    icon: 'diagonal',
    label: 'Diagonal',
    price: COST.roadCell,
    help: 'Drag at a slant to cut across the streets. Drag further one way to finish with a straight stretch.',
    tool: { kind: 'diagonal' },
  },
  zone('homes', 'Homes', 'residential', 'Drag beside a road to zone land for homes.'),
  zone('shops', 'Shops', 'commercial', 'Drag beside a road to zone land for shops and offices.'),
  zone('industry', 'Industry', 'industrial', 'Drag beside a road. Homes nearby lose land value.'),
  zone('park', 'Park', 'park', 'Parks raise the land value around them.'),
  service('fire', 'Fire', 'fire', 'Click beside a road to build a fire station.'),
  service('police', 'Police', 'police', 'Click beside a road to build a police station.'),
  service('hospital', 'Hospital', 'hospital', 'Click beside a road to build a hospital.'),
  service('army', 'Army', 'army', 'Click beside a road. The army rescues people and clears rubble.'),
  service(
    'airbase',
    'Air base',
    'airbase',
    'Click beside a road. Helicopters fight fires, and another water bomber joins in against wildfires.',
  ),
  service('launch', 'Launch', 'launch', 'Click beside a road. Once it is built, people will start to leave.'),
  service('refuse', 'Refuse', 'refuse', 'Click beside a road. Collects the bins of 10,000 people.'),
  service(
    'water',
    'Water',
    'water',
    'Click beside a road, near the river if you can: boreholes supply less.',
  ),
  service('power', 'Power', 'power', 'Click beside a road, away from homes. Steady power, day and night.'),
  service('substation', 'Substation', 'substation', 'Click beside a road. Areas near one are cut off last.'),
  service('solar', 'Solar', 'solar', 'Click beside a road. Clean and quiet, but weak in winter and cloud.'),
  {
    icon: 'demolish',
    label: 'Demolish',
    price: COST.bulldoze,
    help: 'Drag over anything you want to remove.',
    tool: { kind: 'demolish' },
  },
];

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '-'];
const DEMOLISH_KEY = '=';
/** The diagonal road shares a key with the straight one, so it has none of its own. */
const KEYED = ENTRIES.filter((entry) => entry.tool?.kind !== 'diagonal');

const titleFor = (entry: Entry): string => {
  const key =
    entry.tool?.kind === 'demolish'
      ? DEMOLISH_KEY
      : entry.tool?.kind === 'diagonal'
        ? '2 twice'
        : KEYS[KEYED.indexOf(entry)];
  return key ? `${entry.help} (key ${key})` : entry.help;
};

const same = (a: Tool | undefined, b: Tool | undefined): boolean => JSON.stringify(a) === JSON.stringify(b);

export const createToolbar = (panel: HTMLElement, choose: (tool: Tool | undefined) => void) => {
  const buttons = ENTRIES.map((entry) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.title = titleFor(entry);
    const icon = entry.icon ? new Image(34, 34) : document.createElement('span');
    if (icon instanceof HTMLImageElement) {
      icon.src = `${import.meta.env.BASE_URL}icons/${entry.icon}.png`;
      icon.alt = '';
    } else {
      icon.className = 'lens';
      icon.setAttribute('aria-hidden', 'true');
    }
    const label = document.createElement('b');
    label.textContent = entry.label;
    const price = document.createElement('small');
    price.textContent = entry.price ? `£${entry.price}` : '\u00a0';
    button.append(icon, label, price);
    button.addEventListener('click', () => choose(entry.tool));
    panel.append(button);
    return { entry, button, price };
  });
  /** The tool for a number-row key, or undefined if the key is not a shortcut. */
  const forKey = (
    key: string,
    current: Tool | undefined,
  ): { readonly tool: Tool | undefined } | undefined => {
    const entry = key === DEMOLISH_KEY ? ENTRIES.at(-1) : KEYED[KEYS.indexOf(key)];
    if (entry?.tool?.kind === 'road' && current?.kind === 'road') return { tool: { kind: 'diagonal' } };
    return entry && { tool: entry.tool };
  };
  const show = (tool: Tool | undefined): string => {
    for (const { entry, button } of buttons)
      button.setAttribute('aria-pressed', String(same(entry.tool, tool)));
    return ENTRIES.find((entry) => same(entry.tool, tool))?.help ?? '';
  };
  /** Shows which services the town is still too small for. */
  const setProgress = (progress: Pick<CityState, 'peak' | 'era'>): void => {
    for (const { entry, button, price } of buttons) {
      if (entry.tool?.kind !== 'service') continue;
      const { service } = entry.tool;
      const locked = !isUnlocked(progress, service);
      if (button.disabled === locked && button.dataset.ready) continue;
      button.dataset.ready = 'yes';
      button.disabled = locked;
      const later = service === 'launch' ? 'later' : `at ${UNLOCKS[service].toLocaleString('en-GB')}`;
      price.textContent = locked ? later : `£${entry.price?.toLocaleString('en-GB')}`;
      button.title = locked ? lockedText(service) : titleFor(entry);
    }
  };
  return { forKey, show, setProgress };
};
