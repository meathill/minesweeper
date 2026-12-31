import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  buildChartDatasets,
  buildChartOptions,
  computeTickStep,
  formatChartTooltipAfterLabel,
  formatChartTooltipLabel,
  formatChartTooltipTitle,
  RPM_FACTOR,
} from './chart-config.ts';
import { formatTimeLabel, transferEventsToData } from './chart-data.js';

const START = 1000000;
function ev(type, offsetSec, extra = {}) {
  return { clickTimestamp: START + offsetSec * 1000, type, index: 0, ...extra };
}

describe('chart-data', () => {
  it('formatTimeLabel 各种时长', () => {
    assert.equal(formatTimeLabel(0), '0:00');
    assert.equal(formatTimeLabel(65), '1:05');
    assert.equal(formatTimeLabel(3671), '1:01:11');
  });

  it('RPM 桶聚合：短局按 6s 分桶,空桶补 0', () => {
    const events = [
      ev('open', 1),
      ev('openSave', 2),
      ev('flag', 7, { flagState: 'flag' }),
      ev('doubleClick', 8),
    ];
    const { buckets, isMinuteScale } = transferEventsToData({
      events,
      startTimeStamp: START,
    });
    assert.equal(isMinuteScale, false);
    // 总时长 8s → ceil(8/6)=2 号桶,补全 0..2 共 3 个桶,间隙不会被插值成假操作
    assert.equal(buckets.length, 3);
    assert.equal(buckets[0].flag, 0); // 空桶存在且为 0
    assert.equal(buckets[1].open, 1);
    assert.equal(buckets[1].openSave, 1);
    assert.equal(buckets[2].flag, 1);
    assert.equal(buckets[2].doubleClick, 1);
  });

  it('长局（>100s）切换为分钟刻度', () => {
    const events = [ev('open', 130)];
    const { isMinuteScale, buckets } = transferEventsToData({
      events,
      startTimeStamp: START,
    });
    assert.equal(isMinuteScale, true);
    // 总时长 130s → 22 个桶 + 初始,最后一个桶 interval = 2.2min
    assert.equal(buckets.length, 23);
    assert.equal(buckets[buckets.length - 1].interval, 2.2);
    assert.equal(buckets[22].open, 1);
  });

  it('效率点带 pMin/pMax 且按时间排序', () => {
    const eff = [
      {
        clickTimestamp: START + 5000,
        timeSinceStartSec: 5,
        prob: 0.1,
        pMin: 0,
        pMax: 0.3,
        score10: 8,
        action: 'open',
        index: 3,
        row: 0,
        col: 3,
      },
      {
        clickTimestamp: START + 1000,
        timeSinceStartSec: 1,
        prob: 0.9,
        pMin: 0.1,
        pMax: 0.9,
        score10: 10,
        action: 'flag',
        index: 1,
        row: 0,
        col: 1,
      },
    ];
    const { effPoints } = transferEventsToData({
      events: [],
      efficiencyEvents: eff,
      startTimeStamp: START,
    });
    assert.equal(effPoints.length, 2);
    assert.equal(
      effPoints[0].timeSinceStartSec ?? effPoints[0].x,
      effPoints[0].x,
    );
    assert.equal(effPoints[0].pMin, 0.1); // 排序后第一个是 1s 的
    assert.equal(effPoints[0].score10, 10);
    assert.equal(effPoints[1].score10, 8);
  });

  it('地雷概率点只含 open/chord', () => {
    const eff = [
      {
        clickTimestamp: START + 1000,
        timeSinceStartSec: 1,
        prob: 0.2,
        action: 'open',
      },
      {
        clickTimestamp: START + 2000,
        timeSinceStartSec: 2,
        prob: 0.5,
        action: 'flag',
      },
      {
        clickTimestamp: START + 3000,
        timeSinceStartSec: 3,
        prob: 0.3,
        action: 'chord',
      },
    ];
    const { probPoints } = transferEventsToData({
      events: [],
      efficiencyEvents: eff,
      startTimeStamp: START,
    });
    assert.equal(probPoints.length, 2);
    assert.deepEqual(
      probPoints.map((p) => p.action),
      ['open', 'chord'],
    );
  });

  it('openSave 连开去重：同一格 50ms 内只留一条', () => {
    const events = [
      ev('openSave', 1, { index: 5 }),
      ev('openSave', 1.02, { index: 5 }),
      ev('openSave', 1.3, { index: 5 }),
    ];
    const { openPoints } = transferEventsToData({
      events,
      startTimeStamp: START,
    });
    assert.equal(openPoints.length, 2);
  });

  it('旗散点保留 flagState 供 tooltip', () => {
    const events = [ev('flag', 3, { flagState: 'question', index: 7 })];
    const { flagPoints } = transferEventsToData({
      events,
      startTimeStamp: START,
    });
    assert.equal(flagPoints.length, 1);
    assert.equal(flagPoints[0].flagState, 'question');
  });
});

