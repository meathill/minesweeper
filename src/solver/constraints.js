import { getNeighbors2D } from '../utils/grid-2d.ts';

export function buildConstraints(
  grid,
  row,
  column,
  { trustFlags = false, constrainZeroCells = false, neighborsOf = null } = {},
) {
  const constraints = [];
  let hasContradiction = false;
  for (let idx = 0; idx < grid.length; idx++) {
    const cell = grid[idx];
    if (!cell.isOpen) continue;
    const count = cell.count || 0;
    if (count === 0 && !constrainZeroCells) continue;
    // neighborsOf：立体棋盘注入的邻接函数（共点规则等）；缺省回退矩形 8 邻域
    const neighbors = neighborsOf
      ? neighborsOf(idx)
      : getNeighbors2D(idx, row, column);
    const unknown = [];
    let adjacentFlags = 0;
    for (const n of neighbors) {
      if (!grid[n].isOpen) {
        if (trustFlags && grid[n].isFlag) adjacentFlags++;
        else unknown.push(n);
      }
    }
    const need = count - adjacentFlags;
    if (unknown.length === 0) {
      if (need !== 0) hasContradiction = true;
      continue;
    }
    if (need < 0 || need > unknown.length) {
      hasContradiction = true;
      continue;
    }
    constraints.push({ vars: unknown, need });
  }
  return { constraints, hasContradiction };
}

export function splitComponents(constraints) {
  // vars -> constraint indices
  const varToCs = new Map();
  constraints.forEach((c, ci) => {
    for (const v of c.vars) {
      if (!varToCs.has(v)) varToCs.set(v, []);
      varToCs.get(v).push(ci);
    }
  });
  const visited = new Set();
  const components = [];
  for (let ci = 0; ci < constraints.length; ci++) {
    if (visited.has(ci)) continue;
    const queue = [ci];
    visited.add(ci);
    const compVars = new Set();
    const compCs = [];
    let qh = 0;
    while (qh < queue.length) {
      const cur = queue[qh++];
      const c = constraints[cur];
      compCs.push(c);
      for (const v of c.vars) {
        compVars.add(v);
        const peers = varToCs.get(v) || [];
        for (const p of peers) {
          if (!visited.has(p)) {
            visited.add(p);
            queue.push(p);
          }
        }
      }
    }
    components.push({ vars: [...compVars], constraints: compCs });
  }
  return components;
}

// O(n) 约束传播 + 重叠边界收紧，迭代至不动点：
//  1. 代入已定格：need==0 → 全安全；need==len → 全雷；
//  2. 两两重叠分析：交集 I 的雷数被两侧夹出 [lo,hi]，任一子区域（I/A\B/B\A）
//     计数坍缩为精确值就派生为新约束。子集规则是特例（A⊂B 时 B\A 精确）；
//     互不包含的重叠（如 {a,b,c}=1 与 {b,c,d}=2）也能推出 a=0、d=1。
// 定死的格子直接从约束中排除，剩下的约束变小、分量分裂，后续搜索只处理真正模糊的核。
// 脏约束/矛盾对（真实对局不可能出现）按既有语义丢弃并标记 contradiction。
// 规模保护：约束太多时跳过派生（O(c²)，留给搜索处理）；轮次封顶防 pathological。
export const PROPAGATE_MAX_ROUNDS = 20;
export const SUBSET_MAX_CONSTRAINTS = 500;

function constraintKey(vars, need) {
  return `${[...vars].sort((a, b) => a - b).join(',')}:${need}`;
}

export function propagateConstraints(constraints) {
  const decided = new Map(); // var -> 0/1（逻辑蕴含，与精确搜索结论一致）
  let contradiction = false; // 出现过矛盾约束（真实对局不可能；脏盘面时调用方应标近似）
  let active = constraints.map((c) => ({ vars: [...c.vars], need: c.need }));
  const seen = new Set(active.map((c) => constraintKey(c.vars, c.need)));
  const needByVars = new Map(); // 变量集key -> need，用于 O(1) 发现同集异 need（矛盾）
  for (const c of active) {
    needByVars.set([...c.vars].sort((a, b) => a - b).join(','), c.need);
  }
  let changed = true;
  let rounds = 0;
  while (changed && rounds++ < PROPAGATE_MAX_ROUNDS) {
    changed = false;
    // --- 代入已定格并化简 ---
    const next = [];
    for (const c of active) {
      const vars = [];
      let need = c.need;
      for (const v of c.vars) {
        if (decided.has(v)) {
          if (decided.get(v) === 1) need--;
        } else {
          vars.push(v);
        }
      }
      if (need < 0 || need > vars.length) {
        contradiction = true;
        continue;
      } // 脏约束，丢弃
      if (vars.length === 0) continue; // 恒真，丢弃
      if (need === 0) {
        for (const v of vars) {
          if (!decided.has(v)) {
            decided.set(v, 0);
            changed = true;
          }
        }
      } else if (need === vars.length) {
        for (const v of vars) {
          if (!decided.has(v)) {
            decided.set(v, 1);
            changed = true;
          }
        }
      } else {
        next.push({ vars, need });
      }
    }
    active = next;
    // --- 两两重叠分析派生新约束（无序对，每对只算一次） ---
    if (active.length > 1 && active.length <= SUBSET_MAX_CONSTRAINTS) {
      const sets = active.map((c) => new Set(c.vars));
      const m = active.length; // 本轮只看快照；新派生的下轮参与，保证 sets 下标有效
      let derived = 0;
      for (let i = 0; i < m; i++) {
        const A = active[i];
        for (let j = i + 1; j < m; j++) {
          const B = active[j];
          const setA = sets[i];
          const setB = sets[j];
          const inter = [];
          const aOnly = [];
          for (const v of A.vars) (setB.has(v) ? inter : aOnly).push(v);
          if (inter.length === 0) continue; // 不相交：派生不出新东西
          const bOnly = B.vars.filter((v) => !setA.has(v));
          // 交集雷数的合法区间（两侧约束联立）
          const loI = Math.max(0, A.need - aOnly.length, B.need - bOnly.length);
          const hiI = Math.min(inter.length, A.need, B.need);
          if (loI > hiI) {
            contradiction = true;
            continue;
          } // 该对无解：脏盘面
          // 坍缩的子区域计数是精确值（任何全局解限制到该对上都是其解，计数守恒）：
          // I 精确；A\B = needA - mines(I)；B\A 同理
          const regions = [];
          if (loI === hiI) regions.push([inter, loI]);
          const loA = A.need - hiI;
          const hiA = A.need - loI;
          if (loA === hiA) regions.push([aOnly, loA]);
          const loB = B.need - hiI;
          const hiB = B.need - loI;
          if (loB === hiB) regions.push([bOnly, loB]);
          for (const [vars, need] of regions) {
            if (vars.length === 0) {
              if (need !== 0) contradiction = true;
              continue;
            }
            if (need < 0 || need > vars.length) {
              contradiction = true;
              continue;
            }
            const sortedKey = vars
              .slice()
              .sort((a, b) => a - b)
              .join(',');
            const prev = needByVars.get(sortedKey);
            if (prev !== undefined && prev !== need) {
              contradiction = true;
              continue;
            }
            const key = `${sortedKey}:${need}`;
            if (seen.has(key)) continue;
            seen.add(key);
            needByVars.set(sortedKey, need);
            active.push({ vars, need });
            derived++;
          }
        }
      }
      if (derived) changed = true;
    }
  }
  return { decided, constraints: active, contradiction };
}
