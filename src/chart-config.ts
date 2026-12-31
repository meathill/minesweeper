import { formatTimeLabel } from './chart-data.js';

// 桶计数换算 RPM：桶宽 6s，×60/6
export const RPM_FACTOR = 10;

// x 轴刻度随窗口宽度自适应细化
export const TICK_STEPS_SEC = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600] as const;

export interface ChartBucketPoint {
  interval: number;
  openSave: number;
  flag: number;
}

export interface ChartEventPoint {
  x: number;
  y: number;
  _y0?: number;
  index?: number;
  row?: number;
  col?: number;
  prob?: number;
  score10?: number;
  action?: string;
  flagState?: string;
  clickTimestamp?: number;
}

export interface TooltipRawPoint {
  index?: number;
  row?: number;
  col?: number;
  prob?: number;
  _y0?: number;
  score10?: number;
  action?: string;
  flagState?: string;
}

export interface TooltipItemContext {
  parsed: { x: number; y: number };
  raw: TooltipRawPoint;
  dataset: {
    label?: string;
    yAxisID?: string;
  };
}

export interface ChartHitElement {
  datasetIndex: number;
  index: number;
}

export interface ChartInstanceLike {
  getElementsAtEventForMode?: (
    event: unknown,
    mode: string,
    options: { intersect: boolean },
    useFinalPosition: boolean,
  ) => ChartHitElement[] | null | undefined;
}

export function computeTickStep(
  windowSec: readonly [number, number],
  isMinuteScale: boolean,
): number {
  const widthSec = Math.max(windowSec[1] - windowSec[0], 1);
  const step = TICK_STEPS_SEC.find((s) => s >= widthSec / 10) ?? 600;
  return isMinuteScale ? step / 60 : step;
}

export function formatChartTooltipTitle(
  items: readonly { parsed: { x: number } }[],
  isMinuteScale: boolean,
): string {
  if (!items.length) return '';
  const x = items[0].parsed.x;
  const sec = isMinuteScale ? x * 60 : x;
  return formatTimeLabel(sec);
}

export function formatChartTooltipLabel(
  ctx: TooltipItemContext,
  mineProbLabel: string,
): string {
  const v = ctx.parsed.y;
  const raw = ctx.raw ?? {};
  const label = ctx.dataset.label ?? '';
  const coord =
    raw.row != null
      ? ` (#${raw.index} ${raw.row},${raw.col})`
      : raw.index != null
        ? ` #${raw.index}`
        : '';

  if (ctx.dataset.yAxisID === 'y1') {
    if (label === mineProbLabel) {
      const pct =
        raw.prob != null
          ? `${(raw.prob * 100).toFixed(1)}%`
          : `${(v * 10).toFixed(1)}%`;
      return `${label}: ${pct}${coord}`;
    }
    const score = raw._y0 != null ? raw._y0 : v;
    const probStr =
      raw.prob != null ? ` prob ${(raw.prob * 100).toFixed(1)}%` : '';
    const scoreText =
      typeof score === 'number' ? score.toFixed(1) : String(score);
    return `${label}: ${scoreText} /10${probStr}${coord}`;
  }

  if (raw.index != null) {
    const state = raw.flagState ? ` (${raw.flagState})` : '';
    return `${label}: ${coord.trim()}${state}`;
  }
  return `${label}: ${v} RPM`;
}

export function formatChartTooltipAfterLabel(ctx: {
  raw?: TooltipRawPoint;
}): string {
  const raw = ctx.raw;
  if (raw && raw.action) return `  action: ${raw.action}`;
  return '';
}

export interface BuildDatasetsOptions {
  t: (key: string) => string;
  buckets: readonly ChartBucketPoint[];
  openPoints: readonly ChartEventPoint[];
  flagPoints: readonly ChartEventPoint[];
  efficiencyPoints: readonly ChartEventPoint[];
  mineProbPoints: readonly ChartEventPoint[];
  selectedIndex: number | null;
  selectedTimestamp: number | null;
}

