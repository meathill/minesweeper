import { scoreForAction } from '../solver/probability.js';

export type CellEfficiencyAction = 'open' | 'flag' | 'unflag';

export interface BestProbs {
  pMin: number | null;
  pMax: number | null;
}

export interface EfficiencyRecordPayload {
  index: number;
  row: number;
  col: number;
  prob: number;
  pMin: number;
  pMax: number;
  score: number;
  action: CellEfficiencyAction | 'chord';
}

export function computeAverageEfficiency(
  events: readonly { score10: number }[],
): string | null {
  if (!events.length) return null;
  const total = events.reduce((sum, item) => sum + item.score10, 0);
  return (total / events.length).toFixed(1);
}

export function buildCellEfficiencyPayload(params: {
  index: number;
  column: number;
  action: CellEfficiencyAction;
  isFirstMove?: boolean;
  displayedProbs: ReadonlyMap<number, number>;
  bestProbs: BestProbs;
}): EfficiencyRecordPayload | null {
  const {
    index,
    column,
    action,
    isFirstMove = false,
    displayedProbs,
    bestProbs,
  } = params;
  const row = Math.floor(index / column);
  const col = index % column;

  if (isFirstMove) {
    return {
      index,
      row,
      col,
      prob: 0,
      pMin: 0,
      pMax: 0,
      score: 1,
      action,
    };
  }

  const prob = displayedProbs.get(index);
  const { pMin, pMax } = bestProbs;
  if (prob != null && pMin != null && pMax != null) {
    const score = scoreForAction({ prob, pMin, pMax, action });
    if (score == null) return null;
    return {
      index,
      row,
      col,
      prob,
      pMin,
      pMax,
      score,
      action,
    };
  }

  // 孤立或无约束时视为最优
  return {
    index,
    row,
    col,
    prob: prob ?? 0,
    pMin: pMin ?? 0,
    pMax: pMax ?? 0,
    score: 1,
    action,
  };
}

export function buildChordEfficiencyPayload(params: {
  index: number;
  column: number;
  targetIndices: readonly number[];
  displayedProbs: ReadonlyMap<number, number>;
  bestProbs: BestProbs;
}): EfficiencyRecordPayload {
  const { index, column, targetIndices, displayedProbs, bestProbs } = params;
  const avgProb =
    targetIndices.reduce(
      (sum, targetIdx) => sum + (displayedProbs.get(targetIdx) ?? 0),
      0,
    ) / targetIndices.length;
  return {
    index,
    row: Math.floor(index / column),
    col: index % column,
    prob: avgProb,
    pMin: bestProbs.pMin ?? 0,
    pMax: bestProbs.pMax ?? 0,
    score: 1,
    action: 'chord',
  };
}
