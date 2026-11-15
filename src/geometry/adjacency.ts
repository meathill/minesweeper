import type { Vec3 } from './types';

export interface AdjacencyOptions {
  /** true 时仅共边算相邻（每顶点 5+ 面相会的骰子形用）；默认共点即相邻 */
  requireSharedEdge?: boolean;
}

// 顶点量化：×1e4 取整足以合并不同面各自算出的同一 3D 点
// （浮点误差 ~1e-16，而不同点的最小间距 ≥ 面片边长，最细也有格距 1/9 ≈ 0.11）
function pointKey([x, y, z]: Vec3): string {
  return `${Math.round(x * 1e4)},${Math.round(y * 1e4)},${Math.round(z * 1e4)}`;
}

function edgeKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

function addTo(map: Map<string, number[]>, key: string, cell: number): void {
  const list = map.get(key);
  if (list) list.push(cell);
  else map.set(key, [cell]);
}

// 由面片构建邻接表：共点规则 = 共享任一顶点即相邻（2D 8 邻域的立体类比）；
// 仅共边规则 = 共享一条完整边。所有立体形状（魔方/足球/后续形状库）共用此构建器。
export function buildNeighbors(
  patches: readonly Vec3[][],
  options: AdjacencyOptions = {},
): number[][] {
  const { requireSharedEdge = false } = options;
  const pointCells = new Map<string, number[]>();
  const edgeCells = new Map<string, number[]>();
  const cellKeys: string[][] = [];
  patches.forEach((patch, cell) => {
    const keys = patch.map(pointKey);
    cellKeys.push(keys);
    keys.forEach((key, i) => {
      addTo(pointCells, key, cell);
      addTo(edgeCells, edgeKey(key, keys[(i + 1) % keys.length]), cell);
    });
  });

  return cellKeys.map((keys, cell) => {
    const neighbors = new Set<number>();
    if (requireSharedEdge) {
      keys.forEach((key, i) => {
        const edge = edgeKey(key, keys[(i + 1) % keys.length]);
        for (const other of edgeCells.get(edge) ?? []) {
          if (other !== cell) neighbors.add(other);
        }
      });
    } else {
      for (const key of keys) {
        for (const other of pointCells.get(key) ?? []) {
          if (other !== cell) neighbors.add(other);
        }
      }
    }
    return [...neighbors];
  });
}
