<script setup>
import {
  computed,
  defineAsyncComponent,
  onMounted,
  onUnmounted,
  ref,
  watch,
} from 'vue';
import { useI18n } from 'vue-i18n';
import AppHeader from './app-header.vue';
import MinesweeperGame from './minesweeper-game.vue';
import SeoHomeContent from './seo-home-content.vue';
import SeoUnblockedContent from './seo-unblocked-content.vue';
import BrandFooter from './brand-footer.vue';
import CommentDialog from './comment-dialog.vue';
import { pageKindFromPath, updateSeoMeta } from './seo-meta.js';

// /3d 立体扫雷页：组件（含 three.js 渲染层）异步加载，主 bundle 不受影响
const SpatialGame = defineAsyncComponent(
  () => import('./spatial/spatial-game.vue'),
);
const Seo3DContent = defineAsyncComponent(() => import('./seo-3d-content.vue'));

const { t, locale } = useI18n();

const commentDialogRef = ref(null);
const pageKind = ref(
  typeof window !== 'undefined'
    ? pageKindFromPath(window.location.pathname)
    : 'home',
);

const gameComponent = computed(() =>
  pageKind.value === '3d' ? SpatialGame : MinesweeperGame,
);
const seoComponent = computed(() => {
  if (pageKind.value === 'unblocked') return SeoUnblockedContent;
  if (pageKind.value === '3d') return Seo3DContent;
  return SeoHomeContent;
});

function openComments() {
  commentDialogRef.value?.open();
}

function updateRouteState() {
  if (typeof window !== 'undefined') {
    pageKind.value = pageKindFromPath(window.location.pathname);
  }
}

watch(locale, (code) => {
  updateSeoMeta(code, t);
});

onMounted(() => {
  updateRouteState();
  updateSeoMeta(locale.value, t);
  window.addEventListener('popstate', updateRouteState);
});

onUnmounted(() => {
  window.removeEventListener('popstate', updateRouteState);
});
</script>

<template>
  <AppHeader
    :page-kind="pageKind"
    @open-comments="openComments"
    @locale-changed="updateRouteState"
  />
  <component :is="gameComponent" />
  <component :is="seoComponent" />
  <BrandFooter />
  <CommentDialog ref="commentDialogRef" />
</template>
