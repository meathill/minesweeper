<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useLearningStore } from '../store/learningStore.js';
import { useSpatialStore } from './spatialStore.ts';
import type { PaintOptions } from './palette.ts';
import type { SpatialScene } from './spatial-scene.ts';

// 立体扫雷宿主组件（/3d 页）：工具栏 + three.js 舞台。
// three.js 经动态 import 加载，2D 主站用户不会下载这部分代码。
const { t } = useI18n();
const store = useSpatialStore();
const learning = useLearningStore();
const stage = ref<HTMLElement | null>(null);

let scene: SpatialScene | null = null;
let darkQuery: MediaQueryList | null = null;
const confetti = ref<{
  addConfetti(options?: { confettiNumber?: number }): void;
} | null>(null);

const sceneKind = computed(() =>
  store.variant === 'cube' ? 'cube' : 'polyhedron',
);
const timeText = computed(() => String(store.timeCount).padStart(3, '0'));
const faceEmoji = computed(() => {
  if (store.isSuccess) return '😎';
  if (store.isFailed) return '😵';
  return '😊';
});

const variantModel = computed({
  get: () => store.variant,
  set: (value) => store.start(value, store.difficulty),
});
const difficultyModel = computed({
  get: () => store.difficulty,
  set: (value) => store.start(store.variant, value),
});

function paintOptions(): PaintOptions {
  return {
    darkScheme: darkQuery?.matches ?? false,
    probabilities: learning.showProbability ? store.probabilities : undefined,
  };
}

function redraw(): void {
  scene?.redraw(store.cells, paintOptions());
}

function rebuildBoard(): void {
  if (!scene || !store.geometry) return;
  scene.setBoard(store.geometry, sceneKind.value);
  redraw();
}

async function fireConfetti(): Promise<void> {
  try {
    if (!confetti.value) {
      const { default: JsConfetti } = await import('js-confetti');
      confetti.value = new JsConfetti();
    }
    confetti.value.addConfetti({ confettiNumber: 500 });
  } catch {
    // 无 DOM 环境跳过撒花
  }
}

onMounted(async () => {
  store.start();
  darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
  darkQuery.addEventListener('change', redraw);
  const [{ SpatialScene: SceneClass }] = await Promise.all([
    import('./spatial-scene.ts'),
  ]);
  if (!stage.value) return;
  scene = new SceneClass(stage.value, {
    onOpen: (index) => store.handleOpen(index),
    onFlag: (index) => store.handleMark(index),
    onChord: (index) => store.handleChord(index),
  });
  rebuildBoard();
  watch(() => store.boardVersion, redraw);
  watch(() => learning.showProbability, redraw);
  watch(() => [store.variant, store.difficulty], rebuildBoard);
  watch(
    () => store.isSuccess,
    (success) => {
      if (success) void fireConfetti();
    },
  );
});

onBeforeUnmount(() => {
  darkQuery?.removeEventListener('change', redraw);
  scene?.dispose();
  scene = null;
});
</script>

<template>
  <section class="spatial-game" :class="{ 'game-over': !store.isStart }">
    <div class="spatial-toolbar">
      <div class="spatial-status">
        <button
          type="button"
          class="spatial-face"
          :title="t('spatial.restart')"
          @click="store.start()"
        >
          {{ faceEmoji }}
        </button>
        <span class="spatial-badge">{{ store.bombsLeft }} 🚩</span>
        <span class="spatial-badge">{{ timeText }} ⏱</span>
      </div>
      <div class="spatial-controls">
        <select v-model="variantModel" class="spatial-select" :aria-label="t('spatial.variant')">
          <option value="cube">{{ t('spatial.cube') }}</option>
          <option value="football">{{ t('spatial.football') }}</option>
        </select>
        <select v-model="difficultyModel" class="spatial-select" :aria-label="t('spatial.difficulty')">
          <option value="easy">{{ t('spatial.easy') }}</option>
          <option value="medium">{{ t('spatial.medium') }}</option>
          <option value="hard">{{ t('spatial.hard') }}</option>
        </select>
        <label class="spatial-learning">
          <input v-model="learning.showProbability" type="checkbox" />
          {{ t('spatial.learning') }}
        </label>
      </div>
    </div>
    <div ref="stage" class="spatial-stage"></div>
    <p class="spatial-hint">{{ t('spatial.hint') }}</p>
  </section>
</template>

<style scoped>
.spatial-game {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  max-width: 62rem;
  margin: 0 auto;
  padding: 0 1rem;
}
.spatial-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem 1rem;
}
.spatial-status {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}
.spatial-face {
  font-size: 1.5rem;
  line-height: 1;
  padding: 0.25rem 0.5rem;
  border: 2px solid rgba(0, 0, 0, 0.15);
  border-radius: 0.5rem;
  background: rgba(127, 127, 127, 0.08);
  cursor: pointer;
}
.spatial-badge {
  font-variant-numeric: tabular-nums;
  font-weight: 600;
  padding: 0.25rem 0.6rem;
  border-radius: 999px;
  background: rgba(127, 127, 127, 0.12);
}
.spatial-controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
}
.spatial-select {
  padding: 0.3rem 0.6rem;
  border-radius: 0.5rem;
  border: 1px solid rgba(127, 127, 127, 0.4);
  background: transparent;
  color: inherit;
  font: inherit;
}
.spatial-learning {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  font-size: 0.9rem;
  cursor: pointer;
}
.spatial-stage {
  height: min(62vh, 620px);
  min-height: 340px;
  border-radius: 1rem;
  overflow: hidden;
  background: radial-gradient(circle at 50% 30%, rgba(127, 127, 127, 0.14), rgba(0, 0, 0, 0.08));
  touch-action: none;
}
.spatial-canvas {
  display: block;
  width: 100%;
  height: 100%;
}
.spatial-hint {
  margin: 0;
  font-size: 0.85rem;
  opacity: 0.65;
  text-align: center;
}
</style>
