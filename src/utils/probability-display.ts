const FRACTION_DENOMINATORS = [2, 3, 4, 6, 8] as const;

// 0 绿 (#22c55e) → 0.5 黄 (#eab308) → 1 红 (#ef4444)，75% alpha 叠加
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

export function formatProbFraction(p: number): string {
  for (const denom of FRACTION_DENOMINATORS) {
    const numer = Math.round(p * denom);
    if (Math.abs(numer / denom - p) < 0.015) {
      return `${numer}/${denom}`;
    }
  }
  return `${Math.round(p * 100)}%`;
}