describe('chart-config: 刻度、Tooltip、数据集与交互回调', () => {
  const t = (key) => key;

  it('computeTickStep 自适应窗口宽度并区分秒/分钟刻度', () => {
    assert.equal(computeTickStep([0, 0], false), 1);
    assert.equal(computeTickStep([0, 45], false), 5);
    assert.equal(computeTickStep([0, 180], true), 0.5);
  });

  it('Tooltip 标题、标签与附加标签格式化覆盖左右双轴全部分支', () => {
    assert.equal(formatChartTooltipTitle([], false), '');
    assert.equal(
      formatChartTooltipTitle([{ parsed: { x: 65 } }], false),
      '1:05',
    );
    assert.equal(formatChartTooltipTitle([{ parsed: { x: 2 } }], true), '2:00');

    assert.equal(
      formatChartTooltipLabel(
        {
          parsed: { x: 1, y: 2.5 },
          raw: { prob: 0.25, index: 4, row: 0, col: 4 },
          dataset: { yAxisID: 'y1', label: 'chart.mineProb' },
        },
        'chart.mineProb',
      ),
      'chart.mineProb: 25.0% (#4 0,4)',
    );

    assert.equal(
      formatChartTooltipLabel(
        {
          parsed: { x: 1, y: 9.91 },
          raw: { _y0: 10, prob: 0, index: 8, row: 0, col: 8 },
          dataset: { yAxisID: 'y1', label: 'chart.efficiency' },
        },
        'chart.mineProb',
      ),
      'chart.efficiency: 10.0 /10 prob 0.0% (#8 0,8)',
    );

    assert.equal(
      formatChartTooltipLabel(
        {
          parsed: { x: 2, y: 1 },
          raw: { index: 5, row: 0, col: 5, flagState: 'flag' },
          dataset: { yAxisID: 'y', label: 'chart.flagExact' },
        },
        'chart.mineProb',
      ),
      'chart.flagExact: (#5 0,5) (flag)',
    );

    assert.equal(
      formatChartTooltipLabel(
        {
          parsed: { x: 6, y: 30 },
          raw: {},
          dataset: { yAxisID: 'y', label: 'chart.openSafe' },
        },
        'chart.mineProb',
      ),
      'chart.openSafe: 30 RPM',
    );

    assert.equal(
      formatChartTooltipAfterLabel({ raw: { action: 'chord' } }),
      '  action: chord',
    );
    assert.equal(formatChartTooltipAfterLabel({ raw: {} }), '');
  });

  it('buildChartDatasets 与 buildChartOptions 正确映射颜色、选中点半径与点击回放', () => {
    const datasets = buildChartDatasets({
      t,
      buckets: [{ interval: 6, openSave: 3, flag: 1 }],
      openPoints: [],
      flagPoints: [],
      efficiencyPoints: [
        { x: 1, y: 4, score10: 4, index: 1, clickTimestamp: 100 },
        { x: 2, y: 7, score10: 7, index: 2, clickTimestamp: 200 },
        { x: 3, y: 10, score10: 10, index: 3, clickTimestamp: 300 },
      ],
      mineProbPoints: [],
      selectedIndex: 2,
      selectedTimestamp: 200,
    });

    assert.equal(datasets.length, 6);
    assert.equal(datasets[0].data[0].y, 3 * RPM_FACTOR);
    const effDataset = datasets[4];
    assert.equal(effDataset.pointRadius({ raw: effDataset.data[0] }), 5);
    assert.equal(effDataset.pointRadius({ raw: effDataset.data[1] }), 9);
    assert.equal(
      effDataset.pointBackgroundColor({ raw: effDataset.data[0] }),
      '#ef4444',
    );
    assert.equal(
      effDataset.pointBackgroundColor({ raw: effDataset.data[1] }),
      '#f59e0b',
    );
    assert.equal(
      effDataset.pointBackgroundColor({ raw: effDataset.data[2] }),
      '#22c55e',
    );

    let selected = null;
    let resetCount = 0;
    const options = buildChartOptions({
      t,
      isMinuteScale: false,
      xMin: 0,
      xMax: 60,
      tickStep: 6,
      getPointAt: (dsIdx, idx) => datasets[dsIdx]?.data?.[idx],
      onSelectPoint: (ts, idx) => {
        selected = { ts, idx };
      },
      onResetToFinal: () => {
        resetCount++;
      },
    });

    options.onClick({}, [{ datasetIndex: 4, index: 1 }], undefined);
    assert.deepEqual(selected, { ts: 200, idx: 2 });

    options.onClick({}, [], undefined);
    assert.equal(resetCount, 1);
  });
});

describe('测试套件登记完整性守卫', () => {
  it('src/ 下所有 *.test.{js,ts} 均已列入 package.json scripts.test', () => {
    const rootDir = path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      '..',
    );
    const pkg = JSON.parse(
      fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'),
    );
    const testScript = String(pkg.scripts?.test ?? '');

    function collectTests(dir) {
      const found = [];
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          found.push(...collectTests(full));
        } else if (/\.test\.(js|ts)$/.test(entry.name)) {
          found.push(path.relative(rootDir, full).replace(/\\/g, '/'));
        }
      }
      return found;
    }

    const allTestFiles = collectTests(path.join(rootDir, 'src')).sort();
    const missing = allTestFiles.filter((rel) => !testScript.includes(rel));
    assert.deepEqual(
      missing,
      [],
      `以下单测文件未登记进 package.json scripts.test: ${missing.join(', ')}`,
    );
  });
});
