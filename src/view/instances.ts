import { Color, type Group, InstancedBufferAttribute, InstancedMesh, type Matrix4, Object3D } from 'three';
import type { ModelId, Models } from './assets.ts';

export interface Placement {
  readonly model: ModelId;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly turn: number;
  readonly scale: number;
  readonly rise?: number;
  readonly tint?: number;
  /** Rolls the model about its own x axis, for turning blades. */
  readonly spin?: number;
  /** Rolls the model about its own z axis, for banking and propellers. */
  readonly roll?: number;
  /** Chooses a colour scheme, from 0 up to 1. */
  readonly skin?: number;
}

/** Draws any number of placements with one draw call per model. */
export const createInstances = (models: Models, group: Group, { castShadow = true } = {}) => {
  const meshes = new Map<ModelId, InstancedMesh>();
  const dummy = new Object3D();
  const colour = new Color();

  const meshFor = (id: ModelId, count: number): InstancedMesh | undefined => {
    const existing = meshes.get(id);
    if (existing && existing.instanceMatrix.count >= count) return existing;
    const model = models.get(id);
    if (!model) return undefined;
    if (existing) {
      group.remove(existing);
      existing.dispose();
    }
    const room = Math.ceil(count * 1.5) + 8;
    const mesh = new InstancedMesh(model.geometry, model.material, room);
    if (model.skins > 1)
      model.geometry.setAttribute('skin', new InstancedBufferAttribute(new Float32Array(room), 1));
    mesh.setColorAt(0, colour.set(0xffffff));
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    mesh.name = id;
    group.add(mesh);
    meshes.set(id, mesh);
    return mesh;
  };

  const update = (placements: readonly Placement[]): void => {
    const byModel = Map.groupBy(placements, (placement) => placement.model);
    for (const [id, mesh] of meshes) if (!byModel.has(id)) mesh.count = 0;
    for (const [id, list] of byModel) {
      const mesh = meshFor(id, list.length);
      if (!mesh) continue;
      const skins = models.get(id)?.skins ?? 1;
      const skin = skins > 1 ? mesh.geometry.getAttribute('skin') : undefined;
      list.forEach((p, i) => {
        skin?.setX(i, Math.floor((p.skin ?? 0) * skins));
        dummy.position.set(p.x, p.y, p.z);
        dummy.rotation.set(p.spin ?? 0, p.turn, p.roll ?? 0, 'YXZ');
        dummy.scale.set(p.scale, p.scale * (p.rise ?? 1), p.scale);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix as Matrix4);
        mesh.setColorAt(i, colour.set(p.tint ?? 0xffffff));
      });
      mesh.count = list.length;
      mesh.instanceMatrix.needsUpdate = true;
      if (skin) skin.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  };
  return { update };
};
