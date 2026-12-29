import type { Document, mat4, Node, Primitive } from '@gltf-transform/core';
import type { Transform } from '@gltf-transform/extensions';

export interface Mesh {
  readonly position: readonly number[];
  readonly normal: readonly number[];
  readonly uv: readonly number[];
  readonly color: readonly number[];
}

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

/** Joins every mesh in a model, or only the nodes asked for. */
export const readModel = (document: Document, wanted: (node: Node) => boolean = () => true): Mesh => {
  const parts = document
    .getRoot()
    .listNodes()
    .filter(wanted)
    .flatMap((node) =>
      (node.getMesh()?.listPrimitives() ?? []).map((p) => readPrimitive(p, node.getWorldMatrix())),
    );
  const join = (key: keyof Mesh) => parts.flatMap((part) => part[key]);
  return { position: join('position'), normal: join('normal'), uv: join('uv'), color: join('color') };
};

/** Moves the footprint's middle to the origin, so every model can be placed by its centre. */
export const centre = (mesh: Mesh): Mesh => {
  const axis = (k: number) => mesh.position.filter((_, i) => i % 3 === k);
  const middle = (values: readonly number[]) =>
    (values.reduce((a, b) => Math.min(a, b), Infinity) + values.reduce((a, b) => Math.max(a, b), -Infinity)) /
    2;
  const offset = [middle(axis(0)), 0, middle(axis(2))];
  return { ...mesh, position: mesh.position.map((v, i) => v - (offset[i % 3] as number)) };
};
