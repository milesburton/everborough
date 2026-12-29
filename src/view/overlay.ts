import {
  Color,
  GridHelper,
  Group,
  InstancedMesh,
  type LineBasicMaterial,
  MeshBasicMaterial,
  Object3D,
  PlaneGeometry,
} from 'three';
import { GRID } from '../config.ts';

const MAX_CELLS = 4000;

/** The tile grid and the highlighted cells shown while building. */
export const createOverlay = () => {
  const group = new Group();
  const grid = new GridHelper(GRID, GRID, 0x17324a, 0x17324a);
  grid.position.set(GRID / 2, 0.03, GRID / 2);
  const lines = grid.material as LineBasicMaterial;
  lines.transparent = true;
  lines.opacity = 0.16;
  lines.depthWrite = false;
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
