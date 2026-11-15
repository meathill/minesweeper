import type { BoardGeometry, Vec3 } from './types';
import { buildNeighbors } from './adjacency.ts';

const PHI = (1 + Math.sqrt(5)) / 2;

// 经典足球 = 截角二十面体：正二十面体每条棱 1/3 处截角，
// 12 个原顶点 → 12 个正五边形，20 个原三角面 → 20 个正六边形，共 32 个面。
// 截角点全部落在同一球面上（顶点轨道对称），逐点归一化即可消除浮点漂移。
export const PENTAGON_COUNT = 12;
export const HEXAGON_COUNT = 20;

function icosahedronVertices(): Vec3[] {
  const out: Vec3[] = [];
  for (const s1 of [1, -1]) {
    for (const s2 of [1, -1]) {
      out.push([0, s1, s2 * PHI]);
      out.push([s2 * PHI, 0, s1]);
      out.push([s1, s2 * PHI, 0]);
    }
  }
  return out;
}

function squaredDistance(a: Vec3, b: Vec3): number {
  const dx = a[0] - b[0];
  const dy = a[1] - b[1];
  const dz = a[2] - b[2];
  return dx * dx + dy * dy + dz * dz;
}

// 该坐标系下二十面体棱长为 2
const ICOSA_EDGE_SQ = 4;

function findTriangles(vertices: Vec3[]): [number, number, number][] {
  const triangles: [number, number, number][] = [];
  const n = vertices.length;
  for (let a = 0; a < n; a++) {
    for (let b = a + 1; b < n; b++) {
      if (squaredDistance(vertices[a], vertices[b]) !== ICOSA_EDGE_SQ) continue;
      for (let c = b + 1; c < n; c++) {
        if (
          squaredDistance(vertices[a], vertices[c]) === ICOSA_EDGE_SQ &&
          squaredDistance(vertices[b], vertices[c]) === ICOSA_EDGE_SQ
        ) {
          triangles.push([a, b, c]);
        }
      }
    }
  }
  return triangles;
}

// 截角点：棱 AB 上距 A 为 1/3 的点（五边形与六边形共用同一表达式，保证顶点恒等）
function truncationPoint(a: Vec3, b: Vec3): Vec3 {
  const p: Vec3 = [
    a[0] + (b[0] - a[0]) / 3,
    a[1] + (b[1] - a[1]) / 3,
    a[2] + (b[2] - a[2]) / 3,
  ];
  const norm = Math.hypot(p[0], p[1], p[2]);
  return [p[0] / norm, p[1] / norm, p[2] / norm];
}

function normalizePolygon(points: Vec3[]): Vec3[] {
  // 令多边形法向朝外（法向与质心同侧），渲染绕向统一
  let nx = 0;
  let ny = 0;
  let nz = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    nx += a[1] * b[2] - a[2] * b[1];
    ny += a[2] * b[0] - a[0] * b[2];
    nz += a[0] * b[1] - a[1] * b[0];
  }
  const cx = points.reduce((s, p) => s + p[0], 0);
  const cy = points.reduce((s, p) => s + p[1], 0);
  const cz = points.reduce((s, p) => s + p[2], 0);
  if (nx * cx + ny * cy + nz * cz < 0) return [...points].reverse();
  return points;
}

// 顶点 V 的五边形：沿 5 条邻棱各取 1/3 点，按绕 V 方位角排序成周向
function pentagonAround(vertex: Vec3, vertices: Vec3[]): Vec3[] {
  const points = vertices
    .filter((w) => squaredDistance(vertex, w) === ICOSA_EDGE_SQ)
    .map((w) => truncationPoint(vertex, w));
  const norm = Math.hypot(vertex[0], vertex[1], vertex[2]);
  const axis: Vec3 = [vertex[0] / norm, vertex[1] / norm, vertex[2] / norm];
  // 构造与轴正交的切向基：先用叉积造出垂直向量，再互相叉积
  const cross = (a: Vec3, b: Vec3): Vec3 => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
  const seed: Vec3 = Math.abs(axis[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
  const c1 = cross(axis, seed);
  const c1norm = Math.hypot(c1[0], c1[1], c1[2]);
  const t1: Vec3 = [c1[0] / c1norm, c1[1] / c1norm, c1[2] / c1norm];
  const t2: Vec3 = cross(axis, t1);
  const sorted = [...points].sort((p, q) => {
    const angle = (v: Vec3) =>
      Math.atan2(
        v[0] * t2[0] + v[1] * t2[1] + v[2] * t2[2],
        v[0] * t1[0] + v[1] * t1[1] + v[2] * t1[2],
      );
    return angle(p) - angle(q);
  });
  return normalizePolygon(sorted);
}

// 原三角面 (A,B,C) 的六边形：三条棱各贡献近/远两个截角点，沿周向直接相连
function hexagonOfTriangle(a: Vec3, b: Vec3, c: Vec3): Vec3[] {
  const near = (from: Vec3, to: Vec3) => truncationPoint(from, to);
  return normalizePolygon([
    near(a, b),
    near(b, a),
    near(b, c),
    near(c, b),
    near(c, a),
    near(a, c),
  ]);
}

// 足球几何：截角二十面体 32 面，共点邻接（五边形 10 邻、六边形 12 邻）
export function createFootballGeometry(): BoardGeometry {
  const vertices = icosahedronVertices();
  const triangles = findTriangles(vertices);
  const patches: Vec3[][] = [];
  for (const v of vertices) {
    patches.push(pentagonAround(v, vertices));
  }
  for (const [a, b, c] of triangles) {
    patches.push(hexagonOfTriangle(vertices[a], vertices[b], vertices[c]));
  }
  const neighbors = buildNeighbors(patches);
  return {
    size: patches.length,
    neighborsOf: (index) => neighbors[index],
    patches,
  };
}
