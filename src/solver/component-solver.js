// 搜索预算：单次 computeProbabilities 调用的总搜索节点上限。
// 背景：旗不再被信任后，旗格保留为变量、约束 need 不再扣减，
// 中残局前沿极易连成上百变量的巨大分量；无上限的 DFS 会让主线程卡死十几秒。
// 预算耗尽时回退到 forced 检查 + 平均近似，保证最坏情况也有界（目标 <500ms）。
export const CALL_NODE_BUDGET = 100000;
// forced 快筛：两侧各走一遍极小预算，都能找到解 => 必不是 forced，直接近似，
// 跳过昂贵的完整证明。sat 结论是可靠的（真找到了解），只有 unknown 才走完整检查。
export const QUICK_CHECK_NODES = 200;

function buildVarPositionMap(vars) {
  const varPos = new Map();
  for (let i = 0; i < vars.length; i++) {
    varPos.set(vars[i], i);
  }
  return varPos;
}

// 按参与约束数降序排列变量：高度数变量先赋值，剪枝更早生效
export function orderByDegree(vars, constraints) {
  const varPos = buildVarPositionMap(vars);
  const deg = new Array(vars.length).fill(0);
  for (const c of constraints) {
    for (const v of c.vars) deg[varPos.get(v)]++;
  }
  return vars.map((_, i) => i).sort((a, b) => deg[b] - deg[a]);
}

// 回溯枚举，带剪枝；budget 为 { remaining } 共享对象，耗尽时中止并标记 aborted。
// 中止后返回的计数不可用（有偏），调用方必须改走 forced+近似。
export function enumerateComponent(vars, constraints, budget) {
  const n = vars.length;
  const order = orderByDegree(vars, constraints); // order[newPos] = oldPos
  const rank = new Array(n);
  order.forEach((oldPos, newPos) => {
    rank[oldPos] = newPos;
  });
  const varPos = buildVarPositionMap(vars);
  // 转为排序后的 pos 列表
  const cPos = constraints.map((c) => ({
    need: c.need,
    pos: c.vars.map((v) => rank[varPos.get(v)]),
  }));

  const mineCounts = new Array(n).fill(0);
  // 按分量内雷数 k 分桶的解计数：byK[k]=恰有 k 雷的解数；mineCountsByK[i][k]=
  // 格 i 在恰有 k 雷的解中的命中数。供 computeProbabilities 做全局雷数条件化
  // （P(格 i 是雷) = Σ_k P(k_i=k|全局可行)·P(i 是雷|k_i=k)）。
  const mineCountsByK = [];
  // 稠密数组：稀疏数组的空洞是 undefined，下游求和会变成 NaN
  const byK = new Array(n + 1).fill(0);
  let total = 0;
  let aborted = false;
  const assign = new Array(n).fill(0);

  function isPartialValid(upTo) {
    for (const c of cPos) {
      let assigned = 0;
      let unassigned = 0;
      for (const p of c.pos) {
        if (p <= upTo) assigned += assign[p];
        else if (p > upTo) unassigned++;
      }
      if (assigned > c.need) return false;
      if (assigned + unassigned < c.need) return false;
    }
    return true;
  }

  function dfs(pos) {
    if (aborted) return;
    if (budget && --budget.remaining < 0) {
      aborted = true;
      return;
    }
    if (pos === n) {
      // 最终校验
      for (const c of cPos) {
        let s = 0;
        for (const p of c.pos) s += assign[p];
        if (s !== c.need) return;
      }
      total++;
      let k = 0;
      for (let i = 0; i < n; i++) {
        if (assign[i]) {
          mineCounts[i]++;
          k++;
        }
      }
      byK[k] += 1;
      for (let i = 0; i < n; i++) {
        if (assign[i]) {
          if (!mineCountsByK[i]) {
            mineCountsByK[i] = new Array(n + 1).fill(0);
          }
          mineCountsByK[i][k] += 1;
        }
      }
      return;
    }
    // 试 0
    assign[pos] = 0;
    if (isPartialValid(pos)) dfs(pos + 1);
    // 试 1
    assign[pos] = 1;
    if (!aborted && isPartialValid(pos)) dfs(pos + 1);
  }

  dfs(0);
  if (aborted) {
    return {
      total: 0,
      mineCounts: null,
      mineCountsByK: null,
      byK: null,
      aborted: true,
    };
  }
  // 把计数映射回调用方视角的变量顺序
  const ordered = new Array(n);
  const orderedByK = new Array(n);
  for (let newPos = 0; newPos < n; newPos++) {
    ordered[order[newPos]] = mineCounts[newPos];
    orderedByK[order[newPos]] = mineCountsByK[newPos] || [];
  }
  return {
    total,
    mineCounts: ordered,
    mineCountsByK: orderedByK,
    byK,
    aborted: false,
  };
}

export function approximateComponent(vars, constraints) {
  // 简单近似：对每个变量取其参与约束的 need/vars.length 平均
  const prob = new Map();
  const varToNeeds = new Map();
  for (const c of constraints) {
    const p = c.vars.length ? c.need / c.vars.length : 0;
    for (const v of c.vars) {
      if (!varToNeeds.has(v)) varToNeeds.set(v, []);
      varToNeeds.get(v).push(p);
    }
  }
  for (const v of vars) {
    const arr = varToNeeds.get(v) || [0];
    const avg = arr.reduce((a, b) => a + b, 0) / arr.length;
    prob.set(v, Math.max(0, Math.min(1, avg)));
  }
  return prob;
}

