/**
 * Packs the saucer, aircraft and army vehicles. They come from different artists, so their
 * textures are baked into vertex colours and they share one plain material.
 * Usage: npm run assets:response -- <folder holding the extracted packs>
 */
import { globSync } from 'node:fs';
import { resolve } from 'node:path';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { meshopt, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';
import { centre, type Mesh, readModel } from './mesh.ts';

type Rgb = readonly [number, number, number];
type Vec = readonly [number, number, number];

const source = process.argv[2];
if (!source) throw new Error('Pass the folder that holds the extracted art packs');
await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'meshopt.decoder': MeshoptDecoder,
  'meshopt.encoder': MeshoptEncoder,
});
const files = globSync('**/*.glb', { cwd: source }).map((file) => resolve(source, file));
const find = (suffix: string): string => {
  const file = files.find((f) => f.endsWith(suffix));
  if (!file) throw new Error(`${suffix} not found`);
  return file;
};

const readTexture = async (input: string | Uint8Array) => {
  const { data, info } = await sharp(input).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return (u: number, v: number): Rgb => {
    const wrap = (t: number, size: number) => Math.min(size - 1, Math.floor((t - Math.floor(t)) * size));
    const at = (wrap(v, info.height) * info.width + wrap(u, info.width)) * info.channels;
    return [0, 1, 2].map((k) => (data[at + k] as number) / 255) as unknown as Rgb;
  };
};

const linear = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

/** Samples the texture once per corner, or once per triangle for blocky models. */
const bake = (
  mesh: Mesh,
  sample: (u: number, v: number) => Rgb,
  repaint: (c: Rgb) => Rgb,
  flat = false,
): Mesh => {
  const uv = (i: number): readonly [number, number] => [
    mesh.uv[i * 2] as number,
    mesh.uv[i * 2 + 1] as number,
  ];
  const count = mesh.position.length / 3;
  const color = Array.from({ length: count }, (_, i) => {
    const first = Math.floor(i / 3) * 3;
    const corners = flat ? [uv(first), uv(first + 1), uv(first + 2)] : [uv(i)];
    const [u, v] = [0, 1].map(
      (k) => corners.reduce((sum, c) => sum + (c[k as 0 | 1] ?? 0), 0) / corners.length,
    );
    return repaint(sample(u as number, v as number)).map(linear);
  }).flat();
  return { ...mesh, color };
};

const turn = (mesh: Mesh, map: (v: Vec) => Vec, scale = 1): Mesh => {
  const apply = (values: readonly number[], size: number) =>
    Array.from({ length: values.length / 3 }, (_, i) =>
      map([values[i * 3] as number, values[i * 3 + 1] as number, values[i * 3 + 2] as number]).map(
        (c) => c * size,
      ),
    ).flat();
  return { ...mesh, position: apply(mesh.position, scale), normal: apply(mesh.normal, 1) };
};

const raise = (mesh: Mesh, by: number): Mesh => ({
  ...mesh,
  position: mesh.position.map((v, i) => (i % 3 === 1 ? v + by : v)),
});

const keep = (c: Rgb): Rgb => c;
const spread = ([r, g, b]: Rgb): number => Math.max(r, g, b) - Math.min(r, g, b);
/** Painted bodywork becomes army green. Glass, tyres and lights stay as they are. */
const olive = (c: Rgb): Rgb => {
  const light = (c[0] + c[1] + c[2]) / 3;
  const isGlass = c[2] > c[0] * 1.15 && c[2] > c[1];
  return isGlass || (spread(c) < 0.12 && light < 0.45) ? c : [light * 0.62, light * 0.7, light * 0.36];
};
/** Replaces the red cross markings: that emblem is protected by law. */
const plain = (c: Rgb): Rgb => {
  const [r, g, b] = c;
  if (r > 0.45 && g < 0.45 && b < 0.35) return [0.24, 0.26, 0.22];
  return r > 0.6 && spread(c) < 0.15 ? [0.38, 0.45, 0.27] : c;
};

const embedded = async (file: string) => {
  const document = await io.read(file);
  const image = document.getRoot().listTextures()[0]?.getImage();
  if (!image) throw new Error(`${file} has no texture`);
  return { document, sample: await readTexture(image) };
};
const kenney = async (suffix: string, repaint: (c: Rgb) => Rgb): Promise<Mesh> => {
  const file = find(suffix);
  const sample = await readTexture(file.replace(/[^/]+$/, 'Textures/colormap.png'));
  return bake(readModel(await io.read(file)), sample, repaint);
};

/** Space Kit models have plain coloured materials instead of a texture. */
const plainModel = async (name: string): Promise<Mesh> =>
  centre(readModel(await io.read(find(`/${name}.glb`))));
