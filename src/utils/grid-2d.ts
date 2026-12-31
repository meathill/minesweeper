export interface GridCell2D {
  isBomb: boolean;
  count: number;
}

export function getNeighbors2D(
  index: number,
  row: number,
  column: number,
): number[] {
  const x = index % column;
  const y = Math.floor(index / column);
  const neighbors: number[] = [];
  for (let r = Math.max(0, y - 1); r < Math.min(y + 2, row); r++) {
    for (let c = Math.max(0, x - 1); c < Math.min(x + 2, column); c++) {
      if (r === y && c === x) continue;
      neighbors.push(r * column + c);
    }
  }
  return neighbors;
}

export function placeMines2D<T extends GridCell2D>(
  cells: readonly T[],
  row: number,
  column: number,
  bombNumber: number,
  clickedIndex: number,
  random: () => number = Math.random,
): T[] {
  const total = cells.length;
  const forbidden = new Set<number>([
    clickedIndex,
    ...getNeighbors2D(clickedIndex, row, column),
  ]);
  const canGuaranteeBlank = total - forbidden.size >= bombNumber;
  const excludeSet = canGuaranteeBlank
    ? forbidden
    : new Set<number>([clickedIndex]);

  const candidates: number[] = [];
  for (let i = 0; i < total; i++) {
    if (!excludeSet.has(i)) candidates.push(i);
  }
  for (let i = candidates.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
  }

  const bombSet = new Set<number>(
    candidates.slice(0, Math.min(bombNumber, candidates.length)),
  );

  return cells.map((item, index) => {
    const isBomb = bombSet.has(index);
    let count = 0;
    for (const neighborIdx of getNeighbors2D(index, row, column)) {
      if (bombSet.has(neighborIdx)) count++;
    }
    return {
      ...item,
      isBomb,
      count,
    };
  });
}
