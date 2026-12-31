import { hasSolutionWithFixed, orderByDegree } from './component-solver.js';
import {
  buildConstraints,
  propagateConstraints,
  splitComponents,
} from './constraints.js';

// 后台精算单次检查预算：idle 时不赶时间，可以比同步宽裕得多，
// 但仍有界——单个变量再难也不超过它，避免某次 idle 切片拖太久。
export const REFINE_PER_CHECK_NODES = 30000;
// 精算快筛预算：与同步快筛同量级，总是跑完（约 1ms），不计入 fuel。
export const REFINE_QUICK_NODES = 1000;

// 为同步算出近似值的大分量创建后台精算器。
// 按变量分片推进，可随时中断丢弃（调用方用版本号判定过期）。
// 同步已确定（decidedSet）的格子直接跳过。
export function createForcedRefiner(
  grid,
  row,
  column,
  skipSet = new Set(),
  options = {},
) {
  const { constraints: rawConstraints } = buildConstraints(grid, row, column, {
    neighborsOf: options.neighborsOf,
  });
  // 传播先行：O(n) 定死的格子第一步就交付，不占用搜索预算
  const { decided: propDecided, constraints: simplified } =
    propagateConstraints(rawConstraints);
  const fresh = new Map();
  for (const [v, val] of propDecided) if (!skipSet.has(v)) fresh.set(v, val);
  const skipAll = new Set(skipSet);
  for (const v of propDecided.keys()) skipAll.add(v);
  const jobs = [];
  for (const comp of splitComponents(simplified)) {
    if (comp.vars.length <= 28) continue; // 小分量同步已精确枚举，无需精算
    const order = orderByDegree(comp.vars, comp.constraints);
    const pending = order.filter((i) => !skipAll.has(comp.vars[i]));
    if (pending.length) {
      jobs.push({
        vars: comp.vars,
        constraints: comp.constraints,
        pending,
        cursor: 0,
      });
    }
  }
  jobs.sort((a, b) => b.pending.length - a.pending.length); // 大分量先算
  let jobIdx = 0;
  let deliveredProp = false;
  // total 只计需搜索的格子：传播是 O(n) 免费午餐，首步即交付，不占 idle 预算；
  // 且同步 map 里本来就有这些值，这里的 fresh 只是补给 skipSet 不全的调用方。
  const total = jobs.reduce((a, j) => a + j.pending.length, 0);
  function pendingCount() {
    let n = 0;
    for (let j = jobIdx; j < jobs.length; j++) {
      n += jobs[j].pending.length - jobs[j].cursor;
    }
    return n;
  }
  return {
    total,
    get pending() {
      return pendingCount();
    },
    step({ fuelNodes = 80000, wallMs = 24 } = {}) {
      // 传播定死的格子第一步就交付（O(n) 已算完，不耗预算）
      if (!deliveredProp) {
        deliveredProp = true;
        const doneNow = jobIdx >= jobs.length;
        return { newly: new Map(fresh), done: doneNow };
      }
      const t0 = performance.now();
      const fuel = { remaining: fuelNodes };
      const newly = new Map();
      let progressed = false;
      while (jobIdx < jobs.length) {
        const job = jobs[jobIdx];
        while (job.cursor < job.pending.length) {
          // fuel/耗时只决定“是否继续下一个”，当前格总是做完——保证每次 step 至少推进一格，
          // fuel 再小最终也能 done，不会空转饿死。
          if (
            progressed &&
            (fuel.remaining <= 0 || performance.now() - t0 > wallMs)
          ) {
            return { newly, done: false };
          }
          const pi = job.pending[job.cursor];
          // 快筛不计 fuel（上限千级节点总是跑完）：两侧易 sat 则必非 forced，直接跳过
          const q0 = hasSolutionWithFixed(job.vars, job.constraints, pi, 0, {
            remaining: REFINE_QUICK_NODES,
          });
          const q1 =
            q0 === 'sat'
              ? hasSolutionWithFixed(job.vars, job.constraints, pi, 1, {
                  remaining: REFINE_QUICK_NODES,
                })
              : 'unknown';
          if (q0 === 'sat' && q1 === 'sat') {
            job.cursor++;
            progressed = true;
            continue;
          }
          const b0 = { remaining: REFINE_PER_CHECK_NODES };
          const canBe0 =
            q0 === 'sat'
              ? 'sat'
              : hasSolutionWithFixed(job.vars, job.constraints, pi, 0, b0);
          fuel.remaining -= REFINE_PER_CHECK_NODES - b0.remaining;
          const b1 = { remaining: REFINE_PER_CHECK_NODES };
          const canBe1 =
            q1 === 'sat'
              ? 'sat'
              : hasSolutionWithFixed(job.vars, job.constraints, pi, 1, b1);
          fuel.remaining -= REFINE_PER_CHECK_NODES - b1.remaining;
          job.cursor++;
          progressed = true;
          if (canBe0 === 'unsat' && canBe1 !== 'unsat') {
            newly.set(job.vars[pi], 1);
          } else if (canBe0 !== 'unsat' && canBe1 === 'unsat') {
            newly.set(job.vars[pi], 0);
          }
          // 两侧 unsat = 脏数据（真实对局不可能），忽略
        }
        jobIdx++;
      }
      return { newly, done: true };
    },
  };
}
