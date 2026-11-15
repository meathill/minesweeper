import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createCubeGeometry } from '../geometry/cube.ts';
import { createFootballGeometry } from '../geometry/football.ts';
import { computeProbabilities, createForcedRefiner } from './probability.js';

// 构造只含求解器所需字段的格子
function makeGrid(size: number) {
  return Array.from({ length: size }, (_, index) => ({
    index,
    isBomb: false,
    count: 0,
    isOpen: false,
    isFlag: false,
  }));
}

describe('求解器 neighborsOf 适配（立体几何）', () => {
  it('魔方：单约束前沿概率精确（1/5），孤立格条件化为剩余雷比例', () => {
    const geometry = createCubeGeometry(4);
    const grid = makeGrid(geometry.size);
    // 格子 5（前面内部格，8 邻）翻开且 count=1：3 个邻格已开（count 0），5 个未知
    grid[5].isOpen = true;
    grid[5].count = 1;
    const neighbors = geometry.neighborsOf(5);
    for (const n of neighbors.slice(0, 3)) {
      grid[n].isOpen = true;
      grid[n].count = 0;
    }
    const bombNumber = 8;
    const result = computeProbabilities(grid, 0, 0, bombNumber, {
      neighborsOf: (index: number) => geometry.neighborsOf(index),
    });
    // 前沿 5 格各 1/5
    for (const n of neighbors.slice(3)) {
      const prob = result.map.get(n);
      assert.ok(prob != null, `前沿格 ${n} 缺概率`);
      assert.ok(Math.abs(prob - 0.2) < 1e-9, `前沿格 ${n} 概率 ${prob} ≠ 0.2`);
    }
    // 已开格不出现
    for (const n of neighbors.slice(0, 3)) {
      assert.equal(result.map.has(n), false);
    }
    // 孤立格条件化：(8−1) 雷分布于 (96−4−5) 格（已开 4：中心 + 3 邻）
    const isolated = result.map.get(60);
    const expected = 7 / (96 - 4 - 5);
    assert.ok(isolated != null);
    assert.ok(
      Math.abs(isolated - expected) < 1e-9,
      `孤立格 ${isolated} ≠ ${expected}`,
    );
    // 全盘概率之和 ≈ 剩余雷数
    let sum = 0;
    for (const value of result.map.values()) sum += value;
    assert.ok(
      Math.abs(sum - bombNumber) < 1e-6,
      `概率总和 ${sum} ≠ ${bombNumber}`,
    );
  });

  it('足球：五边形 count=1 时 5 个六边形邻居各 1/5', () => {
    const geometry = createFootballGeometry();
    const grid = makeGrid(geometry.size);
    grid[0].isOpen = true; // 五边形 0
    grid[0].count = 1;
    const bombNumber = 4;
    const result = computeProbabilities(grid, 0, 0, bombNumber, {
      neighborsOf: (index: number) => geometry.neighborsOf(index),
    });
    for (const n of geometry.neighborsOf(0)) {
      const prob = result.map.get(n);
      assert.ok(prob != null, `六边形 ${n} 缺概率`);
      assert.ok(Math.abs(prob - 0.2) < 1e-9);
    }
    let sum = 0;
    for (const value of result.map.values()) sum += value;
    assert.ok(Math.abs(sum - bombNumber) < 1e-6);
  });

  it('矛盾检测：约束不可能满足时报告矛盾', () => {
    const geometry = createCubeGeometry(4);
    const grid = makeGrid(geometry.size);
    grid[5].isOpen = true;
    grid[5].count = 2;
    // 8 邻中 7 个已开，只剩 1 个未知格却要容 2 雷
    const neighbors = geometry.neighborsOf(5);
    for (const n of neighbors.slice(0, 7)) grid[n].isOpen = true;
    const result = computeProbabilities(grid, 0, 0, 8, {
      neighborsOf: (index: number) => geometry.neighborsOf(index),
    });
    assert.equal(result.hasContradiction, true);
  });

  it('缺省不传 neighborsOf 时保持矩形行为（现有调用零影响）', () => {
    // 3×3 矩形：中心 count=1，四角已开 → 四边各 1/4
    const grid = makeGrid(9);
    grid[4].isOpen = true;
    grid[4].count = 1;
    for (const idx of [0, 2, 6, 8]) grid[idx].isOpen = true;
    const result = computeProbabilities(grid, 3, 3, 1);
    for (const idx of [1, 3, 5, 7]) {
      const prob = result.map.get(idx);
      assert.ok(prob != null && Math.abs(prob - 0.25) < 1e-9);
    }
  });

  it('createForcedRefiner 接受 neighborsOf 选项并正常推进', () => {
    const geometry = createFootballGeometry();
    const grid = makeGrid(geometry.size);
    grid[0].isOpen = true;
    grid[0].count = 1;
    const refiner = createForcedRefiner(grid, 0, 0, new Set(), {
      neighborsOf: (index: number) => geometry.neighborsOf(index),
    });
    const step = refiner.step({ fuelNodes: 1000 });
    assert.equal(step.done, true);
    assert.ok(refiner.pending === 0);
  });
});
