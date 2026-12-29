import { COST } from '../sim/economy.ts';
import { isUnlocked, UNLOCKS } from '../sim/goals.ts';
import type { Tool } from '../sim/tools.ts';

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
const service = (
  icon: string,
  label: string,
  kind: 'fire' | 'police' | 'hospital' | 'army' | 'airbase',
  help: string,
): Entry => ({
  icon,
  label,
  price: COST.service,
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
    'Click beside a road. Helicopters fight fires, and jets fight saucers.',
  ),
  {
    icon: 'demolish',
    label: 'Demolish',
    price: COST.bulldoze,
    help: 'Drag over anything you want to remove.',
    tool: { kind: 'demolish' },
  },
];

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '-', '='];

const same = (a: Tool | undefined, b: Tool | undefined): boolean => JSON.stringify(a) === JSON.stringify(b);

export const createToolbar = (panel: HTMLElement, choose: (tool: Tool | undefined) => void) => {
  const buttons = ENTRIES.map((entry, i) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.title = `${entry.help} (key ${KEYS[i]})`;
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
  const forKey = (key: string): { readonly tool: Tool | undefined } | undefined => {
    const entry = ENTRIES[KEYS.indexOf(key)];
    return entry && { tool: entry.tool };
  };
  const show = (tool: Tool | undefined): string => {
    for (const { entry, button } of buttons)
      button.setAttribute('aria-pressed', String(same(entry.tool, tool)));
    return ENTRIES.find((entry) => same(entry.tool, tool))?.help ?? '';
  };
  /** Shows which services the town is still too small for. */
  const setPeak = (peak: number): void => {
    for (const { entry, button, price } of buttons) {
      if (entry.tool?.kind !== 'service') continue;
      const locked = !isUnlocked({ peak }, entry.tool.service);
      if (button.disabled === locked) continue;
      button.disabled = locked;
      price.textContent = locked
        ? `at ${UNLOCKS[entry.tool.service].toLocaleString('en-GB')}`
        : `£${entry.price}`;
      button.title = locked
        ? `Available once ${UNLOCKS[entry.tool.service].toLocaleString('en-GB')} people live here`
        : `${entry.help} (key ${KEYS[ENTRIES.indexOf(entry)]})`;
    }
  };
  return { forKey, show, setPeak };
};
