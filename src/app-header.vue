<script setup>
import { computed } from 'vue';
import { PhChatDots as ChatDotsIcon } from '@phosphor-icons/vue';
import { useI18n } from 'vue-i18n';
import { version } from '../package.json';
import CossDropdown from './coss-dropdown.vue';
import BrandSiteSwitcher from './brand-site-switcher.vue';
import { Levels } from './data';
import { useGameStore } from './store/gameStore';
import { LOCALES, landingPathFor, updateSeoMeta } from './seo-meta.js';
import { setLocale } from './i18n.js';
import { trackEvent } from './analytics.js';

const props = defineProps({
  // 页面类型：home / unblocked / 3d（落地页切换语言时保持同页路径）
  pageKind: {
    type: String,
    default: 'home',
  },
});

const emit = defineEmits(['open-comments', 'locale-changed']);

const { t, te, tm, locale } = useI18n();
const game = useGameStore();

// 教程下拉过滤当前落地页自链（首页无自链条目，天然全量展示）
const seoGuideLinks = computed(() => {
  const all = tm('seo.guides') || [];
  if (props.pageKind === 'home') return all;
  const selfPath = landingPathFor(props.pageKind, locale.value);
  return all.filter((item) => item.href !== selfPath);
});

async function switchLocale(code, closeFn) {
  closeFn?.();
  if (code === locale.value) return;
  const basePath = LOCALES.find((item) => item.code === code)?.path ?? '/';
  const target =
    props.pageKind !== 'home' ? landingPathFor(props.pageKind, code) : basePath;
  await setLocale(code);
  if (location.pathname !== target) {
    history.pushState(null, '', target);
  }
  updateSeoMeta(code, t, te);
  trackEvent('locale_switch', { to_locale: code, level: game.level });
  emit('locale-changed', code);
}

function getLocaleHref(item) {
  if (props.pageKind !== 'home') {
    return landingPathFor(props.pageKind, item.code);
  }
  return item.path;
}

function selectLevel(key, closeFn) {
  if (key === 'Custom') return;
  game.level = key;
  game.onLevelChange(key);
  closeFn?.();
}
</script>

<template>
  <header class="navbar bg-base-200">
    <div class="container mx-auto flex flex-wrap items-center justify-between gap-x-3 gap-y-2 py-1 min-w-0">
      <div class="flex items-center gap-2 min-w-0 flex-auto">
        <a class="brand-studio" href="https://meathill.com">Meathill Studio</a>
        <span aria-hidden="true" class="brand-divider"></span>
        <h1 class="text-lg sm:text-xl font-bold truncate">{{ t('header.title') }}</h1>
        <span class="text-xs opacity-60 whitespace-nowrap shrink-0">v{{ version }}</span>
      </div>
      <div class="flex items-center gap-1.5 sm:gap-2 flex-wrap justify-start sm:justify-end min-w-0 max-w-full">
        <CossDropdown :label="t('seo.guidesTitle')" panel-class="coss-dropdown-wide">
          <template #default="{ close }">
            <a
              v-for="(item, idx) in seoGuideLinks"
              :key="idx"
              class="coss-dropdown-item"
              :href="item.href"
              @click="close"
            >
              <span>{{ item.label }}</span>
            </a>
          </template>
        </CossDropdown>
        <CossDropdown :label="LOCALES.find((item) => item.code === locale)?.label">
          <template #default="{ close }">
            <a
              v-for="item in LOCALES"
              :key="item.code"
              class="coss-dropdown-item"
              :href="getLocaleHref(item)"
              :aria-current="item.code === locale ? 'page' : undefined"
              @click.prevent="switchLocale(item.code, close)"
            >
              <span>{{ item.label }}</span>
              <span v-if="item.code === locale" class="coss-dropdown-check" aria-hidden="true">✓</span>
            </a>
          </template>
        </CossDropdown>
        <BrandSiteSwitcher />
        <button
          type="button"
          id="comment-toggle"
          class="coss-header-btn"
          :aria-label="t('header.comment')"
          :title="t('header.comment')"
          @click="emit('open-comments')"
        >
          <ChatDotsIcon :size="16" aria-hidden="true" />
          <span class="hidden sm:inline">{{ t('header.comment') }}</span>
        </button>
        <CossDropdown :label="t(`header.levels.${game.level}`)">
          <template #default="{ close }">
            <button
              v-for="(item, key) in Levels"
              :key="key"
              type="button"
              class="coss-dropdown-item"
              :class="{ 'is-active': game.level === key }"
              :disabled="key === 'Custom'"
              @click="selectLevel(key, close)"
            >
              <span>{{ t(`header.levels.${key}`) }}</span>
              <span v-if="game.level === key" class="coss-dropdown-check" aria-hidden="true">✓</span>
            </button>
          </template>
        </CossDropdown>
      </div>
    </div>
  </header>
</template>

