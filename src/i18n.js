import { createI18n } from 'vue-i18n';
import { plainMessageCompiler } from './i18n-compiler.ts';
import { HTML_LANG, LOCALES, localeFromPath } from './seo-meta.js';

export const SUPPORTED_LOCALES = LOCALES.map((l) => l.code);
export { HTML_LANG };

const LOCALE_LOADERS = {
  zh: () => import('./locales/zh.json'),
  en: () => import('./locales/en.json'),
  es: () => import('./locales/es.json'),
  ru: () => import('./locales/ru.json'),
  vi: () => import('./locales/vi.json'),
  de: () => import('./locales/de.json'),
  pt: () => import('./locales/pt.json'),
  fr: () => import('./locales/fr.json'),
};

const loadedLocales = new Set();

export function getInitialLocale() {
  if (typeof window === 'undefined') return 'zh';
  return localeFromPath(window.location.pathname);
}

const initialLocale = getInitialLocale();

export const i18n = createI18n({
  legacy: false,
  locale: initialLocale,
  fallbackLocale: initialLocale,
  warnHtmlMessage: false,
  messageCompiler: plainMessageCompiler,
  messages: {},
});

export async function ensureLocaleMessages(locale) {
  const code = LOCALE_LOADERS[locale] ? locale : 'zh';
  if (loadedLocales.has(code)) return code;
  const mod = await LOCALE_LOADERS[code]();
  i18n.global.setLocaleMessage(code, mod.default ?? mod);
  loadedLocales.add(code);
  return code;
}

export async function setLocale(locale) {
  const code = await ensureLocaleMessages(locale);
  i18n.global.locale.value = code;
  localStorage.setItem('locale', code);
  document.documentElement.lang = HTML_LANG[code] ?? 'zh-CN';
}
