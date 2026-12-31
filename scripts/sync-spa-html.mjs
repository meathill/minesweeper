import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { brandNetwork } from '../src/brand-network.js';
import { LOCALES } from '../src/seo-meta.js';

const ROOT_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
);
const LOCALES_DIR = path.join(ROOT_DIR, 'src/locales');
const PKG_VERSION = JSON.parse(
  fs.readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf8'),
).version;

const NETWORK_LABEL = {
  zh: '产品网络',
  en: 'Apps',
  es: 'Productos',
  ru: 'Продукты',
  vi: 'Sản phẩm',
  de: 'Produkte',
  pt: 'Produtos',
  fr: 'Produits',
};

const PAGE_NS = {
  home: 'meta',
  unblocked: 'unblocked',
  '3d': 'threeD',
};

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function escapeAttr(value) {
  return escapeHtml(value).replace(/"/g, '&quot;');
}

/** 转义富文本字符串中非 HTML 标签的裸 `<`（如 `<6 红点`），避免 HTML5 parse5 报错 */
export function sanitizeRichHtml(value) {
  return String(value ?? '').replace(/<(?![a-zA-Z/!])/g, '&lt;');
}

const SSR_STYLE_BLOCK = `<style id="ssr-hero-css">
      .ssr-navbar-inner{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:0.5rem 0.75rem;padding-block:0.25rem;min-width:0}
      .ssr-title-group{display:flex;align-items:center;gap:0.5rem;min-width:0;flex:1 1 auto}
      .ssr-title-group h1{font-size:1.125rem;line-height:1.75rem;font-weight:700;margin:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
      @media (min-width:640px){.ssr-title-group h1{font-size:1.25rem}}
      .ssr-actions{display:flex;flex-wrap:wrap;align-items:center;justify-content:flex-start;gap:0.375rem;min-width:0;max-width:100%}
      @media (min-width:640px){.ssr-actions{justify-content:flex-end;gap:0.5rem}}
      .ssr-pill{display:inline-flex;align-items:center;gap:0.3rem;height:2rem;padding:0 0.5rem;border-radius:0.5rem;border:1px solid rgba(127,127,127,0.28);font-size:0.8125rem;line-height:1;white-space:nowrap}
      @media (min-width:640px){.ssr-pill{gap:0.35rem;padding:0 0.625rem;font-size:0.875rem}}
      .ssr-toolbar-2d{min-height:4.75rem;margin-top:0.75rem;background:#1e293b}
      @media (min-width:640px){.ssr-toolbar-2d{min-height:3rem}}
      .ssr-stage-2d{width:18rem;height:18rem;margin:0 auto;background:rgba(148,163,184,0.22);border-radius:2px}
      .ssr-spatial-wrap{display:flex;flex-direction:column;gap:0.75rem;max-width:62rem;margin:0 auto;padding:0 1rem}
      .ssr-spatial-bar{height:2.375rem}
      .ssr-spatial-box{height:min(62vh,620px);min-height:340px;border-radius:1rem;background:rgba(127,127,127,0.1)}
      .ssr-spatial-tip{height:1.25rem;margin:0}
      #ssr-hero p.ssr-intro{font-size:0.875rem;line-height:1.75rem;opacity:0.8;margin:0 0 1.5rem}
    </style>`;

const GA_BLOCK_TEMPLATE = `    <!-- ga:start -->
    <script>
      window.dataLayer = window.dataLayer || [];
      function gtag(){dataLayer.push(arguments);}
      gtag('js', new Date());
      gtag('config', '__GA_ID__');
      addEventListener('load', function () {
        var loadGa = function () {
          var s = document.createElement('script');
          s.async = true;
          s.src = 'https://www.googletagmanager.com/gtag/js?id=__GA_ID__';
          document.head.appendChild(s);
        };
        if ('requestIdleCallback' in window) requestIdleCallback(loadGa, { timeout: 2500 });
        else setTimeout(loadGa, 1500);
      }, { once: true });
    </script>
    <!-- ga:end -->`;

function renderAppShell(code, kind, data) {
  const localeLabel =
    LOCALES.find((item) => item.code === code)?.label ?? '中文';
  const networkLabel = NETWORK_LABEL[code] ?? NETWORK_LABEL.en;
  const headerHtml = [
    '      <header class="navbar bg-base-200">',
    '        <div class="container mx-auto ssr-navbar-inner">',
    '          <div class="ssr-title-group">',
    '            <a class="brand-studio" href="https://meathill.com">Meathill Studio</a>',
    '            <span aria-hidden="true" class="brand-divider"></span>',
    `            <h1>${escapeHtml(data.header.title)}</h1>`,
    `            <span class="text-xs opacity-60 whitespace-nowrap shrink-0">v${escapeHtml(PKG_VERSION)}</span>`,
    '          </div>',
    '          <div class="ssr-actions" aria-hidden="true">',
    `            <span class="ssr-pill">${escapeHtml(data.seo.guidesTitle)}</span>`,
    `            <span class="ssr-pill">${escapeHtml(localeLabel)}</span>`,
    `            <span class="ssr-pill">${escapeHtml(networkLabel)}</span>`,
    `            <span class="ssr-pill"><span class="hidden sm:inline">${escapeHtml(data.header.comment)}</span></span>`,
    `            <span class="ssr-pill">${escapeHtml(data.header.levels.Easy)}</span>`,
    '          </div>',
    '        </div>',
    '      </header>',
  ].join('\n');

  const stageHtml =
    kind === '3d'
      ? [
          '      <div class="ssr-spatial-wrap" aria-hidden="true">',
          '        <div class="ssr-spatial-bar"></div>',
          '        <div class="ssr-spatial-box"></div>',
          '        <p class="ssr-spatial-tip"></p>',
          '      </div>',
        ].join('\n')
      : [
          '      <div class="ssr-toolbar-2d" aria-hidden="true"></div>',
          '      <div class="ssr-stage-2d" aria-hidden="true"></div>',
        ].join('\n');

  return `<div id="app">\n${headerHtml}\n${stageHtml}\n    </div>`;
}

function renderBrandFooter(code, data) {
  const labels =
    code === 'zh'
      ? {
          privacy: '隐私政策',
          terms: '服务条款',
          about: '关于我们',
          contact: '联系方式',
          nav: '产品网络',
          all: '全部产品',
        }
      : {
          privacy: 'Privacy Policy',
          terms: 'Terms of Service',
          about: 'About',
          contact: 'Contact',
          nav: 'Product network',
          all: 'All Products',
        };
  const year = new Date().getFullYear();
  const siteLinks = brandNetwork.footerLinks
    .map(
      (site) =>
        `            <a href="${escapeAttr(site.url)}">${escapeHtml(site.name)}</a>`,
    )
    .join('\n');

  return [
    '      <footer class="brand-footer">',
    '        <div class="brand-footer-inner">',
    '          <div>',
    `            <a class="brand-footer-name" href="${escapeAttr(brandNetwork.organization.url)}">Meathill Studio</a>`,
    `            <p>© ${year} ${escapeHtml(brandNetwork.organization.legalName)}. ${escapeHtml(data.footer.rights)}</p>`,
    '            <p class="mt-2 text-xs">',
    '              <a href="https://meathill.com" target="_blank" rel="noopener">meathill.com</a>',
    `              · <a href="https://meathill.com/privacy" target="_blank" rel="noopener">${escapeHtml(labels.privacy)}</a>`,
    `              · <a href="https://meathill.com/terms" target="_blank" rel="noopener">${escapeHtml(labels.terms)}</a>`,
    `              · <a href="https://meathill.com/about" target="_blank" rel="noopener">${escapeHtml(labels.about)}</a>`,
    `              · <a href="https://meathill.com/contact" target="_blank" rel="noopener">${escapeHtml(labels.contact)}</a>`,
    '            </p>',
    '          </div>',
    `          <nav aria-label="${escapeAttr(labels.nav)}" class="brand-footer-links">`,
    siteLinks,
    `            <a href="${escapeAttr(brandNetwork.allProductsUrl)}">${escapeHtml(labels.all)}</a>`,
    '          </nav>',
    '        </div>',
    '      </footer>',
  ].join('\n');
}

function renderHomeSeo(data) {
  const howToItems = data.seo.howToPlay
    .map((item) => `          <li>${sanitizeRichHtml(item)}</li>`)
    .join('\n');
  const chartItems = data.seo.chartBullets
    .map((item) => `          <li>${sanitizeRichHtml(item)}</li>`)
    .join('\n');
  const progressItems = data.seo.progressSteps
    .map((item) => `          <li>${sanitizeRichHtml(item)}</li>`)
    .join('\n');
  const guideItems = data.seo.guides
    .map(
      (item) =>
        `          <li><a class="link link-hover" href="${escapeAttr(item.href)}">${escapeHtml(item.label)}</a></li>`,
    )
    .join('\n');
  const faqCards = data.faq.items
    .map((item) =>
      [
        '          <div class="bg-base-100 border border-base-300 rounded-box p-4">',
        `            <h3 class="font-semibold">${escapeHtml(item.q)}</h3>`,
        `            <p class="opacity-80 mt-1">${sanitizeRichHtml(item.a)}</p>`,
        '          </div>',
      ].join('\n'),
    )
    .join('\n');

  return [
    '      <section class="container mx-auto max-w-3xl px-4 py-10 mt-6 border-t border-base-300">',
    `        <h2 class="text-2xl font-bold mb-3">${escapeHtml(data.seo.whatIsTitle)}</h2>`,
    `        <p class="ssr-intro">${sanitizeRichHtml(data.seo.whatIsDesc)}</p>`,
    `        <h2 class="text-xl font-bold mt-8 mb-3">${escapeHtml(data.seo.howToPlayTitle)}</h2>`,
    '        <ul class="list-disc ps-5 text-sm leading-7 opacity-80 mb-6">',
    howToItems,
    '        </ul>',
    `        <h2 class="text-xl font-bold mt-8 mb-3">${escapeHtml(data.seo.learningTitle)}</h2>`,
    `        <h3 class="font-semibold mt-4 mb-2">${escapeHtml(data.seo.heatmapTitle)}</h3>`,
    `        <p class="text-sm leading-7 opacity-80 mb-4">${sanitizeRichHtml(data.seo.heatmapDesc)}</p>`,
    `        <h3 class="font-semibold mt-4 mb-2">${escapeHtml(data.seo.efficiencyTitle)}</h3>`,
    `        <p class="text-sm leading-7 opacity-80 mb-4">${sanitizeRichHtml(data.seo.efficiencyDesc)}</p>`,
    `        <h2 class="text-xl font-bold mt-8 mb-3">${escapeHtml(data.seo.chartTitle)}</h2>`,
    `        <p class="text-sm leading-7 opacity-80 mb-2">${sanitizeRichHtml(data.seo.chartDesc)}</p>`,
    '        <ul class="list-disc ps-5 text-sm leading-7 opacity-80 mb-6">',
    chartItems,
    '        </ul>',
    `        <p class="text-sm leading-7 opacity-80 mb-6">${sanitizeRichHtml(data.seo.chartHint)}</p>`,
    `        <h2 class="text-xl font-bold mt-8 mb-3">${escapeHtml(data.seo.progressTitle)}</h2>`,
    '        <ol class="list-decimal ps-5 text-sm leading-7 opacity-80 mb-6">',
    progressItems,
    '        </ol>',
    `        <h2 class="text-xl font-bold mt-8 mb-3">${escapeHtml(data.seo.guidesTitle)}</h2>`,
    '        <ul class="list-disc ps-5 text-sm leading-7 mb-6">',
    guideItems,
    '        </ul>',
    `        <div class="text-xs opacity-60 mt-8">${escapeHtml(data.seo.keywords)}</div>`,
    '      </section>',
    '      <section id="geo-faq" class="container mx-auto max-w-3xl px-4 py-8 mt-2">',
    `        <h2 class="text-xl font-bold mb-4">${escapeHtml(data.faq.title)}</h2>`,
    '        <div class="space-y-4 text-sm leading-7">',
    faqCards,
    '        </div>',
    '      </section>',
  ].join('\n');
}

function renderLandingSeo(kind, data) {
  const is3d = kind === '3d';
  const content = is3d ? data.threeDContent : data.unblockedContent;
  const excludeSegment = is3d ? '/3d' : '/unblocked';
  const secondTitle = is3d ? content.rulesTitle : content.networkTitle;
  const secondDesc = is3d ? content.rulesDesc : content.networkDesc;
  const faqId = is3d ? 'spatial-faq' : 'unblocked-faq';

  const featureItems = content.features
    .map(
      (item) =>
        `          <li><strong>${escapeHtml(item.title)}</strong>${escapeHtml(data.seo.featureSep)}${escapeHtml(item.desc)}</li>`,
    )
    .join('\n');
  const guideItems = (data.seo.guides || [])
    .filter((item) => !item.href?.includes(excludeSegment))
    .map(
      (item) =>
        `          <li><a class="link link-hover" href="${escapeAttr(item.href)}">${escapeHtml(item.label)}</a></li>`,
    )
    .join('\n');
  const faqCards = content.faqItems
    .map((item) =>
      [
        '          <div class="bg-base-100 border border-base-300 rounded-box p-4">',
        `            <h3 class="font-semibold">${escapeHtml(item.q)}</h3>`,
        `            <p class="opacity-80 mt-1">${escapeHtml(item.a)}</p>`,
        '          </div>',
      ].join('\n'),
    )
    .join('\n');

  return [
    '      <section class="container mx-auto max-w-3xl px-4 py-10 mt-6 border-t border-base-300">',
    `        <h2 class="text-2xl font-bold mb-3">${escapeHtml(content.title)}</h2>`,
    `        <p class="ssr-intro">${escapeHtml(content.lede)}</p>`,
    `        <h3 class="text-xl font-bold mt-8 mb-3">${escapeHtml(content.featuresTitle)}</h3>`,
    '        <ul class="list-disc ps-5 text-sm leading-7 opacity-80 mb-6">',
    featureItems,
    '        </ul>',
    `        <h2 class="text-xl font-bold mt-8 mb-3">${escapeHtml(secondTitle)}</h2>`,
    `        <p class="text-sm leading-7 opacity-80 mb-6">${escapeHtml(secondDesc)}</p>`,
    `        <h2 class="text-xl font-bold mt-8 mb-3">${escapeHtml(content.guidesTitle)}</h2>`,
    '        <ul class="list-disc ps-5 text-sm leading-7 mb-6">',
    guideItems,
    '        </ul>',
    `        <div class="text-xs opacity-60 mt-8">${escapeHtml(data.seo.keywords)}</div>`,
    '      </section>',
    `      <section id="${faqId}" class="container mx-auto max-w-3xl px-4 py-8 mt-2">`,
    `        <h2 class="text-xl font-bold mb-4">${escapeHtml(content.faqTitle)}</h2>`,
    '        <div class="space-y-4 text-sm leading-7">',
    faqCards,
    '        </div>',
    '      </section>',
  ].join('\n');
}

export function transformSpaHtml(rawHtml, code, kind, data) {
  const ns = PAGE_NS[kind];
  const meta = data[ns];
  const twitterDesc = meta.twitterDescription ?? meta.ogDescription;

  let html = rawHtml;
  html = html.replace(
    /<title>[\s\S]*?<\/title>/,
    `<title>${escapeHtml(meta.title)}</title>`,
  );
  html = html.replace(
    /<meta name="description" content="[^"]*"\s*\/>/,
    `<meta name="description" content="${escapeAttr(meta.description)}" />`,
  );
  html = html.replace(
    /<meta property="og:title" content="[^"]*"\s*\/>/,
    `<meta property="og:title" content="${escapeAttr(meta.ogTitle)}" />`,
  );
  html = html.replace(
    /<meta property="og:description" content="[^"]*"\s*\/>/,
    `<meta property="og:description" content="${escapeAttr(meta.ogDescription)}" />`,
  );
  html = html.replace(
    /<meta name="twitter:title" content="[^"]*"\s*\/>/,
    `<meta name="twitter:title" content="${escapeAttr(meta.ogTitle)}" />`,
  );
  html = html.replace(
    /<meta name="twitter:description" content="[^"]*"\s*\/>/,
    `<meta name="twitter:description" content="${escapeAttr(twitterDesc)}" />`,
  );

  // 统一 GA4 非阻塞排队加载块
  html = html.replace(
    /[ \t]*<!-- ga:start -->[\s\S]*?<!-- ga:end -->/,
    GA_BLOCK_TEMPLATE,
  );

  // 更新内联骨架与首屏样式
  html = html.replace(
    /<style id="ssr-hero-css">[\s\S]*?<\/style>/,
    SSR_STYLE_BLOCK,
  );

  // 替换 <div id="app">...</body> 之间的主体：#app 同构骨架 + 外部持久化 #ssr-hero + 主模块入口
  const appShell = renderAppShell(code, kind, data);
  const seoBody =
    kind === 'home' ? renderHomeSeo(data) : renderLandingSeo(kind, data);
  const footerHtml = renderBrandFooter(code, data);
  const heroBlock = [
    `    <main id="ssr-hero" data-seo-locale="${code}" data-seo-kind="${kind}">`,
    seoBody,
    footerHtml,
    '    </main>',
  ].join('\n');

  html = html.replace(
    /<div id="app">[\s\S]*?<\/body>/,
    `${appShell}\n${heroBlock}\n    <script type="module" src="/src/main.js"></script>\n  </body>`,
  );

  return html;
}

export function syncAllSpaHtml({ checkOnly = false } = {}) {
  const kinds = ['home', 'unblocked', '3d'];
  const changed = [];

  for (const kind of kinds) {
    for (const { code } of LOCALES) {
      const data = JSON.parse(
        fs.readFileSync(path.join(LOCALES_DIR, `${code}.json`), 'utf8'),
      );
      const file =
        kind === 'home'
          ? code === 'zh'
            ? path.join(ROOT_DIR, 'index.html')
            : path.join(ROOT_DIR, 'public', code, 'index.html')
          : code === 'zh'
            ? path.join(ROOT_DIR, 'public', kind, 'index.html')
            : path.join(ROOT_DIR, 'public', code, kind, 'index.html');

      const prev = fs.readFileSync(file, 'utf8');
      const next = transformSpaHtml(prev, code, kind, data);
      if (next !== prev) {
        changed.push(path.relative(ROOT_DIR, file));
        if (!checkOnly) {
          fs.writeFileSync(file, next);
        }
      }
    }
  }
  return changed;
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const changed = syncAllSpaHtml();
  console.log(`Synced ${changed.length} SPA HTML file(s).`);
}
