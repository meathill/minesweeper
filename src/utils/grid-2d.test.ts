import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { trackEvent } from '../analytics.js';
import { getBrandFooterCopy, getBrandSwitcherCopy } from '../brand-network.js';
import {
  getSpatialLevel,
  loadSpatialSelection,
  saveSpatialSelection,
} from '../spatial/levels.ts';
import { getNeighbors2D, placeMines2D } from './grid-2d.ts';
import { formatProbFraction, probRgba } from './probability-display.ts';

function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('grid-2d: 矩形 8 邻域与首击安全布雷', () => {
  it('getNeighbors2D 在角、边、中心与 1x1 盘返回精确邻域', () => {
    assert.deepEqual(getNeighbors2D(0, 3, 4), [1, 4, 5]);
    assert.deepEqual(getNeighbors2D(11, 3, 4), [6, 7, 10]);
    assert.deepEqual(getNeighbors2D(1, 3, 4), [0, 2, 4, 5, 6]);
    assert.deepEqual(getNeighbors2D(5, 3, 4), [0, 1, 2, 4, 6, 8, 9, 10]);
    assert.deepEqual(getNeighbors2D(0, 1, 1), []);
  });

  it('placeMines2D 保证常规盘首击 3x3 禁雷且不原地修改输入数组', () => {
    const raw = Array.from({ length: 81 }, (_, index) => ({
      index,
      isBomb: false,
      count: 0,
    }));
    const next = placeMines2D(raw, 9, 9, 10, 40, createSeededRandom(123));

    assert.notEqual(next, raw);
    assert.ok(raw.every((c) => !c.isBomb && c.count === 0));
    assert.equal(next.filter((c) => c.isBomb).length, 10);
    assert.equal(next[40].isBomb, false);
    assert.equal(next[40].count, 0);
    for (const n of getNeighbors2D(40, 9, 9)) {
      assert.equal(next[n].isBomb, false);
    }
    for (const cell of next) {
      const actual = getNeighbors2D(cell.index, 9, 9).filter(
        (n) => next[n].isBomb,
      ).length;
      assert.equal(cell.count, actual);
    }
  });

  it('placeMines2D 在极高雷密度下自动退化为仅排除首击格本身', () => {
    const raw = Array.from({ length: 9 }, (_, index) => ({
      index,
      isBomb: false,
      count: 0,
    }));
    const next = placeMines2D(raw, 3, 3, 8, 4, createSeededRandom(9));
    assert.equal(next.filter((c) => c.isBomb).length, 8);
    assert.equal(next[4].isBomb, false);
    assert.equal(next[4].count, 8);
  });
});

describe('probability-display: 热力色与分数显示', () => {
  it('probRgba 在 0 / 0.5 / 1 精确对应绿 / 黄 / 红 75% 透明色', () => {
    assert.equal(probRgba(0), 'rgba(34,197,94,0.75)');
    assert.equal(probRgba(0.5), 'rgba(234,179,8,0.75)');
    assert.equal(probRgba(1), 'rgba(239,68,68,0.75)');
    assert.match(probRgba(0.25), /^rgba\(\d+,\d+,\d+,0\.75\)$/);
    assert.match(probRgba(0.75), /^rgba\(\d+,\d+,\d+,0\.75\)$/);
  });

  it('formatProbFraction 命中常见分母时输出简分数，否则回退整数百分比', () => {
    assert.equal(formatProbFraction(0.5), '1/2');
    assert.equal(formatProbFraction(1 / 3), '1/3');
    assert.equal(formatProbFraction(2 / 3), '2/3');
    assert.equal(formatProbFraction(0.25), '1/4');
    assert.equal(formatProbFraction(1 / 6), '1/6');
    assert.equal(formatProbFraction(0.125), '1/8');
    assert.equal(formatProbFraction(0.42), '42%');
  });
});

describe('analytics & brand-network & spatial levels 边界', () => {
  it('trackEvent 在无 window、正常上报与 gtag 抛错时均安全稳定', () => {
    const prevWindow = globalThis.window;
    try {
      Reflect.deleteProperty(globalThis, 'window');
      assert.doesNotThrow(() => trackEvent('test_ssr'));

      const calls: unknown[][] = [];
      (globalThis as Record<string, unknown>).window = {
        gtag: (...args: unknown[]) => calls.push(args),
      };
      trackEvent('game_start', { level: 'Easy' });
      assert.deepEqual(calls, [['event', 'game_start', { level: 'Easy' }]]);

      (globalThis as Record<string, unknown>).window = {
        gtag: () => {
          throw new Error('blocked by extension');
        },
      };
      assert.doesNotThrow(() => trackEvent('blocked_event'));
    } finally {
      if (prevWindow === undefined) {
        Reflect.deleteProperty(globalThis, 'window');
      } else {
        globalThis.window = prevWindow;
      }
    }
  });

  it('getBrandSwitcherCopy 与 getBrandFooterCopy 支持多语言与回退', () => {
    assert.equal(getBrandSwitcherCopy('zh').network, '产品网络');
    assert.equal(getBrandSwitcherCopy('de').network, 'Produkte');
    assert.equal(getBrandSwitcherCopy('unknown').network, 'Apps');

    const zhFooter = getBrandFooterCopy('zh');
    const frFooter = getBrandFooterCopy('fr');
    assert.equal(zhFooter.legalLinks.length, 4);
    assert.equal(zhFooter.privacy, '隐私政策');
    assert.equal(frFooter.privacy, 'Privacy Policy');
    assert.equal(frFooter.all, 'All Products');
  });

  it('spatial levels 校验非法配置回退与未知难度抛错', () => {
    assert.throws(
      () => getSpatialLevel('cube', 'insane' as 'easy'),
      /未知的立体难度/,
    );
    const prevStorage = globalThis.localStorage;
    try {
      const store = new Map<string, string>([
        ['3d-variant', 'invalid'],
        ['3d-difficulty', 'invalid'],
      ]);
      globalThis.localStorage = {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => void store.set(k, v),
        removeItem: (k: string) => void store.delete(k),
        clear: () => void store.clear(),
        key: () => null,
        length: 0,
      };
      assert.deepEqual(loadSpatialSelection(), {
        variant: 'cube',
        difficulty: 'easy',
      });
      saveSpatialSelection('football', 'hard');
      assert.deepEqual(loadSpatialSelection(), {
        variant: 'football',
        difficulty: 'hard',
      });
    } finally {
      if (prevStorage === undefined) {
        Reflect.deleteProperty(globalThis, 'localStorage');
      } else {
        globalThis.localStorage = prevStorage;
      }
    }
  });
});
