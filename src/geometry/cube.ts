import type { BoardGeometry, Vec3 } from './types';
import { buildNeighbors } from './adjacency.ts';

interface FaceParam {
  origin: Vec3;
  axisU: Vec3;
  axisV: Vec3;
}

// 六个面各配原点与 u/v 轴，axisU × axisV = 外法向：
// 保证所有面片周向一致（外向），渲染三角化绕向统一。
// 每面 n×n 格，index = face * n² + row * n + col。
const FACES: FaceParam[] = [
  { origin: [-1, -1, 1], axisU: [1, 0, 0], axisV: [0, 1, 0] }, // 前 +Z
  { origin: [1, -1, -1], axisU: [-1, 0, 0], axisV: [0, 1, 0] }, // 后 −Z
  { origin: [1, -1, 1], axisU: [0, 0, -1], axisV: [0, 1, 0] }, // 右 +X
  { origin: [-1, -1, -1], axisU: [0, 0, 1], axisV: [0, 1, 0] }, // 左 −X
  { origin: [-1, 1, -1], axisU: [0, 0, 1], axisV: [1, 0, 0] }, // 顶 +Y
  { origin: [-1, -1, 1], axisU: [0, 0, -1], axisV: [1, 0, 0] }, // 底 −Y
];

export const CUBE_FACE_COUNT = 6;

function add(a: Vec3, b: Vec3): Vec3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

function scale(v: Vec3, k: number): Vec3 {
  return [v[0] * k, v[1] * k, v[2] * k];
}

// 魔方几何：立方体表面 n×n×6 格，共点邻接
// （面内/棱上格 8 邻，顶角格 7 邻，与 2D 8 邻域手感一致）
export function createCubeGeometry(n: number): BoardGeometry {
  const patches: Vec3[][] = [];
  const step = 2 / n;
  for (const face of FACES) {
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        const corner = (cu: number, cv: number): Vec3 =>
          add(
            face.origin,
            add(scale(face.axisU, cu * step), scale(face.axisV, cv * step)),
          );
        patches.push([
          corner(c, r),
          corner(c + 1, r),
          corner(c + 1, r + 1),
          corner(c, r + 1),
        ]);
      }
    }
  }
  const neighbors = buildNeighbors(patches);
  return {
    size: patches.length,
    neighborsOf: (index) => neighbors[index],
    patches,
  };
}

// 供纹理绘制/拾取换算：index → (face, row, col)
export function cubeCellPosition(
  index: number,
  n: number,
): {
  face: number;
  row: number;
  col: number;
} {
  const cellsPerFace = n * n;
  return {
    face: Math.floor(index / cellsPerFace),
    row: Math.floor((index % cellsPerFace) / n),
    col: index % n,
  };
}
