import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { createPinia, setActivePinia } from 'pinia';
import { nextTick } from 'vue';
import {
  buildCellEfficiencyPayload,
  buildChordEfficiencyPayload,
  computeAverageEfficiency,
} from './store/efficiency-helper.ts';
import { useGameStore } from './store/gameStore.js';
import { useLearningStore } from './store/learningStore.js';
import { useProbabilityStore } from './store/probabilityStore.js';

function stubLocalStorage(initial: Record<string, string> = {}) {
  const map = new Map<string, string>(Object.entries(initial));
  globalThis.localStorage = {
    getItem: (k: string) => (map.has(k) ? (map.get(k) as string) : null),
    setItem: (k: string, v: string) => void map.set(k, String(v)),
    removeItem: (k: string) => void map.delete(k),
    clear: () => void map.clear(),
    key: () => null,
    length: 0,
  };
  return map;
}

beforeEach(() => {
  stubLocalStorage();
  globalThis.addEventListener ??= (() => {}) as typeof addEventListener;
  globalThis.removeEventListener ??= (() => {}) as typeof removeEventListener;
  setActivePinia(createPinia());
});

describe('learningStore - 学习模式持久化与旧配置迁移', () => {
  it('默认全关，切换状态后持久化至 localStorage', async () => {
    const store = useLearningStore();
    assert.equal(store.showProbability, false);
    assert.equal(store.showPercent, false);
    assert.equal(store.showFraction, false);

    store.showProbability = true;
    store.showPercent = true;
    store.showFraction = true;
    await nextTick();

    assert.equal(localStorage.getItem('learningMode'), '1');
    assert.equal(localStorage.getItem('showPercent'), '1');
    assert.equal(localStorage.getItem('showFraction'), '1');
  });

  it('兼容旧版 probDisplay=percent / fraction 自动迁移', () => {
    stubLocalStorage({ probDisplay: 'fraction' });
    setActivePinia(createPinia());
    const store = useLearningStore();
    assert.equal(store.showFraction, true);
    assert.equal(store.showPercent, false);
  });
});

describe('probabilityStore - 实时概率、提示选格与版本生命周期', () => {
  it('未布雷开局前概率为空，handleHint 安全跳过', () => {
    const game = useGameStore();
    const prob = useProbabilityStore();
    game.doStart(null);

    assert.equal(prob.probabilities.size, 0);
    assert.equal(prob.getProbability(0), null);
    assert.deepEqual(prob.bestProbs, { pMin: null, pMax: null });
    prob.handleHint();
    assert.equal(prob.hintIndex, null);
  });

  it('开局后计算未开格概率，插旗不触发重算，提示优先命中最低概率未旗格', () => {
    const game = useGameStore();
    const prob = useProbabilityStore();
    game.doStart(null);
    game.doRealStart(40);
    // 手动打开首击安全格，触发响应式概率求解
    game.grid[40].isOpen = true;
    game.opened = 1;

    const initialMap = prob.probabilities;
    assert.ok(initialMap.size > 0);
    assert.equal(initialMap.has(40), false);
    assert.ok(prob.bestProbs.pMin !== null && prob.bestProbs.pMax !== null);

    // 插旗不改变概率约束结果引用
    const unopenedIdx = game.grid.findIndex(
      (c: { isOpen: boolean }) => !c.isOpen,
    );
    game.onMarkState(unopenedIdx, 'flag');
    assert.equal(prob.probabilities, initialMap);

    // handleHint 命中最低概率的未开未旗格，并递增闪烁 key
    prob.handleHint();
    const hinted = prob.hintIndex;
    assert.notEqual(hinted, null);
    assert.equal(prob.hintFlashKey, 1);
    assert.equal(game.grid[hinted].isOpen, false);
    assert.equal(game.grid[hinted].isFlag, false);

    // 打开无关格不清除提示，打开提示格才清除
    prob.clearHintIfOpened((hinted + 1) % 81);
    assert.equal(prob.hintIndex, hinted);
    prob.clearHintIfOpened(hinted);
    assert.equal(prob.hintIndex, null);

    prob.handleHint();
    assert.notEqual(prob.hintIndex, null);
    const vBefore = prob.boardVersion;
    prob.bumpBoardVersion();
    assert.equal(prob.boardVersion, vBefore + 1);
    prob.clearHint();
    assert.equal(prob.hintIndex, null);
    game.doStop(false, null);
  });
});

describe('efficiency-helper - 操作效率装配计算', () => {
  it('computeAverageEfficiency 处理空数组与多事件均值格式化', () => {
    assert.equal(computeAverageEfficiency([]), null);
    assert.equal(
      computeAverageEfficiency([{ score10: 10 }, { score10: 7.5 }]),
      '8.8',
    );
  });

  it('buildCellEfficiencyPayload 与 buildChordEfficiencyPayload 覆盖首步、常规与无约束分支', () => {
    const probs = new Map<number, number>([
      [1, 0],
      [2, 0.25],
      [3, 1],
    ]);
    const best = { pMin: 0, pMax: 1 };

    const firstMove = buildCellEfficiencyPayload({
      index: 10,
      column: 9,
      action: 'open',
      isFirstMove: true,
      displayedProbs: probs,
      bestProbs: best,
    });
    assert.equal(firstMove?.score, 1);
    assert.equal(firstMove?.row, 1);
    assert.equal(firstMove?.col, 1);

    const suboptimalOpen = buildCellEfficiencyPayload({
      index: 2,
      column: 9,
      action: 'open',
      displayedProbs: probs,
      bestProbs: best,
    });
    assert.equal(suboptimalOpen?.score, 0.5);

    const missingFallback = buildCellEfficiencyPayload({
      index: 99,
      column: 9,
      action: 'flag',
      displayedProbs: probs,
      bestProbs: { pMin: null, pMax: null },
    });
    assert.equal(missingFallback?.score, 1);

    const chord = buildChordEfficiencyPayload({
      index: 11,
      column: 9,
      targetIndices: [1, 2],
      displayedProbs: probs,
      bestProbs: best,
    });
    assert.equal(chord.action, 'chord');
    assert.equal(chord.score, 1);
    assert.equal(chord.prob, 0.125);
  });
});