// 大分量下用 SAT 检查找“必雷/必安全”（forced），避免平均化把 100% 抹成 40%
// 返回三态：'sat'（找到解）/ 'unsat'（搜完无解）/ 'unknown'（budget 耗尽，未定）。
// budget 耗尽按 'unknown' 处理：调用方不得把 unknown 当成 sat 去认定 forced 的反面，
// 但另一侧 proven unsat 时仍可认定 forced（var=0 不可能 => var=1 必然，假定整盘有解）。
// 注意 fixedPos 是调用方变量顺序下的下标，内部按 degree 重排后需换算。
export function hasSolutionWithFixed(
  vars,
  constraints,
  fixedPos,
  fixedVal,
  budget,
) {
  const n = vars.length;
  const order = orderByDegree(vars, constraints); // order[newPos] = oldPos
  const rank = new Array(n);
  order.forEach((oldPos, newPos) => {
    rank[oldPos] = newPos;
  });
  const varPos = buildVarPositionMap(vars);
  const cPos = constraints.map((c) => ({
    need: c.need,
    pos: c.vars.map((v) => rank[varPos.get(v)]),
  }));
  const assign = new Array(n).fill(-1);
  assign[rank[fixedPos]] = fixedVal;
  let exhausted = false;
  function isPartialValid() {
    for (const c of cPos) {
      let assigned = 0;
      let unassigned = 0;
      for (const p of c.pos) {
        const v = assign[p];
        if (v === -1) unassigned++;
        else if (v === 1) assigned++;
      }
      if (assigned > c.need) return false;
      if (assigned + unassigned < c.need) return false;
    }
    return true;
  }
  function dfs(nextIdx) {
    if (budget && --budget.remaining < 0) {
      exhausted = true;
      return true;
    }
    // 找下一个未赋值的 pos
    let pos = -1;
    for (let i = nextIdx; i < n; i++) {
      if (assign[i] === -1) {
        pos = i;
        break;
      }
    }
    if (pos === -1) {
      // 全赋值，校验
      for (const c of cPos) {
        let s = 0;
        for (const p of c.pos) if (assign[p] === 1) s++;
        if (s !== c.need) return false;
      }
      return true;
    }
    // 试 0/1
    for (const val of [0, 1]) {
      assign[pos] = val;
      if (isPartialValid()) {
        if (dfs(pos + 1)) return true;
      }
      assign[pos] = -1;
    }
    return false;
  }
  if (!isPartialValid()) return 'unsat';
  const found = dfs(0);
  // !found 蕴含预算未耗尽（耗尽会沿调用链返回 true），即搜完无解
  if (!found) return 'unsat';
  return exhausted ? 'unknown' : 'sat';
}

export function solveLargeComponent(vars, constraints, budget) {
  const n = vars.length;
  // 高度数变量优先检查：预算耗尽时，至少已判定了约束最多的变量
  const order = orderByDegree(vars, constraints);
  const sortedVars = order.map((i) => vars[i]);
  const forced = new Map(); // var -> 0/1（仅 proven 的 forced）
  let hasForced = false;
  for (let si = 0; si < n; si++) {
    if (budget && budget.remaining <= 0) break; // 预算用完：剩余变量走平均近似
    // 快筛：两侧都能在极小步数内找到解 => 必不是 forced，跳过昂贵的完整证明
    const quickBudget = { remaining: QUICK_CHECK_NODES };
    const q0 = hasSolutionWithFixed(
      sortedVars,
      constraints,
      si,
      0,
      quickBudget,
    );
    const q1 =
      q0 === 'sat'
        ? hasSolutionWithFixed(sortedVars, constraints, si, 1, quickBudget)
        : 'unknown';
    if (q0 === 'sat' && q1 === 'sat') continue;
    const canBe0 =
      q0 === 'sat'
        ? 'sat'
        : hasSolutionWithFixed(sortedVars, constraints, si, 0, budget);
    const canBe1 =
      q1 === 'sat'
        ? 'sat'
        : hasSolutionWithFixed(sortedVars, constraints, si, 1, budget);
    if (canBe0 === 'unsat' && canBe1 !== 'unsat') {
      forced.set(sortedVars[si], 1);
      hasForced = true;
    } else if (canBe0 !== 'unsat' && canBe1 === 'unsat') {
      forced.set(sortedVars[si], 0);
      hasForced = true;
    } else if (canBe0 === 'unsat' && canBe1 === 'unsat') {
      // 无解，脏数据，回退
      return { forced: null, hasForced: false, decided: new Map() };
    }
  }
  if (!hasForced) return { forced, hasForced: false, decided: new Map() };
  // 对非 forced 的剩余变量用平均近似，但 forced 的保持 0/1
  // 注意返回的 forced 是全量近似 map；decided 只含 proven 的 forced，供后台精算跳过已定格
  const approx = approximateComponent(vars, constraints);
  for (const [v, val] of forced) approx.set(v, val);
  return { forced: approx, hasForced: true, decided: forced };
}

export function hasSolutionWithFixedExport(
  vars,
  constraints,
  pos,
  val,
  nodeBudget = CALL_NODE_BUDGET,
) {
  return hasSolutionWithFixed(vars, constraints, pos, val, {
    remaining: nodeBudget,
  });
}

export function solveLargeComponentExport(
  vars,
  constraints,
  nodeBudget = CALL_NODE_BUDGET,
) {
  return solveLargeComponent(vars, constraints, { remaining: nodeBudget });
}
