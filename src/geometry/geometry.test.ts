import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildNeighbors } from './adjacency.ts';
import { createCubeGeometry, cubeCellPosition } from './cube.ts';
import { createFootballGeometry } from './football.ts';
import type { Vec3 } from './types.ts';

// 顶点量化合并后的去重顶点数（与 adjacency 的 pointKey 同规则）
function countUniqueVertices(patches: readonly Vec3[][]): number {
  const keys = new Set<string>();
  for (const patch of patches) {
    for (const [x, y, z] of patch) {
      keys.add(
        `${Math.round(x * 1e4)},${Math.round(y * 1e4)},${Math.round(z * 1e4)}`,
      );
    }
  }
  return keys.size;
}

function countUniqueEdges(patches: readonly Vec3[][]): number {
  const keys = new Set<string>();
  for (const patch of patches) {
    const ks = patch.map(
      ([x, y, z]) =>
        `${Math.round(x * 1e4)},${Math.round(y * 1e4)},${Math.round(z * 1e4)}`,
    );
    ks.forEach((k, i) => {
      const other = ks[(i + 1) % ks.length];
      keys.add(k < other ? `${k}|${other}` : `${other}|${k}`);
    });
  }
  return keys.size;
}

function assertSymmetricAndConnected(
  neighbors: readonly number[][],
  size: number,
): void {
  // 对称性：邻接关系必须互为双向
  neighbors.forEach((list, i) => {
    for (const j of list) {
      assert.ok(neighbors[j].includes(i), `(${i} -> ${j}) 缺少反向邻接`);
    }
  });
  // 连通性：从 0 出发 BFS 访问全部格子（立体棋盘不允许孤岛）
  const seen = new Set<number>([0]);
  const queue = [0];
  while (queue.length) {
    const cur = queue.shift() as number;
    for (const next of neighbors[cur]) {
      if (!seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
    }
  }
  assert.equal(seen.size, size, '邻接图不连通');
}

describe('adjacency 构建器', () => {
  // 两个正方形面片：(0,0)-(1,1) 与 (1,1)-(2,2) 仅共享一个点
  const diagonalOnly: Vec3[][] = [
    [
      [0, 0, 0],
      [1, 0, 0],
      [1, 1, 0],
      [0, 1, 0],
    ],
    [
      [1, 1, 0],
      [2, 1, 0],
      [2, 2, 0],
      [1, 2, 0],
    ],
  ];
  // 共享一条完整边
  const edgeShared: Vec3[][] = [
    [
      [0, 0, 0],
      [1, 0, 0],
      [1, 1, 0],
      [0, 1, 0],
    ],
    [
      [1, 0, 0],
      [2, 0, 0],
      [2, 1, 0],
      [1, 1, 0],
    ],
  ];

  it('共点规则：仅共享一个顶点也算相邻', () => {
    const [a, b] = buildNeighbors(diagonalOnly);
    assert.deepEqual(a, [1]);
    assert.deepEqual(b, [0]);
  });

  it('仅共边规则：只共享顶点不算相邻，共享边才算', () => {
    const diagonal = buildNeighbors(diagonalOnly, { requireSharedEdge: true });
    assert.deepEqual(diagonal, [[], []]);
    const edge = buildNeighbors(edgeShared, { requireSharedEdge: true });
    assert.deepEqual(edge, [[1], [0]]);
  });
});

describe('魔方几何', () => {
  it('三种规格总数正确：4×4×6 / 7×7×6 / 9×9×6', () => {
    assert.equal(createCubeGeometry(4).size, 96);
    assert.equal(createCubeGeometry(7).size, 294);
    assert.equal(createCubeGeometry(9).size, 486);
  });

  for (const n of [4, 7, 9]) {
    it(`n=${n}：邻接对称、连通，度数分布为角格 7 / 其余 8`, () => {
      const geo = createCubeGeometry(n);
      assertSymmetricAndConnected(
        Array.from({ length: geo.size }, (_, i) => [...geo.neighborsOf(i)]),
        geo.size,
      );
      // 度数统计：8 个立方体顶点 × 每顶点 3 个角格 = 24 个角格度 7，其余全部 8
      let cornerCells = 0;
      for (let i = 0; i < geo.size; i++) {
        const degree = geo.neighborsOf(i).length;
        if (degree === 7) cornerCells++;
        else assert.equal(degree, 8, `格子 ${i} 度数异常：${degree}`);
      }
      assert.equal(cornerCells, 24);
    });
  }

  it('顶角格的邻居分布在 3 个面上（跨棱连通的立体性）', () => {
    const geo = createCubeGeometry(9);
    const faces = new Set(
      geo.neighborsOf(0).map((n) => cubeCellPosition(n, 9).face),
    );
    // 格子 0 是前面 (+Z) 的角格，立方体顶点 (−1,−1,+1) 由前/底/左三面共享
    assert.deepEqual([...faces].sort(), [0, 3, 5]);
    assert.equal(geo.neighborsOf(0).length, 7);
  });

  it('跨棱邻居几何吻合：棱上格与相邻面格子互为邻居（含跨面对角）', () => {
    const geo = createCubeGeometry(9);
    // 行 0 是 y=−1 的底棱（V 轴朝 +y）：格子 4 是前面底棱中段，
    // 邻居应含底面（face 5）的棱对面格与跨面对角格
    const bottomFaceNeighbors = geo
      .neighborsOf(4)
      .map((n) => cubeCellPosition(n, 9))
      .filter((pos) => pos.face === 5);
    assert.equal(
      bottomFaceNeighbors.length,
      3,
      '棱上格应有 3 个跨面邻居（对面 1 + 对角 2）',
    );
  });
});

describe('足球几何（截角二十面体）', () => {
  const geo = createFootballGeometry();

  it('32 个面：12 个五边形 + 20 个六边形', () => {
    assert.equal(geo.size, 32);
    const pentagons = geo.patches.filter((p) => p.length === 5);
    const hexagons = geo.patches.filter((p) => p.length === 6);
    assert.equal(pentagons.length, 12);
    assert.equal(hexagons.length, 20);
  });

  it('拓扑校验：60 顶点 / 90 棱，满足欧拉公式 V−E+F=2', () => {
    const v = countUniqueVertices(geo.patches);
    const e = countUniqueEdges(geo.patches);
    assert.equal(v, 60);
    assert.equal(e, 90);
    assert.equal(v - e + geo.size, 2);
  });

  it('共点邻接：五边形 5 邻、六边形 6 邻', () => {
    // 截角二十面体每个顶点恰 3 面相会且两两共边，共点与仅共边两种规则等价
    for (let i = 0; i < 12; i++) {
      assert.equal(geo.neighborsOf(i).length, 5, `五边形 ${i}`);
    }
    for (let i = 12; i < 32; i++) {
      assert.equal(geo.neighborsOf(i).length, 6, `六边形 ${i}`);
    }
  });

  it('五边形只与六边形相邻；每个六边形恰有 3 个五边形邻居', () => {
    for (let i = 0; i < 12; i++) {
      for (const n of geo.neighborsOf(i)) {
        assert.ok(n >= 12, `五边形 ${i} 出现五边形邻居 ${n}`);
      }
    }
    for (let i = 12; i < 32; i++) {
      const pentagonNeighbors = geo.neighborsOf(i).filter((n) => n < 12).length;
      assert.equal(pentagonNeighbors, 3, `六边形 ${i}`);
    }
  });

  it('邻接对称、连通', () => {
    assertSymmetricAndConnected(
      Array.from({ length: geo.size }, (_, i) => [...geo.neighborsOf(i)]),
      geo.size,
    );
  });

  it('仅共边规则与共点规则等价（每顶点 3 面两两共边）', () => {
    const edgeOnly = buildNeighbors(geo.patches, { requireSharedEdge: true });
    for (let i = 0; i < geo.size; i++) {
      assert.deepEqual([...edgeOnly[i]].sort(), [...geo.neighborsOf(i)].sort());
    }
  });
});