export function buildChartDatasets(options: BuildDatasetsOptions) {
  const {
    t,
    buckets,
    openPoints,
    flagPoints,
    efficiencyPoints,
    mineProbPoints,
    selectedIndex,
    selectedTimestamp,
  } = options;

  return [
    {
      label: t('chart.openSafe'),
      borderColor: 'rgba(75,192,192,0.75)',
      backgroundColor: 'rgba(75,192,192,0.16)',
      fill: 'origin',
      yAxisID: 'y',
      data: buckets.map((item) => ({
        x: item.interval,
        y: item.openSave * RPM_FACTOR,
      })),
      pointRadius: 2,
      pointHoverRadius: 4,
      tension: 0.15,
      borderWidth: 2,
      order: 3,
    },
    {
      label: t('chart.flag'),
      borderColor: 'rgba(255,107,107,0.75)',
      backgroundColor: 'rgba(255,107,107,0.13)',
      fill: 'origin',
      yAxisID: 'y',
      data: buckets.map((item) => ({
        x: item.interval,
        y: item.flag * RPM_FACTOR,
      })),
      pointRadius: 2,
      pointHoverRadius: 4,
      tension: 0.15,
      borderWidth: 2,
      order: 3,
    },
    {
      label: t('chart.openExact'),
      borderColor: 'rgba(75,192,192,0)',
      backgroundColor: '#4bc0c0',
      yAxisID: 'y',
      data: openPoints,
      pointRadius: 3.5,
      pointHoverRadius: 6,
      pointHitRadius: 10,
      showLine: false,
      pointStyle: 'circle',
      order: 1,
    },
    {
      label: t('chart.flagExact'),
      borderColor: 'rgba(255,107,107,0)',
      backgroundColor: '#FF6B6B',
      yAxisID: 'y',
      data: flagPoints,
      pointRadius: 3.5,
      pointHoverRadius: 6,
      pointHitRadius: 10,
      showLine: false,
      pointStyle: 'rectRot',
      order: 1,
    },
    {
      label: t('chart.efficiency'),
      borderColor: '#f59e0b',
      backgroundColor: 'rgba(245,158,11,0.9)',
      yAxisID: 'y1',
      data: efficiencyPoints,
      pointRadius(ctx: { raw?: ChartEventPoint }) {
        const raw = ctx.raw;
        if (
          raw &&
          selectedIndex === raw.index &&
          selectedTimestamp === raw.clickTimestamp
        ) {
          return 9;
        }
        return 5;
      },
      pointHoverRadius: 8,
      pointHitRadius: 12,
      showLine: true,
      tension: 0.2,
      borderWidth: 2,
      order: 0,
      pointBackgroundColor(ctx: { raw?: ChartEventPoint }) {
        const raw = ctx.raw;
        if (!raw || raw.score10 == null) return 'rgba(245,158,11,0.9)';
        if (raw.score10 < 6) return '#ef4444';
        if (raw.score10 < 9) return '#f59e0b';
        return '#22c55e';
      },
    },
    {
      label: t('chart.mineProb'),
      borderColor: '#a855f7',
      backgroundColor: 'rgba(168,85,247,0.15)',
      yAxisID: 'y1',
      data: mineProbPoints,
      pointRadius: 4,
      pointHoverRadius: 7,
      pointHitRadius: 12,
      showLine: true,
      tension: 0.2,
      borderWidth: 2,
      borderDash: [6, 3],
      pointStyle: 'triangle',
      order: 0,
    },
  ];
}

export interface BuildChartOptionsParams {
  t: (key: string) => string;
  isMinuteScale: boolean;
  xMin: number;
  xMax: number;
  tickStep: number;
  getPointAt: (
    datasetIndex: number,
    index: number,
  ) => ChartEventPoint | undefined;
  onSelectPoint: (timestamp: number, index: number | null) => void;
  onResetToFinal: () => void;
}

export function buildChartOptions(params: BuildChartOptionsParams) {
  const {
    t,
    isMinuteScale,
    xMin,
    xMax,
    tickStep,
    getPointAt,
    onSelectPoint,
    onResetToFinal,
  } = params;

  return {
    responsive: true,
    maintainAspectRatio: false,
    layout: { padding: { top: 8, right: 6, bottom: 2, left: 2 } },
    interaction: { mode: 'nearest' as const, intersect: false },
    onClick(
      evt: unknown,
      elements: ChartHitElement[] | undefined,
      chart: ChartInstanceLike | undefined,
    ) {
      let hits = elements;
      if (
        (!hits || hits.length === 0) &&
        chart?.getElementsAtEventForMode &&
        evt
      ) {
        try {
          hits =
            chart.getElementsAtEventForMode(
              evt,
              'nearest',
              { intersect: false },
              false,
            ) || [];
        } catch {
          hits = [];
        }
      }
      if (!hits || hits.length === 0) {
        onResetToFinal();
        return;
      }
      const el = hits[0];
      const point = getPointAt(el.datasetIndex, el.index);
      if (point && point.clickTimestamp != null) {
        onSelectPoint(point.clickTimestamp, point.index ?? null);
      } else {
        onResetToFinal();
      }
    },
    scales: {
      x: {
        type: 'linear' as const,
        title: {
          display: true,
          text: isMinuteScale ? t('chart.timeMinutes') : t('chart.time'),
        },
        min: xMin,
        max: xMax,
        ticks: {
          maxTicksLimit: 14,
          stepSize: tickStep,
          callback(value: number | string) {
            const num = typeof value === 'number' ? value : Number(value);
            const sec = isMinuteScale ? num * 60 : num;
            return formatTimeLabel(sec);
          },
        },
      },
      y: {
        type: 'linear' as const,
        position: 'left' as const,
        title: {
          display: true,
          text: t('chart.rpm'),
        },
        min: 0,
        suggestedMax: 60,
        ticks: {
          stepSize: 10,
          beginAtZero: true,
        },
      },
      y1: {
        type: 'linear' as const,
        position: 'right' as const,
        min: 0,
        max: 10.6,
        grid: { drawOnChartArea: false },
        title: { display: true, text: t('chart.efficiencyAxis') },
        ticks: { stepSize: 1 },
      },
    },
    plugins: {
      legend: {
        display: false,
      },
      tooltip: {
        callbacks: {
          title(items: readonly { parsed: { x: number } }[]) {
            return formatChartTooltipTitle(items, isMinuteScale);
          },
          label(ctx: TooltipItemContext) {
            return formatChartTooltipLabel(ctx, t('chart.mineProb'));
          },
          afterLabel(ctx: { raw?: TooltipRawPoint }) {
            return formatChartTooltipAfterLabel(ctx);
          },
        },
      },
    },
    animation: {
      duration: 250,
      easing: 'ease-out' as const,
    },
  };
}
