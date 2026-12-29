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
import { setLocale } from './i18n.js';
import MinesweeperGame from './minesweeper-game.vue';
import { localeFromPath, pageKindFromPath, updateSeoMeta } from './seo-meta.js';

// 非首屏或按路由分支加载的组件全部异步拆分，缩小首屏主包与解析耗时
const SpatialGame = defineAsyncComponent(
  () => import('./spatial/spatial-game.vue'),
);
const SeoHomeContent = defineAsyncComponent(
  () => import('./seo-home-content.vue'),
);
const SeoUnblockedContent = defineAsyncComponent(
  () => import('./seo-unblocked-content.vue'),
);
const Seo3DContent = defineAsyncComponent(() => import('./seo-3d-content.vue'));
const BrandFooter = defineAsyncComponent(() => import('./brand-footer.vue'));
const CommentDialog = defineAsyncComponent(
  () => import('./comment-dialog.vue'),
);

const { t, te, locale } = useI18n();

const pageKind = ref(
  typeof window !== 'undefined'
    ? pageKindFromPath(window.location.pathname)
    : 'home',
);

// 若 HTML 已静态预渲染了匹配当前语言与页面类型的 #ssr-hero，首次挂载直接复用该静态 DOM，
// 避免销毁重绘抢走 LCP；仅在客户端无刷新切换语言/路由时移除静态块并由动态组件接管。
const initialStaticHero =
  typeof document !== 'undefined' ? document.getElementById('ssr-hero') : null;
const isStaticHeroMatched = Boolean(
  initialStaticHero &&
    initialStaticHero.dataset.seoLocale === locale.value &&
    initialStaticHero.dataset.seoKind === pageKind.value,
);
if (initialStaticHero && !isStaticHeroMatched) {
  initialStaticHero.remove();
}
const useDynamicSeo = ref(!isStaticHeroMatched);

const shouldLoadComment = ref(false);
const pendingOpenComment = ref(false);
const commentDialogRef = ref(null);

const gameComponent = computed(() =>
  pageKind.value === '3d' ? SpatialGame : MinesweeperGame,
);
const seoComponent = computed(() => {
  if (pageKind.value === 'unblocked') return SeoUnblockedContent;
  if (pageKind.value === '3d') return Seo3DContent;
  return SeoHomeContent;
});

function activateDynamicSeo() {
  if (!useDynamicSeo.value) {
    if (typeof document !== 'undefined') {
      document.getElementById('ssr-hero')?.remove();
    }
    useDynamicSeo.value = true;
  }
}

function openComments() {
  if (commentDialogRef.value) {
    commentDialogRef.value.open();
    return;
  }
  pendingOpenComment.value = true;
  shouldLoadComment.value = true;
}

watch(commentDialogRef, (dialog) => {
  if (dialog && pendingOpenComment.value) {
    pendingOpenComment.value = false;
    dialog.open();
  }
});

function updateRouteState() {
  if (typeof window === 'undefined') return;
  const nextKind = pageKindFromPath(window.location.pathname);
  if (nextKind !== pageKind.value) {
    pageKind.value = nextKind;
    activateDynamicSeo();
  }
}

async function handlePopState() {
  if (typeof window === 'undefined') return;
  updateRouteState();
  const nextLocale = localeFromPath(window.location.pathname);
  if (nextLocale !== locale.value) {
    await setLocale(nextLocale);
  }
  updateSeoMeta(locale.value, t, te);
}

watch(locale, (code) => {
  activateDynamicSeo();
  updateSeoMeta(code, t, te);
});

onMounted(() => {
  updateRouteState();
  updateSeoMeta(locale.value, t, te);
  window.addEventListener('popstate', handlePopState);
});

onUnmounted(() => {
  window.removeEventListener('popstate', handlePopState);
});
</script>

<template>
  <AppHeader
    :page-kind="pageKind"
    @open-comments="openComments"
    @locale-changed="updateRouteState"
  />
  <component :is="gameComponent" />
  <template v-if="useDynamicSeo">
    <component :is="seoComponent" />
    <BrandFooter />
  </template>
  <CommentDialog v-if="shouldLoadComment" ref="commentDialogRef" />
</template>
