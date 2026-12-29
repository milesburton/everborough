import { BufferAttribute, type BufferGeometry } from 'three';

/** Expands the packed integer attributes to floats, so transforms can be baked in without rounding. */
export const dequantise = (geometry: BufferGeometry): void => {
  for (const name of Object.keys(geometry.attributes)) {
    const source = geometry.getAttribute(name);
    const size = source.itemSize;
    const values = new Float32Array(source.count * size);
    for (let i = 0; i < source.count; i += 1)
      for (let k = 0; k < size; k += 1) values[i * size + k] = source.getComponent(i, k);
    geometry.setAttribute(name, new BufferAttribute(values, size));
  }
};
