import { createPinia } from 'pinia';
import { createApp } from 'vue';
import App from './App.vue';
import './style/index.css';
import 'colors.css/src/_variables.css';
import {
  ensureLocaleMessages,
  getInitialLocale,
  HTML_LANG,
  i18n,
  setLocale,
} from './i18n.js';

const ADSENSE_SRC =
  'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-9946806099979342';

/**
 * 延迟注入 AdSense：避开首屏 CSS/JS 下载与 LCP 渲染窗口，
 * 在用户首次交互或 load 后空闲时立即加载，消除移动端首屏带宽争抢与主线程阻塞。
 */
function scheduleAdsense() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  let loaded = false;
  const interactionEvents = ['pointerdown', 'keydown', 'touchstart', 'scroll'];

  function loadScript() {
    if (loaded) return;
    loaded = true;
    for (const evt of interactionEvents) {
      window.removeEventListener(evt, loadScript);
    }
    if (document.querySelector(`script[src="${ADSENSE_SRC}"]`)) return;
    const script = document.createElement('script');
    script.async = true;
    script.src = ADSENSE_SRC;
    script.crossOrigin = 'anonymous';
    document.head.appendChild(script);
  }

  for (const evt of interactionEvents) {
    window.addEventListener(evt, loadScript, { once: true, passive: true });
  }

  function scheduleOnIdle() {
    if ('requestIdleCallback' in window) {
      window.requestIdleCallback(loadScript, { timeout: 3000 });
    } else {
      setTimeout(loadScript, 2000);
    }
  }

  if (document.readyState === 'complete') {
    scheduleOnIdle();
  } else {
    window.addEventListener('load', scheduleOnIdle, { once: true });
  }
}

async function bootstrap() {
  const initialLocale = getInitialLocale();
  await ensureLocaleMessages(initialLocale);
  document.documentElement.lang = HTML_LANG[initialLocale] ?? 'zh-CN';

  const app = createApp(App);
  const pinia = createPinia();

  app.use(pinia);
  app.use(i18n);
  app.mount('#app');

  scheduleAdsense();
}

void bootstrap();

// expose for debugging
if (typeof window !== 'undefined') window.__setLocale = setLocale;
