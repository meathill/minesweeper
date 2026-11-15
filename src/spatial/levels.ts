import { createCubeGeometry } from '../geometry/cube.ts';
import { createFootballGeometry } from '../geometry/football.ts';
import type { BoardGeometry } from '../geometry/types.ts';

export type SpatialVariant = 'cube' | 'football';
export type SpatialDifficulty = 'easy' | 'medium' | 'hard';

// 难度参考 2D 三档的格数与雷密度
// （Easy 81/10=12.3%、Medium 256/40=15.6%、Hard 480/99=20.6%）
export interface SpatialLevelSpec {
  readonly variant: SpatialVariant;
  readonly difficulty: SpatialDifficulty;
  readonly bombNumber: number;
  /** 魔方每面边长；足球无网格概念，恒为 0 */
  readonly faceSize: number;
}

export const SPATIAL_LEVELS: readonly SpatialLevelSpec[] = [
  { variant: 'cube', difficulty: 'easy', faceSize: 4, bombNumber: 12 },
  { variant: 'cube', difficulty: 'medium', faceSize: 7, bombNumber: 46 },
  { variant: 'cube', difficulty: 'hard', faceSize: 9, bombNumber: 99 },
  { variant: 'football', difficulty: 'easy', faceSize: 0, bombNumber: 4 },
  { variant: 'football', difficulty: 'medium', faceSize: 0, bombNumber: 6 },
  { variant: 'football', difficulty: 'hard', faceSize: 0, bombNumber: 8 },
];

export function getSpatialLevel(
  variant: SpatialVariant,
  difficulty: SpatialDifficulty,
): SpatialLevelSpec {
  const spec = SPATIAL_LEVELS.find(
    (level) => level.variant === variant && level.difficulty === difficulty,
  );
  if (!spec) throw new Error(`未知的立体难度：${variant}/${difficulty}`);
  return spec;
}

export function createGeometry(
  variant: SpatialVariant,
  faceSize: number,
): BoardGeometry {
  return variant === 'cube'
    ? createCubeGeometry(faceSize)
    : createFootballGeometry();
}

// 变体/难度选择持久化。key 与 2D 主站的 level 区分，互不影响。
const VARIANT_KEY = '3d-variant';
const DIFFICULTY_KEY = '3d-difficulty';

const DIFFICULTIES: readonly SpatialDifficulty[] = ['easy', 'medium', 'hard'];

function isVariant(value: unknown): value is SpatialVariant {
  return value === 'cube' || value === 'football';
}

function isDifficulty(value: unknown): value is SpatialDifficulty {
  return DIFFICULTIES.includes(value as SpatialDifficulty);
}

export function loadSpatialSelection(): {
  variant: SpatialVariant;
  difficulty: SpatialDifficulty;
} {
  const result = { variant: 'cube', difficulty: 'easy' } as {
    variant: SpatialVariant;
    difficulty: SpatialDifficulty;
  };
  if (typeof localStorage === 'undefined') return result;
  const variant = localStorage.getItem(VARIANT_KEY);
  const difficulty = localStorage.getItem(DIFFICULTY_KEY);
  if (isVariant(variant)) result.variant = variant;
  if (isDifficulty(difficulty)) result.difficulty = difficulty;
  return result;
}

export function saveSpatialSelection(
  variant: SpatialVariant,
  difficulty: SpatialDifficulty,
): void {
  if (typeof localStorage === 'undefined') return;
  localStorage.setItem(VARIANT_KEY, variant);
  localStorage.setItem(DIFFICULTY_KEY, difficulty);
}
