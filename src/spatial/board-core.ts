import type { BoardGeometry } from '../geometry/types.ts';

// 立体棋盘对局核心：纯数据操作，无 DOM / Pinia 依赖，几何驱动。
// 与 2D gameStore 的关键差异：级联展开直接在数据层完成（渲染层 watch 后重绘纹理），
// 不经过组件实例命令式调用。

export type MarkState = 'none' | 'flag' | 'question';

export interface SpatialCell {
  index: number;
  isBomb: boolean;
  count: number;
  isOpen: boolean;
  isFlag: boolean;
  isQuestion: boolean;
  isUncovered: boolean;
}

export function createCells(size: number): SpatialCell[] {
  const cells: SpatialCell[] = [];
  for (let index = 0; index < size; index++) {
    cells.push({
      index,
      isBomb: false,
      count: 0,
      isOpen: false,
      isFlag: false,
      isQuestion: false,
      isUncovered: false,
    });
  }
  return cells;
}

// 按几何邻接逐格数雷（对全部格子计算，与 2D gameStore 语义一致）
export function computeCounts(
  cells: SpatialCell[],
  geometry: BoardGeometry,
): void {
  for (const cell of cells) {
    let count = 0;
    for (const n of geometry.neighborsOf(cell.index)) {
      if (cells[n].isBomb) count++;
    }
    cell.count = count;
  }
}

// 首击布雷：safeIndex 及其邻域为禁雷区，保证首击必为空白格（count === 0）；
// 禁雷后剩余容量不足时退化为仅排除 safeIndex 本身（与 2D doRealStart 一致）。
// random 可注入，便于测试。
export function placeMines(
  cells: SpatialCell[],
  geometry: BoardGeometry,
  bombNumber: number,
  safeIndex: number,
  random: () => number = Math.random,
): void {
  const forbidden = new Set<number>([safeIndex]);
  for (const n of geometry.neighborsOf(safeIndex)) forbidden.add(n);
  const canGuaranteeBlank = cells.length - forbidden.size >= bombNumber;
  const excludeSet = canGuaranteeBlank ? forbidden : new Set([safeIndex]);

  const candidates: number[] = [];
  for (let i = 0; i < cells.length; i++) {
    if (!excludeSet.has(i)) candidates.push(i);
  }
  // Fisher-Yates 洗牌后取前 bombNumber 个
  for (let i = candidates.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
  }
  const placeCount = Math.min(bombNumber, candidates.length);
  for (let i = 0; i < placeCount; i++) {
    cells[candidates[i]].isBomb = true;
  }
  computeCounts(cells, geometry);
}

// 级联展开分层（BFS 深度分层，供渲染做 25ms 涟漪）：只读不改 cells。
// 雷格永不入层；0 格向邻域传播。startIndex 需为非雷未开格。
export function revealLayers(
  geometry: BoardGeometry,
  cells: readonly SpatialCell[],
  startIndex: number,
): number[][] {
  const layers: number[][] = [];
  const start = cells[startIndex];
  if (!start || start.isBomb || start.isOpen) return layers;
  let frontier = [startIndex];
  const seen = new Set<number>(frontier);
  while (frontier.length) {
    layers.push([...frontier]);
    const next: number[] = [];
    for (const idx of frontier) {
      if (cells[idx].count !== 0) continue;
      for (const n of geometry.neighborsOf(idx)) {
        if (seen.has(n) || cells[n].isOpen || cells[n].isBomb) continue;
        seen.add(n);
        next.push(n);
      }
    }
    frontier = next;
  }
  return layers;
}

// 应用一层揭示：标记 isOpen（幂等），返回本次实际新开格数
export function applyReveal(cells: SpatialCell[], indices: number[]): number {
  let newly = 0;
  for (const idx of indices) {
    const cell = cells[idx];
    if (cell && !cell.isOpen && !cell.isBomb) {
      cell.isOpen = true;
      newly++;
    }
  }
  return newly;
}

// chord：已开数字格周围旗数 === count 时，返回可批量打开的未旗邻格；否则空
export function chordTargets(
  geometry: BoardGeometry,
  cells: readonly SpatialCell[],
  index: number,
): number[] {
  const cell = cells[index];
  if (!cell || !cell.isOpen || cell.count === 0) return [];
  let flags = 0;
  const targets: number[] = [];
  for (const n of geometry.neighborsOf(index)) {
    const neighbor = cells[n];
    if (neighbor.isOpen) continue;
    if (neighbor.isFlag) flags++;
    else targets.push(n);
  }
  return flags === cell.count ? targets : [];
}

export function isWin(
  cells: readonly SpatialCell[],
  bombNumber: number,
): boolean {
  let opened = 0;
  for (const cell of cells) {
    if (cell.isOpen) opened++;
  }
  return opened >= cells.length - bombNumber;
}

// 终局失败：翻开全部雷供展示，并同步踩雷格为已开（与 2D 一致）
export function uncoverAllBombs(
  cells: SpatialCell[],
  hitIndex: number | null,
): void {
  for (const cell of cells) {
    if (cell.isBomb) {
      cell.isUncovered = true;
      cell.isFlag = false;
      cell.isQuestion = false;
    }
  }
  if (hitIndex != null && cells[hitIndex]) cells[hitIndex].isOpen = true;
}

// 旗标三态循环；足球等小盘可禁用问号（两态）
export function nextMarkState(
  current: MarkState,
  allowQuestion: boolean,
): MarkState {
  if (current === 'none') return 'flag';
  if (current === 'flag') return allowQuestion ? 'question' : 'none';
  return 'none';
}
