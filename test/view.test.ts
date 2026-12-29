import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MAX_LEVEL } from '../src/sim/economy.ts';
import type { Lot, LotStatus, Zone } from '../src/sim/types.ts';
import type { Model, ModelId, Models } from '../src/view/assets.ts';
import { partsFor } from '../src/view/catalog.ts';
import { EAST, NORTH, SOUTH, tileFor, turnBits, WEST } from '../src/view/roads.ts';
import { PACKS } from '../tools/packs.ts';

const shipped = new Set(PACKS.flatMap((pack) => pack.models.map((name) => `${pack.id}/${name}` as ModelId)));
const models: Models = new Map([...shipped].map((id) => [id, { width: 1.3, depth: 1.1, skins: 1 } as Model]));

const lots = (['residential', 'commercial', 'industrial', 'park'] as const).flatMap((zone: Zone) =>
  Array.from({ length: MAX_LEVEL[zone] }, (_, i) => i + 1).flatMap((level) =>
    (['building', 'active', 'burning', 'ruined'] as const).flatMap((status: LotStatus) =>
      Array.from(
        { length: 40 },
        (_, i): Lot => ({
          id: i + 1,
          x: 0,
          z: 0,
          facing: 'south',
          zone,
          level,
          status,
          variant: i / 40,
          progress: 0.5,
          since: 0,
        }),
      ),
    ),
  ),
);

describe('catalogue', () => {
  it('only uses models that are shipped, so nothing is ever a placeholder', () => {
    const used = new Set(lots.flatMap((lot) => partsFor(models, lot)).map((part) => part.model));
    expect([...used].filter((id) => !shipped.has(id))).toEqual([]);
    expect(used.size).toBeGreaterThan(50);
  });

  it('gives every built lot a building or trees', () => {
    for (const lot of lots) expect(partsFor(models, lot).length).toBeGreaterThan(0);
  });

  it('ships a file for every pack and colour scheme', () => {
    for (const pack of PACKS) {
      expect(existsSync(`public/models/${pack.id}.glb`)).toBe(true);
      for (const skin of pack.skins ?? [])
        expect(existsSync(`public/models/${pack.id}-${skin}.png`)).toBe(true);
    }
  });
});

describe('stations', () => {
  it.each(['fire', 'hospital', 'police', 'army', 'airbase'] as const)('%s has a real building', (service) => {
    const lot = { ...(lots[0] as Lot), zone: 'service', status: 'active', service } as Lot;
    const parts = partsFor(models, lot);
    expect(parts.length).toBeGreaterThan(0);
    expect(parts.every((part) => shipped.has(part.model))).toBe(true);
  });
});

describe('road tiles', () => {
  it('turns openings a quarter at a time', () => {
    expect(turnBits(EAST, 1)).toBe(NORTH);
    expect(turnBits(SOUTH, 1)).toBe(EAST);
    expect(turnBits(EAST | WEST, 1)).toBe(NORTH | SOUTH);
  });

  it('has a matching tile for every set of neighbours', () => {
    const kinds = Array.from({ length: 15 }, (_, i) => tileFor(i + 1).model);
    expect(kinds.filter((model) => model === 'roads/road-straight')).toHaveLength(2);
    expect(kinds.filter((model) => model === 'roads/road-bend-sidewalk')).toHaveLength(4);
    expect(kinds.filter((model) => model === 'roads/road-end-round')).toHaveLength(4);
    expect(kinds.filter((model) => model === 'roads/road-intersection-path')).toHaveLength(4);
    expect(kinds.filter((model) => model === 'roads/road-crossroad-path')).toHaveLength(1);
  });
});
