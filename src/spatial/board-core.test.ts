import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createCubeGeometry } from '../geometry/cube.ts';
import { createFootballGeometry } from '../geometry/football.ts';
import type { BoardGeometry } from '../geometry/types.ts';
import {
  applyReveal,
  chordTargets,
  computeCounts,
  createCells,
  isWin,
  nextMarkState,
  placeMines,
  revealLayers,
  uncoverAllBombs,
} from './board-core.ts';
import { createGeometry, getSpatialLevel } from './levels.ts';

// 固定随机源：可复现布雷
function createSeededRng(seed = 42): () => number {
  let state = seed >>> 0;
  return function nextRandom(): number {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ 0;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('levels 难度配置', () => {
  it('六档预设的几何规模与雷数符合设计', () => {
    for (const spec of ['easy', 'medium', 'hard'] as const) {
      const cube = getSpatialLevel('cube', spec);
      assert.equal(
        createGeometry('cube', cube.faceSize).size,
        cube.faceSize ** 2 * 6,
      );
      assert.ok(cube.bombNumber < cube.faceSize ** 2 * 6);
      const football = getSpatialLevel('football', spec);
      assert.equal(createGeometry('football', 0).size, 32);
      assert.ok(football.bombNumber < 32);
    }
    assert.equal(getSpatialLevel('cube', 'hard').bombNumber, 99);
    assert.equal(getSpatialLevel('cube', 'easy').faceSize, 4);
  });
});

describe('board-core 布雷', () => {
  it('首击及邻域禁雷，雷数正确', () => {
    const geometry = createCubeGeometry(4);
    const cells = createCells(geometry.size);
    placeMines(cells, geometry, 12, 0, createSeededRng());
    assert.equal(cells.filter((c) => c.isBomb).length, 12);
    // 首击格及其全部邻居必须无雷（保证首击空白）
    const safe = new Set([0, ...geometry.neighborsOf(0)]);
    for (const idx of safe) {
      assert.equal(cells[idx].isBomb, false, `禁雷区格子 ${idx} 出现雷`);
    }
  });

  it('数雷与几何邻接一致：单雷在角格 47 时恰其 7 邻为 1', () => {
    const geometry = createCubeGeometry(4);
    const cells = createCells(geometry.size);
    cells[47].isBomb = true;
    computeCounts(cells, geometry);
    for (const cell of cells) {
      const expected = geometry.neighborsOf(47).includes(cell.index) ? 1 : 0;
      assert.equal(cell.count, expected, `格子 ${cell.index} count 异常`);
    }
  });

  it('容量不足时退化为仅排除首击格', () => {
    const geometry = createCubeGeometry(4);
    const cells = createCells(geometry.size);
    // 96 格：首击格度 7 → 禁雷区 8 格，容量 88 < 90 → 退化
    placeMines(cells, geometry, 90, 0, createSeededRng());
    assert.equal(cells.filter((c) => c.isBomb).length, 90);
    assert.equal(cells[0].isBomb, false);
  });
});

describe('board-core 级联展开', () => {
  // 单雷盘：雷在右面角格 47（立方体顶点 x=1,y=1,z=−1），其余无雷
  function singleBombBoard(): {
    geometry: BoardGeometry;
    cells: ReturnType<typeof createCells>;
  } {
    const geometry = createCubeGeometry(4);
    const cells = createCells(geometry.size);
    cells[47].isBomb = true;
    for (const n of geometry.neighborsOf(47)) cells[n].count++;
    return { geometry, cells };
  }

  it('层 0 为首击格，雷格永不入层', () => {
    const { geometry, cells } = singleBombBoard();
    const layers = revealLayers(geometry, cells, 0);
    assert.deepEqual(layers[0], [0]);
    for (const layer of layers) {
      for (const idx of layer) {
        assert.equal(cells[idx].isBomb, false);
      }
    }
  });

  it('级联跨棱传播：前面 0 格涟漪波及底/左/顶/后面', () => {
    const { geometry, cells } = singleBombBoard();
    const layers = revealLayers(geometry, cells, 0);
    const revealed = new Set(layers.flat());
    // n=4 时各面基址：右 32、左 48、顶 64、底 80
    // 跨面样本：底 (0,0)=80、左 (0,3)=51、顶 (0,3)=67、后 (3,1)=29
    for (const idx of [80, 51, 67, 29]) {
      assert.ok(revealed.has(idx), `跨面格子 ${idx} 未被级联波及`);
    }
    // 单雷盘上 0 格完全连通：除雷格本身全部翻开（含作为边界的数字格）
    assert.equal(revealed.size, 95);
  });

  it('分层性质：第 N 层每格必与第 N−1 层的 0 格相邻', () => {
    const geometry = createCubeGeometry(4);
    const cells = createCells(geometry.size);
    placeMines(cells, geometry, 12, 0, createSeededRng());
    const layers = revealLayers(geometry, cells, 0);
    for (let depth = 1; depth < layers.length; depth++) {
      for (const idx of layers[depth]) {
        const hasZeroParent = layers[depth - 1].some(
          (parent) =>
            cells[parent].count === 0 &&
            geometry.neighborsOf(parent).includes(idx),
        );
        assert.ok(hasZeroParent, `第 ${depth} 层格子 ${idx} 无 0 格父级`);
      }
    }
  });

  it('边界数字格随级联翻开：count>0 邻格入层但不继续传播', () => {
    const geometry = createCubeGeometry(4);
    const cells = createCells(geometry.size);
    // 右面（face 2）列 2、3 全部布雷（8 雷）：右面第 1 列是 count>0 的边界
    for (let r = 0; r < 4; r++) {
      for (const c of [2, 3]) cells[32 + r * 4 + c].isBomb = true;
    }
    computeCounts(cells, geometry);
    const layers = revealLayers(geometry, cells, 0);
    const revealed = new Set(layers.flat());
    // 右面第 1 列（33/37/41/45）作为边界数字格被翻开
    for (const idx of [33, 37, 41, 45]) {
      assert.ok(revealed.has(idx), `边界数字格 ${idx} 应被翻开`);
    }
    // 雷格永不入层；第 2 列之后无 0 格可传播
    for (const layer of layers) {
      for (const idx of layer) assert.equal(cells[idx].isBomb, false);
    }
    for (const idx of [0, 15, 48, 80, 32]) {
      assert.ok(revealed.has(idx), `格子 ${idx} 未被级联波及`);
    }
    assert.equal(applyReveal(cells, layers.flat()), revealed.size);
    // 本局级联恰好开满全部 88 个非雷格，应判胜
    assert.equal(isWin(cells, 8), true);
  });

  it('被雷圈死的数字格不被级联波及', () => {
    const geometry = createCubeGeometry(4);
    const cells = createCells(geometry.size);
    // 前面 (1,1)=5 的全部 8 邻布雷：格子 5 被 8 雷包围，count=8，级联不可达
    for (const n of geometry.neighborsOf(5)) cells[n].isBomb = true;
    computeCounts(cells, geometry);
    assert.equal(cells[5].count, 8);
    const layers = revealLayers(geometry, cells, 48); // 从左面远端 0 格开局
    const revealed = new Set(layers.flat());
    assert.equal(revealed.has(5), false, '被圈死的格子 5 不应被波及');
    for (const n of geometry.neighborsOf(5)) {
      assert.equal(revealed.has(n), false, `雷格 ${n} 不应入层`);
    }
    assert.equal(revealed.size, 96 - 8 - 1);
  });
});

describe('board-core chord 与旗标', () => {
  it('旗数等于 count 时返回未旗邻格，否则返回空', () => {
    const geometry: BoardGeometry = createFootballGeometry();
    const cells = createCells(geometry.size);
    const center = 12; // 任意六边形
    cells[center].isOpen = true;
    cells[center].count = 3;
    const neighbors = geometry.neighborsOf(center);
    for (const n of neighbors.slice(0, 3)) cells[n].isFlag = true;
    const targets = chordTargets(geometry, cells, center);
    assert.deepEqual([...targets].sort(), [...neighbors.slice(3)].sort());
    cells[neighbors[4]].isFlag = true; // 旗数 4 ≠ count 3
    assert.deepEqual(chordTargets(geometry, cells, center), []);
  });

  it('未开格 / 0 格不支持 chord', () => {
    const geometry = createCubeGeometry(4);
    const cells = createCells(geometry.size);
    assert.deepEqual(chordTargets(geometry, cells, 0), []);
    cells[5].isOpen = true;
    cells[5].count = 0;
    assert.deepEqual(chordTargets(geometry, cells, 5), []);
  });

  it('旗标循环：魔方三态、足球两态', () => {
    assert.equal(nextMarkState('none', true), 'flag');
    assert.equal(nextMarkState('flag', true), 'question');
    assert.equal(nextMarkState('question', true), 'none');
    assert.equal(nextMarkState('none', false), 'flag');
    assert.equal(nextMarkState('flag', false), 'none');
  });
});

describe('board-core 胜负', () => {
  it('开满全部非雷格判胜', () => {
    const geometry = createCubeGeometry(4);
    const cells = createCells(geometry.size);
    cells[47].isBomb = true;
    for (const cell of cells) cell.isOpen = !cell.isBomb;
    assert.equal(isWin(cells, 1), true);
    cells[10].isOpen = false;
    assert.equal(isWin(cells, 1), false);
  });

  it('终局失败：全部雷翻开并复位旗标，踩雷格同步已开', () => {
    const geometry = createCubeGeometry(4);
    const cells = createCells(geometry.size);
    cells[47].isBomb = true;
    cells[50].isBomb = true;
    cells[47].isFlag = true;
    uncoverAllBombs(cells, 47);
    assert.equal(cells.filter((c) => c.isUncovered).length, 2);
    assert.equal(cells[47].isFlag, false);
    assert.equal(cells[47].isOpen, true);
    assert.equal(cells[50].isOpen, false);
    assert.equal(cells[50].isUncovered, true);
  });
});
