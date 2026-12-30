import { BufferAttribute, BufferGeometry } from 'three';
import type { Model, ModelId } from './assets.ts';
import { ALL_WAYS, canonical, DIAGONAL_WAYS, WAYS } from './roads.ts';

type Point = readonly [number, number];

/** Where a road leaves its tile: the middle of a side, or a corner. */
const wayOut = (index: number): Point => {
  const [x, z] = WAYS[index]?.step ?? [0, 0];
  return [x / 2, z / 2];
};

type Corner = readonly number[];
/** Cuts a flat-sided shape off at the edges of its tile. Each corner is x, y, z and anything to blend along. */
const trim = (corners: readonly Corner[]): readonly Corner[] =>
  (
    [
      [0, 1],
      [0, -1],
      [2, 1],
      [2, -1],
    ] as const
  ).reduce<readonly Corner[]>((left, [axis, side]) => {
    const room = (corner: Corner): number => 0.5 - side * (corner[axis] ?? 0);
    return left.flatMap((corner, i) => {
      const next = left[(i + 1) % left.length] ?? corner;
      const [here, there] = [room(corner), room(next)];
      const kept = here >= 0 ? [corner] : [];
      if (here >= 0 === there >= 0) return kept;
      const t = here / (here - there);
      return [...kept, corner.map((value, k) => value + ((next[k] ?? 0) - value) * t)];
    });
  }, corners);

/** How far from the middle the pavement starts. */
const KERB = 0.4;

/**
 * Bends a straight piece of road, which runs along x, so that it enters at one point and leaves at another.
 * Everything keeps its height and its distance from the middle of the road.
 */
export const sweep = (
  source: BufferGeometry,
  from: Point,
  to: Point,
  pieces: number,
  /** Leaves the pavement out beyond the tile, where another road may be. */
  isTrimmed = false,
): BufferGeometry => {
  const flat = source.index ? source.toNonIndexed() : source;
  const [position, normal, uv] = ['position', 'normal', 'uv'].map((name) => flat.getAttribute(name));
  if (!position || !normal || !uv) throw new Error('A road model is missing its shape');
  const [places, normals, uvs]: [number[], number[], number[]] = [[], [], []];
  for (let piece = 0; piece < pieces; piece += 1)
    for (let i = 0; i < position.count; i += 1) {
      const t = (piece + position.getX(i) + 0.5) / pieces;
      // A curve that passes from one way out to the other, pulled towards the middle of the tile.
      const at = (k: 0 | 1) => (1 - t) ** 2 * from[k] + t ** 2 * to[k];
      const slope = [t * to[0] - (1 - t) * from[0], t * to[1] - (1 - t) * from[1]] as const;
      const size = Math.hypot(...slope);
      const [cos, sin] = [slope[0] / size, slope[1] / size];
      const across = position.getZ(i);
      places.push(at(0) - sin * across, position.getY(i), at(1) + cos * across);
      const [nx, nz] = [normal.getX(i), normal.getZ(i)];
      normals.push(cos * nx - sin * nz, normal.getY(i), sin * nx + cos * nz);
      uvs.push(uv.getX(i), uv.getY(i));
    }
  if (!isTrimmed) return shape(places, normals, uvs);
  const trimmed: Corner[] = [];
  for (let i = 0; i < places.length / 3; i += 3) {
    const corners = [i, i + 1, i + 2].map((at) => [
      ...places.slice(at * 3, at * 3 + 3),
      ...normals.slice(at * 3, at * 3 + 3),
      ...uvs.slice(at * 2, at * 2 + 2),
    ]);
    const isPavement = [0, 1, 2].some((k) => Math.abs(position.getZ((i + k) % position.count)) > KERB + 0.01);
    const cut = isPavement ? trim(corners) : corners;
    for (let k = 2; k < cut.length; k += 1)
      trimmed.push(cut[0] as Corner, cut[k - 1] as Corner, cut[k] as Corner);
  }
  return shape(
    trimmed.flatMap((corner) => corner.slice(0, 3)),
    trimmed.flatMap((corner) => corner.slice(3, 6)),
    trimmed.flatMap((corner) => corner.slice(6, 8)),
  );
};

const shape = (places: readonly number[], normals: readonly number[], uvs: readonly number[]) => {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(places), 3));
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(normals), 3));
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2));
  return geometry;
};

/** The colour of the road's upper surface at a distance from its middle, as a spot on the texture. */
const colourAt = (road: BufferGeometry, across: number): Point => {
  const flat = road.index ? road.toNonIndexed() : road;
  const [position, normal, uv] = [
    flat.getAttribute('position'),
    flat.getAttribute('normal'),
    flat.getAttribute('uv'),
  ];
  for (let i = 0; i < position.count; i += 3) {
    const zs = [0, 1, 2].map((k) => position.getZ(i + k));
    if (normal.getY(i) > 0.9 && Math.min(...zs) < across && Math.max(...zs) > across)
      return [uv.getX(i), uv.getY(i)];
  }
  throw new Error('The road model has no surface there');
};

