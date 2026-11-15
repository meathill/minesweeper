import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import type { BoardGeometry } from '../geometry/types.ts';
import {
  computeProbabilities,
  createForcedRefiner,
} from '../solver/probability.js';
import {
  applyReveal,
  chordTargets,
  createCells,
  isWin,
  nextMarkState,
  placeMines,
  revealLayers,
  uncoverAllBombs,
} from './board-core.ts';
import type { SpatialCell } from './board-core.ts';
import {
  createGeometry,
  getSpatialLevel,
  loadSpatialSelection,
  saveSpatialSelection,
} from './levels.ts';
import type { SpatialDifficulty, SpatialVariant } from './levels.ts';

// 立体棋盘对局状态（仅 /3d 页使用）：包装纯数据 board-core，
// 负责计时、级联涟漪调度（25ms/层）与概率求解接入。2D gameStore 不受影响。
export const REVEAL_STEP_MS = 25;

export const useSpatialStore = defineStore('spatial', () => {
  const initial = loadSpatialSelection();
  const variant = ref<SpatialVariant>(initial.variant);
  const difficulty = ref<SpatialDifficulty>(initial.difficulty);

  const geometry = ref<BoardGeometry | null>(null);
  const faceSize = ref(0);
  const cells = ref<SpatialCell[]>([]);
  const bombNumber = ref(0);

  const isStart = ref(false); // 对局进行中
  const isRealStart = ref(false); // 已布雷
  const isFailed = ref(false);
  const isSuccess = ref(false);
  const flagged = ref(0);
  const opened = ref(0);
  const timeCount = ref(0);

  // 渲染层 watch 此版本号重绘纹理；概率热力随对局刷新
  const boardVersion = ref(0);
  const probabilities = ref(new Map<number, number>());
  const isApproximate = ref(false);

  const total = computed(() => cells.value.length);
  const bombsLeft = computed(() => bombNumber.value - flagged.value);

  let timer: ReturnType<typeof setInterval> | null = null;
  let refinerToken = 0;
  let activeCascades = 0;

  function bump(): void {
    boardVersion.value++;
  }

  function clearTimer(): void {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
  }

  function start(
    nextVariant: SpatialVariant = variant.value,
    nextDifficulty: SpatialDifficulty = difficulty.value,
  ): void {
    clearTimer();
    refinerToken++;
    activeCascades = 0;
    if (nextVariant !== variant.value || nextDifficulty !== difficulty.value) {
      variant.value = nextVariant;
      difficulty.value = nextDifficulty;
      saveSpatialSelection(nextVariant, nextDifficulty);
    }
    const spec = getSpatialLevel(nextVariant, nextDifficulty);
    geometry.value = createGeometry(nextVariant, spec.faceSize);
    faceSize.value = spec.faceSize;
    cells.value = createCells(geometry.value.size);
    bombNumber.value = spec.bombNumber;
    isRealStart.value = false;
    isFailed.value = isSuccess.value = false;
    isStart.value = true;
    flagged.value = timeCount.value = opened.value = 0;
    probabilities.value = new Map();
    bump();
  }

  function realStart(safeIndex: number): void {
    isRealStart.value = true;
    placeMines(
      cells.value,
      geometry.value as BoardGeometry,
      bombNumber.value,
      safeIndex,
    );
    timer = setInterval(() => {
      timeCount.value++;
    }, 1000);
    bump();
    refreshProbabilities();
  }

  function finish(success: boolean, failIndex: number | null): void {
    clearTimer();
    refinerToken++;
    activeCascades = 0;
    isSuccess.value = success;
    isFailed.value = !success;
    isStart.value = isRealStart.value = false;
    if (success) {
      // 胜利：未开格即全部雷位，统一补旗
      for (const cell of cells.value) {
        if (!cell.isOpen) {
          cell.isFlag = true;
          cell.isQuestion = false;
        }
      }
      flagged.value = bombNumber.value;
    } else {
      uncoverAllBombs(cells.value, failIndex);
    }
    probabilities.value = new Map();
    bump();
  }

  // 级联涟漪：逐层延时应用，全部结束后刷新概率
  function scheduleReveal(layers: number[][]): void {
    if (!layers.length) return;
    activeCascades++;
    let remaining = layers.length;
    layers.forEach((layer, depth) => {
      setTimeout(() => {
        const newly = applyReveal(cells.value, layer);
        if (newly) {
          opened.value += newly;
          bump();
          if (isWin(cells.value, bombNumber.value)) {
            finish(true, null);
            return;
          }
        }
        remaining--;
        if (remaining === 0) {
          activeCascades--;
          if (activeCascades === 0 && isStart.value) refreshProbabilities();
        }
      }, depth * REVEAL_STEP_MS);
    });
  }

  function handleOpen(index: number): void {
    if (!isStart.value) return;
    const cell = cells.value[index];
    if (!cell || cell.isOpen || cell.isFlag) return;
    if (!isRealStart.value) {
      realStart(index);
      handleOpen(index);
      return;
    }
    if (cell.isBomb) {
      finish(false, index);
      return;
    }
    scheduleReveal(
      revealLayers(geometry.value as BoardGeometry, cells.value, index),
    );
  }

  function handleMark(index: number): void {
    if (!isStart.value) return;
    const cell = cells.value[index];
    if (!cell || cell.isOpen) return;
    const current = cell.isFlag
      ? 'flag'
      : cell.isQuestion
        ? 'question'
        : 'none';
    const prevFlag = cell.isFlag;
    const next = nextMarkState(current, variant.value === 'cube');
    cell.isFlag = next === 'flag';
    cell.isQuestion = next === 'question';
    flagged.value += (cell.isFlag ? 1 : 0) - (prevFlag ? 1 : 0);
    bump();
  }

  function handleChord(index: number): void {
    if (!isStart.value || !isRealStart.value) return;
    const cell = cells.value[index];
    if (!cell || !cell.isOpen) return;
    const targets = chordTargets(
      geometry.value as BoardGeometry,
      cells.value,
      index,
    );
    for (const target of targets) {
      if (cells.value[target].isBomb) {
        finish(false, target);
        return;
      }
    }
    const geo = geometry.value as BoardGeometry;
    for (const target of targets) {
      scheduleReveal(revealLayers(geo, cells.value, target));
    }
  }

  function refreshProbabilities(): void {
    if (!isRealStart.value || !isStart.value) return;
    const geo = geometry.value as BoardGeometry;
    const result = computeProbabilities(cells.value, 0, 0, bombNumber.value, {
      neighborsOf: (index: number) => geo.neighborsOf(index),
    });
    probabilities.value = result.map;
    isApproximate.value = result.isApproximate;
    // 大分量近似结果交给后台精算，逐批落盘
    refinerToken++;
    const token = refinerToken;
    const refiner = createForcedRefiner(cells.value, 0, 0, new Set(), {
      neighborsOf: (index: number) => geo.neighborsOf(index),
    });
    const stepRefiner = (): void => {
      if (token !== refinerToken) return;
      const step = refiner.step({ fuelNodes: 80000, wallMs: 24 });
      if (step.newly.size) {
        for (const [index, value] of step.newly) {
          probabilities.value.set(index, value);
        }
        bump();
      }
      if (!step.done) scheduleIdle(stepRefiner);
    };
    scheduleIdle(stepRefiner);
  }

  function scheduleIdle(fn: () => void): void {
    const ric = (
      globalThis as {
        requestIdleCallback?: (cb: () => void) => number;
      }
    ).requestIdleCallback;
    if (ric) ric(fn);
    else setTimeout(fn, 16);
  }

  return {
    variant,
    difficulty,
    geometry,
    faceSize,
    cells,
    bombNumber,
    isStart,
    isRealStart,
    isFailed,
    isSuccess,
    flagged,
    opened,
    timeCount,
    total,
    bombsLeft,
    boardVersion,
    probabilities,
    isApproximate,
    start,
    handleOpen,
    handleMark,
    handleChord,
    refreshProbabilities,
  };
});
