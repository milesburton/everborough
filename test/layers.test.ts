import { beforeAll, describe, expect, it } from 'vitest';
import { advance, createCity, createWorld } from '../src/sim/city.ts';
import { capacity } from '../src/sim/economy.ts';
import { covers, missingCover, stationsOf, surveyDistricts } from '../src/sim/needs.ts';
import type { CityState } from '../src/sim/types.ts';
import { LAYER_GROUPS, type LayerId, layerName, type Reading, readLayer } from '../src/ui/layers.ts';

const ALL = LAYER_GROUPS.flatMap(({ layers }) => layers.map(([id]) => id));
let city: CityState;
beforeAll(() => {
  const world = createWorld(42);
  city = advance(createCity(42), world, 1500);
}, 60_000);

const labelsOf = ({ marks, keys }: Reading) =>
  marks.map((mark) => (mark === undefined ? undefined : keys[mark]?.label));
const read = (state: CityState, id: LayerId) => labelsOf(readLayer(state, id));

describe('overlays', () => {
  it('all have a name, a summary, and a key for every colour they use', () => {
    for (const id of ALL) {
      const { keys, marks, summary } = readLayer(city, id);
      expect(layerName(id)).not.toBe('');
      expect(summary).toMatch(/\.$/);
      expect(marks).toHaveLength(city.lots.length);
      expect(marks.some((mark) => mark !== undefined)).toBe(true);
      expect(marks.every((mark) => mark === undefined || keys[mark] !== undefined)).toBe(true);
      expect(new Set(keys.map(({ colour }) => colour)).size).toBe(keys.length);
    }
  });

  it('agree with the building card about who is too far from help', () => {
    for (const cover of ['fire', 'police', 'hospital'] as const) {
      const labels = read(city, cover);
      city.lots.forEach((lot, i) => {
        if (capacity(lot) > 0)
          expect(labels[i] === 'Too far away').toBe(missingCover(city, lot).includes(cover));
      });
    }
  });

  it('show a power cut, and a plant that has failed', () => {
    const home = city.lots.findIndex((lot) => lot.zone === 'residential' && capacity(lot) > 0);
    const spare = city.lots.findIndex((lot, i) => i !== home && lot.zone === 'residential');
    const state: CityState = {
      ...city,
      lots: city.lots.map((lot, i) =>
        i === home
          ? { ...lot, dark: true }
          : i === spare
            ? {
                ...lot,
                zone: 'service',
                service: 'power',
                status: 'active',
                outage: { cause: 'cold', until: city.day + 9 },
              }
            : lot,
      ),
    };
    const labels = read(state, 'power');
    expect(labels[home]).toBe('Cut off, or a plant out of action');
    expect(labels[spare]).toBe('Cut off, or a plant out of action');
    expect(readLayer(state, 'power').summary).toMatch(/without power\.$/);
  });

  it('only fault homes for having no substation once the town expects one', () => {
    const lots = city.lots.filter((lot) => lot.service !== 'substation');
    const far = 'On, but too far from a substation';
    expect(read({ ...city, lots, population: 500 }, 'power')).not.toContain(far);
    expect(read({ ...city, lots, population: 5000 }, 'power')).toContain(far);
  });

  it('mark shut buildings on the streets overlay', () => {
    const at = city.lots.findIndex((lot) => lot.zone === 'commercial' && capacity(lot) > 0);
    const lots = city.lots.map((lot, i) => (i === at ? { ...lot, shut: true as const } : lot));
    expect(read({ ...city, lots }, 'streets')[at]).toBe('Shut or empty');
  });

  it('count people without work as the city report does', () => {
    const total = surveyDistricts(city).reduce((sum, { workless }) => sum + workless, 0);
    const { summary } = readLayer(city, 'work');
    expect(summary).toContain(total > 0 ? total.toLocaleString('en-GB') : 'enough');
  });

  it('move the line when a station is built', () => {
    const stations = stationsOf(city.lots, 'police');
    const labels = read(city, 'police');
    const at = labels.indexOf('Too far away');
    const lot = city.lots[at];
    if (!lot) throw new Error('everybody is covered already');
    expect(covers(stations, 'police', lot)).toBe(false);
    const next = city.lots.findIndex((o, i) => i !== at && Math.hypot(o.x - lot.x, o.z - lot.z) < 10);
    const lots = city.lots.map((o, i) =>
      i === next
        ? { ...o, zone: 'service' as const, service: 'police' as const, status: 'active' as const }
        : o,
    );
    expect(read({ ...city, lots }, 'police')[at]).toBe('Close enough');
  });
});
