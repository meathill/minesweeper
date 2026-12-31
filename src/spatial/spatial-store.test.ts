import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createPinia, setActivePinia } from 'pinia';
import { computeCounts } from './board-core.ts';
import { useSpatialStore } from './spatialStore.ts';

// node --test 无 localStorage：给最小 stub
function stubLocalStorage() {
  const map = new Map<string, string>();
  globalThis.localStorage = {
    getItem: (key: string) =>
      (map.has(key) ? map.get(key) : null) as string | null,
    setItem: (key: string, value: string) => void map.set(key, String(value)),
    removeItem: (key: string) => void map.delete(key),
    clear: () => void map.clear(),
  };
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// 确定性伪随机生成器：避免 32 格小盘随机布雷偶发首击一杆清台导致后续操作断言波动
function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

beforeEach(() => {
  stubLocalStorage();
  setActivePinia(createPinia());
});

// 兜底清理：终局结算会清计时器；未终局的对局重开一次以停表，防止挂住进程
afterEach(() => {
  const store = useSpatialStore();
  if (store.isStart) store.start();
});

describe('spatialStore', () => {
  it('start 初始化魔方简单盘', () => {
    const store = useSpatialStore();
    store.start('cube', 'easy');
    assert.equal(store.cells.length, 96);
    assert.equal(store.bombNumber, 12);
    assert.equal(store.isStart, true);
    assert.equal(store.isRealStart, false);
    assert.equal(store.faceSize, 4);
    assert.equal(store.bombsLeft, 12);
  });

  it('首击布雷并级联展开，首击区安全', async () => {
    const store = useSpatialStore();
    store.start('cube', 'easy');
    store.handleOpen(0);
    assert.equal(store.isRealStart, true);
    assert.equal(store.cells.filter((c) => c.isBomb).length, 12);
    const safe = new Set([0, ...store.geometry!.neighborsOf(0)]);
    for (const index of safe) {
      assert.equal(store.cells[index].isBomb, false);
    }
    await sleep(400);
    assert.ok(store.opened >= 1);
    assert.equal(store.cells[0].isOpen, true);
    assert.equal(store.isStart, true);
    // 概率热力已刷新且取值合法
    for (const value of store.probabilities.values()) {
      assert.ok(value >= 0 && value <= 1);
    }
    assert.ok(store.probabilities.size > 0);
    store.start(); // 清理计时器
  });

  it('变体/难度切换与持久化', () => {
    const store = useSpatialStore();
    store.start('football', 'hard');
    assert.equal(store.cells.length, 32);
    assert.equal(store.bombNumber, 8);
    assert.equal(store.variant, 'football');
    assert.equal(localStorage.getItem('3d-variant'), 'football');
    assert.equal(localStorage.getItem('3d-difficulty'), 'hard');
    const fresh = useSpatialStore();
    fresh.start();
    assert.equal(fresh.variant, 'football');
    assert.equal(fresh.difficulty, 'hard');
  });

  it('踩雷判负：全部雷翻开、概率清空', async (t) => {
    t.mock.method(Math, 'random', createSeededRandom(11));
    const store = useSpatialStore();
    store.start('football', 'medium');
    store.handleOpen(0);
    await sleep(300);
    assert.equal(store.isRealStart, true);
    const bombIndex = store.cells.findIndex((c) => c.isBomb);
    assert.ok(bombIndex > 0);
    store.handleOpen(bombIndex);
    assert.equal(store.isFailed, true);
    assert.equal(store.isStart, false);
    assert.equal(store.cells.filter((c) => c.isUncovered).length, 6);
    assert.equal(store.probabilities.size, 0);
  });

  it('旗标：魔方三态循环、足球两态', () => {
    const store = useSpatialStore();
    store.start('cube', 'easy');
    store.handleMark(5);
    assert.equal(store.cells[5].isFlag, true);
    store.handleMark(5);
    assert.equal(store.cells[5].isQuestion, true);
    store.handleMark(5);
    assert.equal(store.cells[5].isFlag, false);
    assert.equal(store.cells[5].isQuestion, false);
    store.handleMark(5);
    assert.equal(store.flagged, 1);
    store.start('football', 'easy');
    store.handleMark(3);
    assert.equal(store.cells[3].isFlag, true);
    store.handleMark(3);
    assert.equal(store.cells[3].isFlag, false);
  });

  it('chord：旗数匹配时批量翻开其余邻居', async () => {
    const store = useSpatialStore();
    store.start('cube', 'easy');
    store.handleOpen(0);
    await sleep(400);
    assert.equal(store.isStart, true);
    // 重置为确定盘面：雷放在右面远端，格 12 已开 count=1
    for (const cell of store.cells) {
      cell.isBomb = false;
      cell.count = 0;
      cell.isOpen = false;
      cell.isFlag = false;
      cell.isQuestion = false;
    }
    const geometry = store.geometry!;
    const neighbors = geometry.neighborsOf(12);
    store.cells[12].isOpen = true;
    store.cells[neighbors[0]].isBomb = true;
    computeCounts(store.cells, geometry);
    store.opened = 1;
    store.handleMark(neighbors[0]); // 给雷格插旗：旗数 1 === count 1，其余邻居视为安全
    assert.equal(store.cells[neighbors[0]].isFlag, true);
    store.handleChord(12);
    await sleep(300);
    for (const n of neighbors.slice(1)) {
      assert.equal(store.cells[n].isOpen, true, `chord 后格子 ${n} 应已翻开`);
    }
    store.start(); // 清理计时器
  });

  it('胜利：开满非雷格自动补旗并结算', async (t) => {
    t.mock.method(Math, 'random', createSeededRandom(7));
    const store = useSpatialStore();
    store.start('football', 'easy'); // 32 格 4 雷
    store.handleOpen(0);
    await sleep(300);
    assert.equal(store.isRealStart, true);
    // 开满除最后一格外的全部非雷格，最后一格由 handleOpen 触发胜利结算
    const lastOpenIndex = store.cells.findIndex((c) => !c.isBomb && !c.isOpen);
    assert.ok(lastOpenIndex >= 0);
    for (const cell of store.cells) {
      if (!cell.isBomb && cell.index !== lastOpenIndex) cell.isOpen = true;
    }
    store.handleOpen(lastOpenIndex);
    await sleep(150);
    assert.equal(store.isSuccess, true);
    assert.equal(store.isStart, false);
    assert.equal(store.flagged, 4);
    assert.equal(store.cells.filter((c) => c.isFlag).length, 4);
  });
});
