import {
  type BufferGeometry,
  type Material,
  Mesh,
  type MeshStandardMaterial,
  NearestFilter,
  SRGBColorSpace,
  TextureLoader,
} from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { diagonalModels } from './diagonals.ts';
import { dequantise } from './geometry.ts';
import { type Atmosphere, weathered } from './materials.ts';

export type PackId = 'suburban' | 'commercial' | 'industrial' | 'roads' | 'cars' | 'nature' | 'response';
export type ModelId = `${PackId}/${string}`;

export interface Model {
  readonly geometry: BufferGeometry;
  readonly material: Material;
  readonly width: number;
  readonly depth: number;
  readonly height: number;
  /** How many colour schemes the model has, including the original. */
  readonly skins: number;
}

export type Models = ReadonlyMap<ModelId, Model>;

const PACK_IDS: readonly PackId[] = [
  'suburban',
  'commercial',
  'industrial',
  'roads',
  'cars',
  'nature',
  'response',
];
const LIT_WINDOWS: ReadonlySet<PackId> = new Set(['suburban', 'commercial', 'industrial']);

/** Extra colour schemes per pack. */
const SKINS: Readonly<Partial<Record<PackId, string>>> = {
  suburban: 'abc',
  commercial: 'ab',
  industrial: 'abc',
};

const loadSkins = (id: PackId) =>
  Promise.all(
    [...(SKINS[id] ?? '')].map(async (letter) => {
      const texture = await new TextureLoader().loadAsync(
        `${import.meta.env.BASE_URL}models/${id}-${letter}.png`,
      );
      texture.flipY = false;
      texture.colorSpace = SRGBColorSpace;
      texture.magFilter = NearestFilter;
      return texture;
    }),
  );

const toModel = (mesh: Mesh, material: Material, skins: number): Model => {
  const geometry = mesh.geometry.clone();
  mesh.updateWorldMatrix(true, false);
  dequantise(geometry);
  geometry.applyMatrix4(mesh.matrixWorld);
  geometry.computeBoundingBox();
  const box = geometry.boundingBox;
  return {
    geometry,
    material,
    width: box ? box.max.x - box.min.x : 1,
    depth: box ? box.max.z - box.min.z : 1,
    height: box ? box.max.y : 1,
    skins,
  };
};

export const loadModels = async (
  atmosphere: Atmosphere,
  onProgress: (done: number) => void,
): Promise<Models> => {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const finished = new Set<PackId>();
  const packs = await Promise.all(
    PACK_IDS.map(async (id) => {
      const [gltf, skins] = await Promise.all([
        loader.loadAsync(`${import.meta.env.BASE_URL}models/${id}.glb`),
        loadSkins(id),
      ]);
      finished.add(id);
      onProgress(finished.size / PACK_IDS.length);
      const meshes: Mesh[] = [];
      gltf.scene.traverse((object) => {
        if (object instanceof Mesh) meshes.push(object);
      });
      const base = meshes[0]?.material as MeshStandardMaterial;
      const material = weathered(base.clone(), atmosphere, { windows: LIT_WINDOWS.has(id), skins });
      return meshes.map((mesh): readonly [ModelId, Model] => [
        `${id}/${mesh.name}`,
        toModel(mesh, material, skins.length + 1),
      ]);
    }),
  );
  const models = new Map(packs.flat());
  return new Map([...models, ...diagonalModels(models)]);
};