const join = (...parts: readonly Mesh[]): Mesh => ({
  position: parts.flatMap((part) => part.position),
  normal: parts.flatMap((part) => part.normal),
  uv: [],
  color: parts.flatMap((part) => part.color),
});
const grey = (mesh: Mesh): Mesh => ({
  ...mesh,
  // Orange trim becomes white, for a plain rocket.
  color: Array.from({ length: mesh.color.length / 3 }, (_, i) => mesh.color.slice(i * 3, i * 3 + 3)).flatMap(
    (c) => ((c[0] as number) > (c[2] as number) * 1.8 ? [0.8, 0.8, 0.8] : c),
  ),
});
/** Keeps the shading but drops the colour, so the view can tint it. */
const neutral = (mesh: Mesh): Mesh => {
  const light = Array.from({ length: mesh.color.length / 3 }, (_, i) =>
    Math.max(...mesh.color.slice(i * 3, i * 3 + 3)),
  );
  const most = light.reduce((a, b) => Math.max(a, b), 0.01);
  return { ...mesh, color: light.flatMap((c) => Array(3).fill(0.25 + (0.75 * c) / most) as number[]) };
};
const stack = async (parts: readonly (readonly [string, number])[]): Promise<Mesh> =>
  join(...(await Promise.all(parts.map(async ([name, y]) => raise(await plainModel(name), y)))));

const turbine = find('/windmill.glb');
const turbineSample = await readTexture(turbine.replace(/[^/]+$/, 'Textures/colormap.png'));
const turbinePart = async (blades: boolean): Promise<Mesh> =>
  bake(
    readModel(await io.read(turbine), (node) => (node.getName() === 'blades') === blades),
    turbineSample,
    keep,
  );
/** Moves the hub to the origin, so the blades turn about it. */
const HUB = [-0.24, 1.68, 0] as const;
const hub = (mesh: Mesh): Mesh => ({
  ...mesh,
  position: mesh.position.map((v, i) => v - (HUB[i % 3] as number)),
});

const helicopter = await embedded('tools/source/helicopter.glb');
const jet = await embedded('tools/source/jet.glb');
const bomber = await io.read('tools/source/water-bomber.glb');
/** The airliner is 29 units across. This makes it about four tiles. */
const bomberPart = (name: string): Mesh =>
  turn(
    readModel(bomber, (n) => n.getName() === name),
    (v) => v,
    0.145,
  );
const isRotor = (name: string) => name.startsWith('cylinder2');
const upright = ([x, y, z]: Vec): Vec => [-x, -z, -y];

const models: Readonly<Record<string, Mesh>> = {
  rocket: grey(
    await stack([
      ['rocket_finsA', 0],
      ['rocket_fuelB', 0.35],
      ['rocket_fuelB', 1.35],
      ['rocket_sidesA', 2.35],
      ['rocket_topB', 3.35],
    ]),
  ),
  gantry: grey(await stack([0, 1, 2, 3].map((level) => ['structure_detailed', level] as const))),
  hangar: grey(await plainModel('hangar_largeA')),
  dish: grey(await plainModel('satelliteDish_large')),
  solar: centre(await kenney('/solar-panel-landscape-group.glb', keep)),
  turbine: await turbinePart(false),
  'turbine-blades': hub(await turbinePart(true)),
  saucer: await kenney('/enemy-ufo-a.glb', keep),
  'saucer-beam': await kenney('/enemy-ufo-beam.glb', keep),
  'army-truck': centre(await kenney('/truck.glb', olive)),
  'army-digger': centre(await kenney('/tractor-shovel.glb', olive)),
  helicopter: turn(
    bake(
      readModel(helicopter.document, (n) => !isRotor(n.getName())),
      helicopter.sample,
      keep,
    ),
    upright,
    26,
  ),
  'helicopter-rotor': turn(
    bake(
      readModel(helicopter.document, (n) => isRotor(n.getName())),
      helicopter.sample,
      keep,
    ),
    upright,
    26,
  ),
  bomber: bomberPart('body'),
  'bomber-propeller': bomberPart('propeller'),
  'tent-small': neutral(await plainModel('tent_smallOpen')),
  'tent-large': neutral(await plainModel('tent_detailedClosed')),
  generator: grey(await plainModel('machine_generatorLarge')),
  dumpster: centre(await kenney('/dumpster.glb', keep)),
  box: neutral(centre(await kenney('/box.glb', keep))),
  tyre: centre(await kenney('/debris-tire.glb', keep)),
  scrap: neutral(centre(await kenney('/debris-plate-a.glb', keep))),
  'garbage-truck': centre(await kenney('/garbage-truck.glb', keep)),
  jet: raise(
    centre(turn(bake(readModel(jet.document), jet.sample, plain, true), ([x, y, z]) => [-z, y, x], 0.02)),
    -0.95,
  ),
};

const out = new Document();
const buffer = out.createBuffer();
const scene = out.createScene('response');
const material = out.createMaterial('response').setRoughnessFactor(1).setMetallicFactor(0);
for (const [name, mesh] of Object.entries(models)) {
  const size = [0, 1, 2].map((k) => {
    const axis = mesh.position.filter((_, i) => i % 3 === k);
    return `${axis.reduce((a, b) => Math.min(a, b), 99).toFixed(2)}..${axis.reduce((a, b) => Math.max(a, b), -99).toFixed(2)}`;
  });
  console.log(name, size.join('  '), mesh.position.length / 9, 'triangles');
  const accessor = (data: readonly number[]) =>
    out.createAccessor().setType('VEC3').setArray(new Float32Array(data)).setBuffer(buffer);
  const primitive = out
    .createPrimitive()
    .setMaterial(material)
    .setAttribute('POSITION', accessor(mesh.position))
    .setAttribute('NORMAL', accessor(mesh.normal))
    .setAttribute('COLOR_0', accessor(mesh.color));
  scene.addChild(out.createNode(name).setMesh(out.createMesh(name).addPrimitive(primitive)));
}
await out.transform(weld(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
await io.write('public/models/response.glb', out);
