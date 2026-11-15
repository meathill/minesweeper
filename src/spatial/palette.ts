// 立体棋盘绘制配色：与 2D grid-item 的数字色 / 概率热力色保持一致
export interface PaintableCell {
  isOpen: boolean;
  isFlag: boolean;
  isQuestion: boolean;
  isBomb: boolean;
  count: number;
  isUncovered: boolean;
}

export const NUMBER_COLORS: readonly string[] = [
  '', // 占位：count 从 1 开始
  '#2b6cdf', // 1 蓝
  '#2e9e44', // 2 绿
  '#e23c3c', // 3 红
  '#24408e', // 4 藏青
  '#e07800', // 5 橙
  '#7a8400', // 6 橄榄
  '#8340c0', // 7 紫
  '#4a4a4a', // 8
];

// 暗色方案（prefers-color-scheme: dark）
export const NUMBER_COLORS_DARK: readonly string[] = [
  '',
  '#60a5fa',
  '#4ade80',
  '#f87171',
  '#93c5fd',
  '#fb923c',
  '#a3e635',
  '#c084fc',
  '#9ca3af',
];

// 0 绿 → 0.5 黄 → 1 红，75% alpha（与 grid-item probColor 同一实现）
export function probRgba(p: number): string {
  const alpha = 0.75;
  let r: number;
  let g: number;
  let b: number;
  if (p <= 0.5) {
    const t = p / 0.5;
    r = Math.round(34 + (234 - 34) * t);
    g = Math.round(197 + (179 - 197) * t);
    b = Math.round(94 + (8 - 94) * t);
  } else {
    const t = (p - 0.5) / 0.5;
    r = Math.round(234 + (239 - 234) * t);
    g = Math.round(179 + (68 - 179) * t);
    b = Math.round(8 + (68 - 8) * t);
  }
  return `rgba(${r},${g},${b},${alpha})`;
}

export interface PaintOptions {
  /** 学习模式：未开格叠加热力色 */
  readonly probabilities?: ReadonlyMap<number, number>;
  readonly darkScheme: boolean;
}
