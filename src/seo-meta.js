// locale -> URL + SEO 元信息：全站语言定义的唯一来源（App.vue 只消费）。
export const LOCALES = [
  { code: 'zh', label: '中文', path: '/' },
  { code: 'en', label: 'English', path: '/en/' },
  { code: 'es', label: 'Español', path: '/es/' },
  { code: 'ru', label: 'Русский', path: '/ru/' },
  { code: 'vi', label: 'Tiếng Việt', path: '/vi/' },
  { code: 'de', label: 'Deutsch', path: '/de/' },
  { code: 'pt', label: 'Português', path: '/pt/' },
  { code: 'fr', label: 'Français', path: '/fr/' },
];

export const HTML_LANG = {
  zh: 'zh-CN',
  en: 'en',
  es: 'es',
  ru: 'ru',
  vi: 'vi',
  de: 'de',
  pt: 'pt-BR',
  fr: 'fr',
};

// 独立落地页清单：前缀 + i18n 命名空间。新增落地页在此登记，
// App.vue / app-header.vue / updateSeoMeta 均按 pageKind 分支。
export const LANDING_PAGES = {
  unblocked: { prefix: '/unblocked' },
  '3d': { prefix: '/3d' },
};

/** 页面类型判定：语言壳是静态文件，SPA 挂载后按 pathname 切内容组件 */
export function pageKindFromPath(pathname) {
  const path = typeof pathname === 'string' ? pathname : '/';
  for (const kind of Object.keys(LANDING_PAGES)) {
    if (path.includes(LANDING_PAGES[kind].prefix)) return kind;
  }
  return 'home';
}

/** 落地页在指定语言下的规范路径（zh 用根路径） */
export function landingPathFor(kind, code) {
  return code === 'zh' ? `/${kind}/` : `/${code}/${kind}/`;
}

/** 游戏壳的语言只看路径。浏览器语言和 localStorage 不能改 canonical。 */
export function localeFromPath(pathname) {
  const path = pathname || '/';
  const prefixed = LOCALES.find((item) => {
    if (item.code === 'zh') return false;
    const prefix = `/${item.code}`;
    return path === prefix || path.startsWith(`${prefix}/`);
  });
  return prefixed?.code ?? 'zh';
}

// 各页面类型的 i18n 文案命名空间
const PAGE_I18N_NS = {
  home: 'meta',
  unblocked: 'unblocked',
  '3d': 'threeD',
};

export function updateSeoMeta(loc, t) {
  const kind = pageKindFromPath(
    typeof window !== 'undefined' ? window.location.pathname : '/',
  );
  const isLanding = kind !== 'home';
  const homePath = LOCALES.find((item) => item.code === loc)?.path ?? '/';
  const pagePath = isLanding ? landingPathFor(kind, loc) : homePath;
  const pageUrl = `https://minesweeper.meathill.com${pagePath}`;
  const ns = PAGE_I18N_NS[kind];
  const title = t(`${ns}.title`);
  const desc = t(`${ns}.description`);
  const ogTitle = t(`${ns}.ogTitle`);
  const ogDesc = t(`${ns}.ogDescription`);

  document.title = title;
  document
    .querySelector('meta[name="description"]')
    ?.setAttribute('content', desc);
  document
    .querySelector('link[rel="canonical"]')
    ?.setAttribute('href', pageUrl);
  document
    .querySelector('meta[property="og:url"]')
    ?.setAttribute('content', pageUrl);
  document
    .querySelector('meta[property="og:title"]')
    ?.setAttribute('content', ogTitle);
  document
    .querySelector('meta[property="og:description"]')
    ?.setAttribute('content', ogDesc);
  document
    .querySelector('meta[name="twitter:title"]')
    ?.setAttribute('content', ogTitle);
  document
    .querySelector('meta[name="twitter:description"]')
    ?.setAttribute('content', ogDesc);
  document.documentElement.lang = HTML_LANG[loc] ?? 'zh-CN';
  // hreflang 全语言互指
  for (const { code, path } of LOCALES) {
    let link = document.querySelector(`link[hreflang="${code}"]`);
    if (!link) {
      link = document.createElement('link');
      link.rel = 'alternate';
      link.hreflang = code;
      document.head.appendChild(link);
    }
    const targetPath = isLanding ? landingPathFor(kind, code) : path;
    link.href = `https://minesweeper.meathill.com${targetPath}`;
  }
  let linkX = document.querySelector('link[hreflang="x-default"]');
  if (!linkX) {
    linkX = document.createElement('link');
    linkX.rel = 'alternate';
    linkX.hreflang = 'x-default';
    document.head.appendChild(linkX);
  }
  linkX.href = isLanding
    ? `https://minesweeper.meathill.com/${kind}/`
    : 'https://minesweeper.meathill.com/';
}
