/**
 * Packs the chosen models from the extracted art packs into one compressed GLB per pack.
 * Usage: npm run assets -- <folder holding the extracted packs>
 */

import { globSync } from 'node:fs';
import { copyFile, readFile } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import {
  type Document,
  Document as GltfDocument,
  type mat4,
  NodeIO,
  type Primitive,
} from '@gltf-transform/core';
import { ALL_EXTENSIONS, type Transform } from '@gltf-transform/extensions';
import { meshopt, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import { PACKS } from './packs.ts';

interface Mesh {
  readonly position: readonly number[];
  readonly normal: readonly number[];
  readonly uv: readonly number[];
  readonly color: readonly number[];
}

const source = process.argv[2];
if (!source) throw new Error('Pass the folder that holds the extracted art packs');

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'meshopt.decoder': MeshoptDecoder,
  'meshopt.encoder': MeshoptEncoder,
});

const at = (m: mat4, i: number): number => m[i] as number;
const point = (m: mat4, [x, y, z]: readonly number[], w: number): readonly number[] =>
  [0, 1, 2].map(
    (r) =>
      at(m, r) * (x as number) +
      at(m, r + 4) * (y as number) +
      at(m, r + 8) * (z as number) +
      at(m, r + 12) * w,
  );
const unit = (v: readonly number[]): readonly number[] => {
  const length = Math.hypot(...v) || 1;
  return v.map((c) => c / length);
};

/** Unindexed triangles, with the node transform and texture transform baked in. */
const readPrimitive = (primitive: Primitive, matrix: mat4): Mesh => {
  const get = (name: string) => primitive.getAttribute(name);
  const count = get('POSITION')?.getCount() ?? 0;
  const indices = primitive.getIndices();
  const order = indices ? Array.from(indices.getArray() ?? []) : Array.from({ length: count }, (_, i) => i);
  const material = primitive.getMaterial();
  const textured = Boolean(material?.getBaseColorTexture());
  const transform = material?.getBaseColorTextureInfo()?.getExtension<Transform>('KHR_texture_transform');
  const [su, sv] = transform?.getScale() ?? [1, 1];
  const [ou, ov] = transform?.getOffset() ?? [0, 0];
  const tint = textured ? [1, 1, 1] : (material?.getBaseColorFactor() ?? [1, 1, 1, 1]).slice(0, 3);
  const element = (name: string, i: number, fallback: readonly number[]) =>
    get(name)?.getElement(i, [] as number[]) ?? fallback;
  return {
    position: order.flatMap((i) => point(matrix, element('POSITION', i, [0, 0, 0]), 1)),
    normal: order.flatMap((i) => unit(point(matrix, element('NORMAL', i, [0, 1, 0]), 0))),
    uv: order.flatMap((i) => {
      const [u, v] = element('TEXCOORD_0', i, [0, 0]);
      return [(u as number) * su + ou, (v as number) * sv + ov];
    }),
    color: order.flatMap(() => tint),
  };
};

const readModel = (document: Document): Mesh => {
  const parts = document
    .getRoot()
    .listNodes()
    .flatMap((node) =>
      (node.getMesh()?.listPrimitives() ?? []).map((p) => readPrimitive(p, node.getWorldMatrix())),
    );
  const join = (key: keyof Mesh) => parts.flatMap((part) => part[key]);
  return { position: join('position'), normal: join('normal'), uv: join('uv'), color: join('color') };
};

/** Moves the footprint's middle to the origin, so every model can be placed by its centre. */
const centre = (mesh: Mesh): Mesh => {
  const axis = (k: number) => mesh.position.filter((_, i) => i % 3 === k);
  const middle = (values: readonly number[]) =>
    (values.reduce((a, b) => Math.min(a, b), Infinity) + values.reduce((a, b) => Math.max(a, b), -Infinity)) /
    2;
  const offset = [middle(axis(0)), 0, middle(axis(2))];
  return { ...mesh, position: mesh.position.map((v, i) => v - (offset[i % 3] as number)) };
};

const KEEP_ORIGIN = /^(road-|light-|traffic-|tree_)/;

const files = globSync('**/*.glb', { cwd: source }).map((file) => resolve(source, file));

for (const pack of PACKS) {
  const folder = decodeURIComponent(basename(pack.archive, '.zip'))
    .replaceAll(' ', '-')
    .replaceAll(/[()]/g, '');
  const out = new GltfDocument();
  const buffer = out.createBuffer();
  const scene = out.createScene(pack.id);
  const texturePath = files.find((f) => f.includes(folder))?.replace(/[^/]+$/, 'Textures/colormap.png');
  const image = pack.id === 'nature' || !texturePath ? undefined : await readFile(texturePath);
  const material = out.createMaterial(pack.id).setRoughnessFactor(1).setMetallicFactor(0);
  if (image)
    material.setBaseColorTexture(out.createTexture('colormap').setImage(image).setMimeType('image/png'));

  for (const name of pack.models) {
    const file = files.find((f) => f.includes(folder) && f.endsWith(`/${name}.glb`));
    if (!file) throw new Error(`${pack.id}: ${name}.glb not found under ${folder}`);
    const raw = readModel(await io.read(file));
    const mesh = KEEP_ORIGIN.test(name) ? raw : centre(raw);
    const accessor = (type: 'VEC2' | 'VEC3', data: readonly number[]) =>
      out.createAccessor().setType(type).setArray(new Float32Array(data)).setBuffer(buffer);
    const primitive = out
      .createPrimitive()
      .setMaterial(material)
      .setAttribute('POSITION', accessor('VEC3', mesh.position))
      .setAttribute('NORMAL', accessor('VEC3', mesh.normal));
    if (image) primitive.setAttribute('TEXCOORD_0', accessor('VEC2', mesh.uv));
    else primitive.setAttribute('COLOR_0', accessor('VEC3', mesh.color));
    scene.addChild(out.createNode(name).setMesh(out.createMesh(name).addPrimitive(primitive)));
  }

  await out.transform(weld(), meshopt({ encoder: MeshoptEncoder, level: 'medium', quantizeTexcoord: 14 }));
  for (const skin of pack.skins ?? []) {
    const texture = texturePath?.replace(/GLB format\/Textures\/.*$/, `Textures/variation-${skin}.png`);
    if (texture) await copyFile(texture, resolve('public/models', `${pack.id}-${skin}.png`));
  }
  const bytes = await io.writeBinary(out);
  await io.write(resolve('public/models', `${pack.id}.glb`), out);
  console.log(`${pack.id}: ${pack.models.length} models, ${(bytes.length / 1024).toFixed(0)} KB`);
}
