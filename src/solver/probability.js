// 扫雷概率求解器主入口：基于约束枚举 + 分量拆分 + 全局雷数条件化（贝叶斯归一）
// 输入的 grid 元素含 {isOpen,isFlag,count}，不依赖 isBomb（玩家视角）。
// 默认对局模式下旗只是玩家猜测、可能插错，因此不参与概率计算；
// 概率计算器可通过 options.trustFlags / options.constrainZeroCells 启用已知旗扣减与空白 0 格约束。

import {
  approximateComponent,
  CALL_NODE_BUDGET,
  enumerateComponent,
  hasSolutionWithFixedExport,
  solveLargeComponent,
  solveLargeComponentExport,
} from './component-solver.js';
import {
  buildConstraints,
  propagateConstraints,
  splitComponents,
} from './constraints.js';
import { createForcedRefiner } from './forced-refiner.js';

export {
  createForcedRefiner,
  hasSolutionWithFixedExport,
  solveLargeComponentExport,
};

// ---- 全局雷数条件化的分布工具 ----

// 归一化分布（和为 1）；空/全零分布按均匀无效处理，返回原数组避免除零
function normalizeDist(dist) {
  let sum = 0;
  for (const v of dist) sum += v || 0;
  if (!Number.isFinite(sum) || sum <= 0) return dist;
  return dist.map((v) => (v || 0) / sum);
}

// 两个雷数分布的卷积（下标 = 雷数），结果归一化防止连乘下溢/上溢
function convolveDists(a, b) {
  const out = new Array(a.length + b.length - 1).fill(0);
  for (let i = 0; i < a.length; i++) {
    const av = a[i];
    if (!av) continue;
    for (let j = 0; j < b.length; j++) {
      const bv = b[j];
      if (!bv) continue;
      out[i + j] += av * bv;
    }
  }
  return normalizeDist(out);
}

// 把近似分量的期望雷数展开成整数支撑上的两点分布（保持期望不变）
function spreadExpected(expected) {
  const lo = Math.floor(expected);
  const weight = expected - lo;
  const spread = new Array(lo + 2).fill(0);
  spread[lo] = 1 - weight;
  spread[lo + 1] = weight;
  return spread;
}

