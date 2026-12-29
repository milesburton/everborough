/**
 * Packs the chosen models from the extracted art packs into one compressed GLB per pack.
 * Usage: npm run assets -- <folder holding the extracted packs>
 */

import { globSync } from 'node:fs';
import { copyFile, readFile } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import { Document as GltfDocument, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { meshopt, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import { centre, readModel } from './mesh.ts';
import { PACKS } from './packs.ts';

const source = process.argv[2];
if (!source) throw new Error('Pass the folder that holds the extracted art packs');

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'meshopt.decoder': MeshoptDecoder,
  'meshopt.encoder': MeshoptEncoder,
});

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