/** Pavement, kerbside, lane and centre line: half their width, and height. Upper layers hide lower ones. */
const LAYERS = [
  { half: 0.5, height: 0.021, sample: 0.45 },
  { half: 0.4, height: 0.0235, sample: 0.35 },
  { half: 0.3, height: 0.0255, sample: 0.15 },
] as const;
const LINE = { half: 0.01, height: 0.0275, sample: 0.001, from: 0.44 } as const;
const ROUND = 20;

/** A junction with a road leaving each way that is open. */
const junction = (road: BufferGeometry, bits: number): BufferGeometry => {
  const places: number[] = [];
  const uvs: number[] = [];
  const face = (corners: readonly Point[], height: number, [u, v]: Point): void => {
    const isPavement = height === LAYERS[0].height;
    const flat = corners.map(([x, z]): Corner => [x, height, z]);
    const cut = isPavement ? trim(flat) : flat;
    for (let k = 2; k < cut.length; k += 1)
      for (const corner of [cut[0], cut[k - 1], cut[k]]) {
        places.push(...(corner as Corner));
        uvs.push(u, v);
      }
  };
  const arm = (end: Point, start: number, half: number, height: number, paint: Point): void => {
    const size = Math.hypot(...end);
    const [cos, sin] = [end[0] / size, end[1] / size];
    const at = (along: number, across: number): Point => [
      cos * along - sin * across,
      sin * along + cos * across,
    ];
    const [a, b, c, d] = [at(start, -half), at(start, half), at(size, half), at(size, -half)];
    face([a, b, c, d], height, paint);
  };
  const ends = WAYS.flatMap(({ bit }, i) => (bits & bit ? [wayOut(i)] : []));
  for (const { half, height, sample } of LAYERS) {
    const paint = colourAt(road, sample);
    for (const end of ends) arm(end, 0, half, height, paint);
    for (let i = 0; i < ROUND; i += 1) {
      const rim = (k: number): Point => [
        Math.cos((k / ROUND) * Math.PI * 2) * half,
        Math.sin((k / ROUND) * Math.PI * 2) * half,
      ];
      face([[0, 0], rim(i + 1), rim(i)], height, paint);
    }
  }
  for (const end of ends) arm(end, LINE.from, LINE.half, LINE.height, colourAt(road, LINE.sample));
  const normals = places.map((_, i) => (i % 3 === 1 ? 1 : 0));
  return shape(places, normals, uvs);
};

/** The pavement where a diagonal cuts the corner of an open tile. It lies towards +x and +z of the corner. */
const wedge = (road: BufferGeometry): BufferGeometry => {
  const [inner, outer] = [KERB * Math.SQRT2, 0.5 * Math.SQRT2];
  const { height, sample } = LAYERS[0];
  const [u, v] = colourAt(road, sample);
  const [a, b, c, d]: readonly Point[] = [
    [inner, 0],
    [0, inner],
    [0, outer],
    [outer, 0],
  ];
  const places = [a, b, c, a, c, d].flatMap((point) => [point?.[0] ?? 0, height, point?.[1] ?? 0]);
  return shape(
    places,
    places.map((_, i) => (i % 3 === 1 ? 1 : 0)),
    places.flatMap((_, i) => (i % 3 === 0 ? [u, v] : [])),
  );
};

/** Every road and bridge piece with a diagonal in it, made from the straight ones. */
export const diagonalModels = (
  models: ReadonlyMap<ModelId, Model>,
): readonly (readonly [ModelId, Model])[] => {
  const [road, bridge] = [models.get('roads/road-straight'), models.get('roads/road-bridge')];
  if (!road || !bridge) return [];
  const all = Array.from({ length: ALL_WAYS + 1 }, (_, bits) => bits);
  const corner: readonly [ModelId, Model] = [
    'roads/slant-corner',
    { ...road, geometry: wedge(road.geometry) },
  ];
  const pieces = all
    .filter((bits) => bits & DIAGONAL_WAYS && canonical(bits).bits === bits)
    .flatMap((bits): readonly (readonly [ModelId, Model])[] => {
      const open = WAYS.map((_, i) => i).filter((i) => bits & (WAYS[i]?.bit ?? 0));
      const [a, b] = open.map(wayOut);
      const isGentle = open.length === 2 && a && b && a[0] * b[0] + a[1] * b[1] < 0.01;
      const pieces = a && b && Math.hypot(a[0] + b[0], a[1] + b[1]) < 0.01 ? 1 : 8;
      return [
        [
          `roads/slant-${bits}`,
          {
            ...road,
            geometry: isGentle ? sweep(road.geometry, a, b, pieces, true) : junction(road.geometry, bits),
          },
        ],
        ...(isGentle
          ? [
              [
                `roads/slant-bridge-${bits}`,
                { ...bridge, geometry: sweep(bridge.geometry, a, b, pieces === 1 ? 1 : 2) },
              ] as const,
            ]
          : []),
      ];
    });
  return [corner, ...pieces];
};
