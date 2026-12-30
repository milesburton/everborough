import {
  BufferAttribute,
  BufferGeometry,
  Color,
  Group,
  InstancedMesh,
  LineBasicMaterial,
  LineSegments,
  MeshBasicMaterial,
  Object3D,
  PlaneGeometry,
} from 'three';
import { GRID } from '../config.ts';

const MAX_CELLS = 4000;

/** One short line for each side of a tile, so that the grid can follow curved streets. */
const gridLines = (): BufferGeometry => {
  const spots = Array.from({ length: GRID + 1 }, (_, at) =>
    Array.from({ length: GRID }, (_, i) => [at, 0.03, i, at, 0.03, i + 1, i, 0.03, at, i + 1, 0.03, at]),
  ).flat(2);
  return new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(spots), 3));
};

/** The tile grid and the highlighted cells shown while building. */
export const createOverlay = () => {
  const group = new Group();
  const grid = new LineSegments(
    gridLines(),
    new LineBasicMaterial({ color: 0x17324a, transparent: true, opacity: 0.16, depthWrite: false }),
  );
  grid.frustumCulled = false;
  const cells = new InstancedMesh(
    new PlaneGeometry(0.96, 0.96).rotateX(-Math.PI / 2),
    new MeshBasicMaterial({ transparent: true, opacity: 0.6, depthTest: false, depthWrite: false }),
    MAX_CELLS,
  );
  cells.frustumCulled = false;
  cells.renderOrder = 5;
  cells.count = 0;
  group.add(grid, cells);
  group.visible = false;
  const dummy = new Object3D();
  const material = cells.material as MeshBasicMaterial;

  const show = (list: readonly number[], colour: number): void => {
    const shown = list.slice(0, MAX_CELLS);
    shown.forEach((cell, i) => {
      dummy.position.set((cell % GRID) + 0.5, 0.09, Math.floor(cell / GRID) + 0.5);
      dummy.updateMatrix();
      cells.setMatrixAt(i, dummy.matrix);
    });
    cells.count = shown.length;
    cells.instanceMatrix.needsUpdate = true;
    material.color = new Color(colour);
  };
  const setActive = (on: boolean): void => {
    group.visible = on;
    if (!on) cells.count = 0;
  };
  return { group, show, setActive };
};