// 计算未翻开格的雷概率；options.trustFlags 与 options.constrainZeroCells 供概率计算器按需启用
export function computeProbabilities(
  grid,
  row,
  column,
  bombNumber,
  options = {},
) {
  const trustFlags = Boolean(options.trustFlags);
  const constrainZeroCells = Boolean(options.constrainZeroCells);
  const flaggedCells = [];
  if (trustFlags) {
    for (let i = 0; i < grid.length; i++) {
      if (!grid[i].isOpen && grid[i].isFlag) flaggedCells.push(i);
    }
  }
  const remainingMines = trustFlags
    ? bombNumber - flaggedCells.length
    : bombNumber;
  const { constraints: rawConstraints, hasContradiction: rawContradiction } =
    buildConstraints(grid, row, column, {
      trustFlags,
      constrainZeroCells,
      neighborsOf: options.neighborsOf,
    });

  const frontierSet = new Set();
  for (const c of rawConstraints) for (const v of c.vars) frontierSet.add(v);

  const isolated = [];
  for (let i = 0; i < grid.length; i++) {
    if (
      !grid[i].isOpen &&
      !(trustFlags && grid[i].isFlag) &&
      !frontierSet.has(i)
    ) {
      isolated.push(i);
    }
  }

  const result = new Map();
  let isApproximate = false;
  let hasContradiction = remainingMines < 0 || rawContradiction;
  // 已确定格（精确枚举的分量全体 + 传播/SAT 定死的 forced + 信任模式下的已知旗）
  const decidedSet = new Set();
  for (const f of flaggedCells) {
    result.set(f, 1);
    decidedSet.add(f);
  }
  // 整局共享一份搜索预算：多个大分量叠加也不会卡死主线程
  const budget = { remaining: CALL_NODE_BUDGET };

  // O(n) 传播先行：定死的格子直接落子（与精确搜索结论一致），剩下的约束变小、分量分裂
  const {
    decided: propDecided,
    constraints,
    contradiction,
  } = propagateConstraints(rawConstraints);
  if (contradiction) {
    isApproximate = true; // 脏盘面（真实对局不可能）：精确性无从谈起
    hasContradiction = true;
  }
  for (const [v, val] of propDecided) {
    result.set(v, val);
    decidedSet.add(v);
  }

  if (frontierSet.size === 0) {
    if (remainingMines > isolated.length) {
      hasContradiction = true;
    }
    if (isolated.length > 0) {
      const p = Math.max(0, remainingMines) / isolated.length;
      const clamped = Math.max(0, Math.min(1, p));
      for (const v of isolated) result.set(v, clamped);
    }
    return {
      map: result,
      isApproximate,
      frontierSet,
      decidedSet,
      hasContradiction,
    };
  }

  const components = splitComponents(constraints);

  // —— 全局雷数条件化（替换旧的"期望扣减 + clamp"）——
  // 以"总雷数 = 剩余雷数"为条件，把各分量的雷数分布与孤立格容量联合归一（贝叶斯条件化）。
  let pinnedMines = 0; // 传播/forced 定死的雷（确定性，从雷数预算中扣除）
  for (const [, val] of propDecided) if (val === 1) pinnedMines += 1;
  let expectedFrontierMines = pinnedMines; // 仅作脏盘面兜底路径使用
  const exactParts = []; // 精确分量：{ byK, cellCounts: Map<var, number[]>, total }
  const approxParts = []; // 近似分量的期望雷数（不含已定死的部分）
  const fallbackProbs = new Map(); // 前沿格未条件化概率（近似分量的最终值）

  function recordApproxResult(probs, decided = null) {
    let approxExpected = 0;
    for (const [v, p] of probs) {
      fallbackProbs.set(v, p);
      expectedFrontierMines += p;
      if (!decided || !decided.has(v)) approxExpected += p;
    }
    if (decided) {
      for (const [v, val] of decided) {
        decidedSet.add(v);
        if (val === 1) pinnedMines += 1;
      }
    }
    if (approxExpected > 0) approxParts.push(approxExpected);
  }

  for (const comp of components) {
    const n = comp.vars.length;
    // 阈值：>28 用近似，但先尝试找出必雷/必安全，避免把 100% 平均成 40%
    if (n > 28) {
      isApproximate = true;
      const large = solveLargeComponent(comp.vars, comp.constraints, budget);
      if (large.forced === null) hasContradiction = true;
      if (large.hasForced) {
        recordApproxResult(large.forced, large.decided);
      } else {
        recordApproxResult(approximateComponent(comp.vars, comp.constraints));
      }
      continue;
    }
    const { total, mineCounts, mineCountsByK, byK, aborted } =
      enumerateComponent(comp.vars, comp.constraints, budget);
    if (aborted) {
      // 枚举超预算：改走 forced 检查（共享剩余预算），剩不下的用平均近似
      isApproximate = true;
      const large = solveLargeComponent(comp.vars, comp.constraints, budget);
      if (large.forced === null) hasContradiction = true;
      const probs = large.hasForced
        ? large.forced
        : approximateComponent(comp.vars, comp.constraints);
      recordApproxResult(probs, large.hasForced ? large.decided : null);
      continue;
    }
    if (total === 0) {
      // 无解，脏盘面，近似兜底
      isApproximate = true;
      hasContradiction = true;
      recordApproxResult(approximateComponent(comp.vars, comp.constraints));
      continue;
    }
    // 采样截断保护：若解数过多（>50000），标记近似但仍用精确统计（已枚举完其实不截断）
    if (total > 50000) isApproximate = true;
    const cellCounts = new Map();
    for (let i = 0; i < n; i++) {
      const v = comp.vars[i];
      cellCounts.set(v, mineCountsByK[i]);
      const p = mineCounts[i] / total;
      fallbackProbs.set(v, p);
      expectedFrontierMines += p;
      decidedSet.add(v); // 精确枚举的分量全体确定
    }
    exactParts.push({ byK, cellCounts, total });
  }

  // 统一把近似分量的概率补写落盘（精确分量随后被逐格后验覆盖；保输出完整性不变量）
  for (const [v, p] of fallbackProbs) {
    if (!result.has(v)) result.set(v, p);
  }

  // 组合数表 C(isolated.length, x)：孤立格容纳 x 颗雷的方式数。
  const isoCount = isolated.length;
  const combCache = new Array(isoCount + 1);
  combCache[0] = 1;
  for (let x = 1; x <= isoCount; x++) {
    combCache[x] = (combCache[x - 1] * (isoCount - x + 1)) / x;
  }
  const comb = (x) => (x < 0 || x > isoCount ? 0 : combCache[x]);

  // 联合分布：各精确分量 byK 卷积 ⊗ 近似分量期望展开
  let dist = [1];
  for (const part of exactParts) {
    dist = convolveDists(dist, normalizeDist(part.byK));
  }
  for (const expected of approxParts) {
    dist = convolveDists(dist, spreadExpected(expected));
  }

  // 可行性加权：前沿共 m 雷时，孤立格需容纳 budget−m 颗
  const mineBudget = remainingMines - pinnedMines;
  let zSum = 0;
  let expIsolated = 0;
  for (let m = 0; m < dist.length; m++) {
    if (!dist[m]) continue;
    const iso = mineBudget - m;
    if (iso < 0 || iso > isoCount) continue;
    const w = dist[m] * comb(iso);
    zSum += w;
    expIsolated += w * iso;
  }

  if (zSum > 0) {
    // 孤立格：均摊"条件期望下的剩余雷数"。R=0 时为 0 是真 0%，其余恒为正。
    if (isoCount > 0) {
      const pIso = expIsolated / zSum / isoCount;
      for (const v of isolated) result.set(v, pIso);
    }
    // 精确分量逐格后验：P(v 是雷) = Σ_k counts(v,k)·cond(k) / (total_i·Z)
    let approxAll = [1];
    for (const expected of approxParts) {
      approxAll = convolveDists(approxAll, spreadExpected(expected));
    }
    const prefix = [[1]];
    for (const part of exactParts) {
      prefix.push(
        convolveDists(prefix[prefix.length - 1], normalizeDist(part.byK)),
      );
    }
    const suffix = new Array(exactParts.length + 1);
    suffix[exactParts.length] = [1];
    for (let i = exactParts.length - 1; i >= 0; i--) {
      suffix[i] = convolveDists(
        suffix[i + 1],
        normalizeDist(exactParts[i].byK),
      );
    }
    for (let i = 0; i < exactParts.length; i++) {
      const others = convolveDists(
        convolveDists(prefix[i], suffix[i + 1]),
        approxAll,
      );
      const cond = new Array(exactParts[i].byK.length).fill(0);
      for (let k = 0; k < cond.length; k++) {
        let sum = 0;
        for (let s = 0; s < others.length; s++) {
          if (!others[s]) continue;
          sum += others[s] * comb(mineBudget - k - s);
        }
        cond[k] = sum;
      }
      for (const [v, counts] of exactParts[i].cellCounts) {
        let sum = 0;
        for (let k = 0; k < counts.length; k++) {
          if (!counts[k]) continue;
          sum += counts[k] * cond[k];
        }
        result.set(v, sum / (zSum * exactParts[i].total));
      }
    }
  } else {
    // 全局不可行 = 脏盘面（真实对局不可能出现）：沿用旧的期望扣减 + clamp 兜底。
    hasContradiction = true;
    for (const [v, p] of fallbackProbs) result.set(v, p);
    const remainingForIsolated = remainingMines - expectedFrontierMines;
    if (isoCount > 0) {
      isApproximate = true;
      const isolatedMines = Math.max(0, remainingForIsolated);
      const clamped = Math.max(0, Math.min(1, isolatedMines / isoCount));
      for (const v of isolated) result.set(v, clamped);
    }
  }

  return {
    map: result,
    isApproximate,
    frontierSet,
    decidedSet,
    hasContradiction,
  };
}

export function getBestProbs(map) {
  if (!map || map.size === 0) return { pMin: null, pMax: null };
  let pMin = 1;
  let pMax = 0;
  for (const p of map.values()) {
    if (p < pMin) pMin = p;
    if (p > pMax) pMax = p;
  }
  return { pMin, pMax };
}

// 便捷：计算单次操作的效率分（0-1）
// 固定差距扣分：只看所选格与当时最优选项的绝对概率差，差满 SCORE_GAP_FULL 扣到 0。
// 与全盘分布解耦——顺利局（全盘概率都低）不再被系统性打低分。
export const SCORE_GAP_FULL = 0.5;

export function scoreForAction({ prob, pMin, pMax, action }) {
  if (prob == null || pMin == null || pMax == null) return null;
  let gap;
  if (action === 'flag') {
    // 插旗：越接近全盘最高概率雷越好
    gap = pMax - prob;
  } else if (action === 'unflag') {
    // 拔旗：拔掉的格子越安全越好
    gap = prob - pMin;
  } else {
    // open：点得越安全越好（chord/首步在调用侧固定满分，不经此函数）
    gap = prob - pMin;
  }
  return Math.max(0, Math.min(1, 1 - gap / SCORE_GAP_FULL));
}
