export { probRgba } from '../utils/probability-display.ts';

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

export interface PaintOptions {
  /** 学习模式：未开格叠加热力色 */
  readonly probabilities?: ReadonlyMap<number, number>;
  readonly darkScheme: boolean;
}
