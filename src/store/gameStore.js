import { defineStore } from 'pinia';
import { computed, nextTick, ref } from 'vue';
import { trackEvent } from '../analytics.js';
import { applySnapshot, encodeGridState } from '../board-replay.js';
import { Levels } from '../data/index.js';
import { fireWinConfetti } from '../utils/confetti.ts';
import { getNeighbors2D, placeMines2D } from '../utils/grid-2d.ts';
import {
  buildCellEfficiencyPayload,
  buildChordEfficiencyPayload,
  computeAverageEfficiency,
} from './efficiency-helper.ts';
import { useOperationRecordsStore } from './operationRecords.js';
import { useProbabilityStore } from './probabilityStore.js';

// 棋盘状态 + 对局流程：布雷、点开/插旗/双击、计时、快照、结算。
// 概率读数经 useProbabilityStore 懒获取（action 内调用，避免与 probabilityStore 循环初始化）。
// 子组件实例由模板函数 ref 按下标注册进 gridItemRefs，不经过模板传参：
// 模板表达式会自动解包 ref，把 ref 对象当参数传会拿到裸数组（曾导致级联展开全灭的回归）。
export const REVEAL_STEP_MS = 25; // 批量展开时每层涟漪的延迟

let interval = null;

export const useGameStore = defineStore('game', () => {
  const operationStore = useOperationRecordsStore();

  const isStart = ref(false); // 是否处于游戏状态
  const isRealStart = ref(false); // 是否真正开始游戏
  const isFailed = ref(null); // 失败了？
  const isSuccess = ref(null); // 成功了？
  const level = ref(localStorage.getItem('level') || 'Easy');
  const row = ref(Levels[level.value].row);
  const column = ref(Levels[level.value].column);
  const flagged = ref(0); // 标记的数量
  const opened = ref(0); // 点开的数量
  const timeCount = ref(0);

  const total = computed(() => row.value * column.value);
  const bombNumber = computed(() =>
    level.value === 'Custom'
      ? (total.value / 8) >> 0
      : Levels[level.value].bomb,
  );
  const gridStyle = computed(
    () => `--row:${row.value};--column:${column.value}`,
  );
  const grid = ref(null);

  // grid-item 组件实例注册表：模板用 :ref="(el) => setGridItemRef(el, index)" 收集，
  // action 直接读 gridItemRefs.value。函数 ref 在卸载时以 null 调用，守卫保留旧引用
  // （开局/切换难度时 doStart 仍需操作上一局的实例做 reset，与重构前闭包语义一致）。
  const gridItemRefs = ref([]);
  function setGridItemRef(el, index) {
    if (el) gridItemRefs.value[index] = el;
  }

  function getRowCol(index) {
    return { row: Math.floor(index / column.value), col: index % column.value };
  }

  function recordCellEfficiency(probStore, index, action, isFirstMove = false) {
    const payload = buildCellEfficiencyPayload({
      index,
      column: column.value,
      action,
      isFirstMove,
      displayedProbs: probStore.displayedProbs,
      bestProbs: probStore.bestProbs,
    });
    if (payload) operationStore.onRecordEfficiency(payload);
  }

  // 玩家动作完成后记录棋盘快照（setTimeout 确保同步连开链已结束）
  function scheduleSnapshot(action, cellIndex = null, extra = {}) {
    setTimeout(() => {
      if (!grid.value) return;
      operationStore.appendSnapshot({
        action,
        cellIndex,
        ...encodeGridState(grid.value),
        flaggedCount: flagged.value,
        openedCount: opened.value,
        clockSec: timeCount.value,
        row: row.value,
        column: column.value,
        bombNumber: bombNumber.value,
        ...extra,
      });
    }, 0);
  }

  // 回放：棋盘完整回到快照时刻（含旗数/开格数/计时器显示）
  function restoreToSnapshot(snap) {
    if (!snap || !grid.value) return;
    applySnapshot(grid.value, gridItemRefs.value, snap);
    if (snap.result === 'lose') {
      for (const gridItem of gridItemRefs.value) {
        gridItem.uncover();
      }
    }
    flagged.value = snap.flaggedCount;
    opened.value = snap.openedCount;
    timeCount.value = snap.clockSec;
    useProbabilityStore().bumpBoardVersion(); // 回放跳格：旧精算作废
  }

  // 导出本局完整数据（雷区 + 事件流 + 快照），便于复盘与 debug
  // version 由调用方传入，避免 store 直引 JSON 导致 node --test 失败
  async function handleDownloadReplay(version) {
    const { buildReplayJson, downloadReplayJson } = await import(
      '../replay-export.js'
    );
    const final = operationStore.findFinalSnapshot();
    const data = buildReplayJson({
      version,
      level: level.value,
      grid: grid.value,
      row: row.value,
      column: column.value,
      bombNumber: bombNumber.value,
      result: isSuccess.value ? 'win' : 'lose',
      startTimeStamp: operationStore.operationRecords.startTimeStamp,
      endTimeStamp: final?.clickTimestamp ?? Date.now(),
      operationEvents: operationStore.operationRecords.operationEvents,
      efficiencyEvents: operationStore.efficiencyEvents,
      snapshots: operationStore.snapshots,
    });
    downloadReplayJson(data);
    trackEvent('replay_download', {
      ops: operationStore.operationRecords.operationEvents.length,
      level: level.value,
    });
  }

  function doStart(event) {
    clearInterval(interval);
    isRealStart.value = false;
    isFailed.value = isSuccess.value = null;
    flagged.value = timeCount.value = opened.value = 0;
    useProbabilityStore().clearHint();
    operationStore.clearSelection();
    trackEvent('game_start', {
      action: event ? 'restart' : 'init',
      level: level.value,
    });
    grid.value = Array.from({ length: total.value }, (_, index) => ({
      index,
      isBomb: false,
      count: 0,
      isOpen: false,
      isFlag: false,
      isQuestion: false,
      isUncovered: false,
    }));
    isStart.value = true;
    if (event) {
      for (const gridItem of gridItemRefs.value) {
        gridItem.reset();
      }
    }
    operationStore.onFreshOperateRecords();
    useProbabilityStore().bumpBoardVersion();
  }

  function doRealStart(clickedIndex) {
    isRealStart.value = true;
    grid.value = placeMines2D(
      grid.value,
      row.value,
      column.value,
      bombNumber.value,
      clickedIndex,
    );
    interval = setInterval(() => {
      timeCount.value += 1;
    }, 1000);
    // 布雷完成、首格未开时的初始快照（同步记录，早于首格打开）
    operationStore.appendSnapshot({
      action: 'start',
      cellIndex: clickedIndex,
      ...encodeGridState(grid.value),
      flaggedCount: 0,
      openedCount: 0,
      clockSec: 0,
      row: row.value,
      column: column.value,
      bombNumber: bombNumber.value,
    });
    addEventListener('beforeunload', onBeforeUnload);
  }

  function doStop(success = false, failIndex = null) {
    clearInterval(interval);
    isFailed.value = !success;
    isSuccess.value = success;
    isStart.value = isRealStart.value = false;
    removeEventListener('beforeunload', onBeforeUnload);
    const avgEff = computeAverageEfficiency(operationStore.efficiencyEvents);
    if (success) {
      fireWinConfetti();
      for (const cell of grid.value) {
        if (!cell.isOpen) {
          cell.isFlag = true;
          cell.isQuestion = false;
        }
      }
      for (const gridItem of gridItemRefs.value) {
        gridItem?.markAsFlag?.();
      }
      flagged.value = bombNumber.value;
      trackEvent('game_win', {
        time_seconds: timeCount.value,
        avg_efficiency: avgEff,
        level: level.value,
      });
    } else {
      if (failIndex != null && grid.value[failIndex]) {
        grid.value[failIndex].isOpen = true;
      }
      for (const gridItem of gridItemRefs.value) {
        gridItem.uncover();
      }
      trackEvent('game_lose', {
        time_seconds: timeCount.value,
        avg_efficiency: avgEff,
        level: level.value,
      });
    }
    scheduleSnapshot('final', failIndex, { result: success ? 'win' : 'lose' });
    operationStore.onStopOperateRecords();
    trackEvent(success ? 'game_complete_win' : 'game_complete_lose', {
      time_seconds: timeCount.value,
      level: level.value,
    });
    useProbabilityStore().bumpBoardVersion();
  }

  function onMarkState(index, state) {
    if (!isStart.value) return;
    const prob = useProbabilityStore();
    const cell = grid.value?.[index];
    if (!cell || cell.isOpen) return;
    const prevFlag = cell.isFlag;
    cell.isFlag = state === 'flag';
    cell.isQuestion = state === 'question';
    // 插旗/拔旗评分（问号切换不评分，只记录操作节奏）
    if (isRealStart.value && (state === 'flag' || prevFlag)) {
      recordCellEfficiency(prob, index, state === 'flag' ? 'flag' : 'unflag');
    }
    flagged.value += (state === 'flag' ? 1 : 0) - (prevFlag ? 1 : 0);
    trackEvent(
      state === 'flag'
        ? 'flag_set'
        : state === 'question'
          ? 'flag_question'
          : 'flag_unset',
      { index, level: level.value },
    );
    scheduleSnapshot(
      state === 'flag' ? 'flag' : prevFlag ? 'unflag' : 'question',
      index,
    );
  }

  async function onOpen(item, index, delayMs = 0) {
    if (!isStart.value) return;
    const prob = useProbabilityStore();
    if (!isRealStart.value) {
      doRealStart(index);
      operationStore.onUpdateOperateRecords('');
      await nextTick();
      onOpen(grid.value[index], index);
      return;
    }

    // 仅玩家主动点开（delayMs===0）时计分；递归展开的空白连开不计分
    const isUserAction = delayMs === 0;
    if (isUserAction) {
      const isFirstMove = opened.value === 0 && flagged.value === 0;
      recordCellEfficiency(prob, index, 'open', isFirstMove);
      trackEvent('open_cell', {
        index,
        is_bomb: !!item.isBomb,
        level: level.value,
      });
    }

    if (item.isBomb) {
      prob.clearHintIfOpened(index);
      return doStop(false, index);
    }
    if (grid.value[index] && !grid.value[index].isOpen) {
      grid.value[index].isOpen = true;
    }
    prob.clearHintIfOpened(index);
    opened.value += 1;
    if (opened.value >= total.value - bombNumber.value) {
      return doStop(true, null);
    }
    openGridItem(item, index, delayMs);
    if (isUserAction) {
      scheduleSnapshot('open', index);
      prob.bumpBoardVersion();
    }
  }

  function onOpenAll(item, index) {
    if (!isStart.value || item.count === 0) return;
    const prob = useProbabilityStore();
    let count = 0;
    const items = [];
    const targetIndices = [];
    for (const idx of getNeighbors2D(index, row.value, column.value)) {
      const gridItem = gridItemRefs.value[idx];
      if (gridItem.isFlag) {
        count++;
      } else {
        items.push(gridItem);
        targetIndices.push(idx);
      }
    }
    if (count === item.count) {
      if (targetIndices.length) {
        operationStore.onRecordEfficiency(
          buildChordEfficiencyPayload({
            index,
            column: column.value,
            targetIndices,
            displayedProbs: prob.displayedProbs,
            bestProbs: prob.bestProbs,
          }),
        );
        trackEvent('chord_open', {
          center_index: index,
          opened_count: targetIndices.length,
          level: level.value,
        });
      }
      for (const gridItem of items) {
        gridItem.open();
        if (isFailed.value) return;
      }
      scheduleSnapshot('chord', index);
    }
  }

  function onLevelChange(newLevel) {
    localStorage.setItem('level', newLevel);
    level.value = newLevel;
    row.value = Levels[newLevel].row;
    column.value = Levels[newLevel].column;
    doStart(true);
    trackEvent('level_change', { new_level: newLevel, level: newLevel });
  }

  function openGridItem(item, index, delayMs = 0) {
    if (item.count) return;
    for (const idx of getNeighbors2D(index, row.value, column.value)) {
      gridItemRefs.value[idx].open(false, delayMs + REVEAL_STEP_MS);
    }
  }

  function onBeforeUnload(event) {
    event.preventDefault();
    event.returnValue = '';
  }

  return {
    isStart,
    isRealStart,
    isFailed,
    isSuccess,
    level,
    row,
    column,
    flagged,
    opened,
    timeCount,
    total,
    bombNumber,
    gridStyle,
    grid,
    gridItemRefs,
    setGridItemRef,
    getRowCol,
    scheduleSnapshot,
    restoreToSnapshot,
    handleDownloadReplay,
    doStart,
    doRealStart,
    doStop,
    onMarkState,
    onOpen,
    onOpenAll,
    onLevelChange,
    openGridItem,
    onBeforeUnload,
  };
});
