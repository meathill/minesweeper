// 把内容子站（Astro）的构建产物并入游戏 SPA 的 dist/，并重建整站 sitemap.xml。
// 前置条件：已运行 `vite build`（生成 dist/）和 `astro build`（生成 site/dist/）。
import {
  cpSync,
  existsSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { listSpaEntries } from '../src/seo-meta.js';

const rootDir = path.resolve(import.meta.dirname, '..');
const distDir = path.join(rootDir, 'dist');
const contentDistDir = path.join(rootDir, 'site', 'dist');
const SITE_URL = 'https://minesweeper.meathill.com';
const SPA_ENTRIES = listSpaEntries();

/** 把 vite 注入到根 index.html 的 CSS/JS 资源同步到各语言首页，并按语种预加载对应语言包 chunk */
function patchLocaleGameHtmlAssets() {
  const mainHtmlPath = path.join(distDir, 'index.html');
  const mainHtml = readFileSync(mainHtmlPath, 'utf8');
  const cssLinks = [
    ...mainHtml.matchAll(/<link\s+rel="stylesheet"[^>]*\/assets\/[^>]*>/g),
  ].map((m) => m[0]);
  const modulePreloads = [
    ...mainHtml.matchAll(/<link\s+rel="modulepreload"[^>]*>/g),
  ].map((m) => m[0]);
  const moduleScripts = [
    ...mainHtml.matchAll(/<script\s+type="module"[^>]*><\/script>/g),
  ].map((m) => m[0]);
  if (!moduleScripts.length) {
    console.error('根 index.html 未找到 type=module 脚本，无法修补语言首页');
    process.exit(1);
  }

  // 查找各语种按需拆分的 locale JSON chunk（如 locale-zh-xxxx.js），为对应语言入口注入并行 modulepreload
  const assetsDir = path.join(distDir, 'assets');
  const assetFiles = existsSync(assetsDir) ? readdirSync(assetsDir) : [];
  function findLocalePreloadTag(code) {
    const pattern = new RegExp(`^locale-${code}-[A-Za-z0-9_-]+\\.js$`);
    const found = assetFiles.find((name) => pattern.test(name));
    return found
      ? `<link rel="modulepreload" crossorigin href="/assets/${found}">`
      : '';
  }

  // 为根 dist/index.html 补齐默认中文语言包的 modulepreload
  const zhPreload = findLocalePreloadTag('zh');
  if (zhPreload && !mainHtml.includes(zhPreload)) {
    writeFileSync(
      mainHtmlPath,
      mainHtml.replace('</head>', `    ${zhPreload}\n  </head>`),
    );
  }

  const bodyInject = moduleScripts.join('\n    ');
  const targets = SPA_ENTRIES.filter((entry) => !entry.isRootHome).map(
    (entry) => ({
      lang: entry.code,
      file: path.join(distDir, entry.distHtmlPath),
    }),
  );

  for (const { lang, file } of targets) {
    if (!existsSync(file)) continue;
    let html = readFileSync(file, 'utf8');
    html = html.replace(
      /\s*<script\s+type="module"\s+src="\/src\/main\.js"><\/script>/g,
      '',
    );
    const localePreload = findLocalePreloadTag(lang);
    const headTags = [
      ...cssLinks,
      ...modulePreloads,
      ...(localePreload ? [localePreload] : []),
    ];
    const headInject = headTags.join('\n    ');
    if (headInject && !html.includes('/assets/')) {
      html = html.replace('</head>', `    ${headInject}\n  </head>`);
    }
    if (!html.includes(moduleScripts[0])) {
      html = html.replace('</body>', `    ${bodyInject}\n  </body>`);
    }
    writeFileSync(file, html);
  }
  console.log(
    `patched ${targets.length} game SPA HTML asset tags from dist/index.html`,
  );
}

if (!existsSync(distDir) || !existsSync(contentDistDir)) {
  console.error('缺少 dist/ 或 site/dist/，请先运行 vite build 与 astro build');
  process.exit(1);
}

patchLocaleGameHtmlAssets();

// 防呆：内容子站不得生成与游戏 SPA 同名的页面（各语言首页与独立落地页均由游戏 SPA 提供）
for (const { distHtmlPath: reserved } of SPA_ENTRIES) {
  if (existsSync(path.join(contentDistDir, reserved))) {
    console.error(`site/dist/${reserved} 与游戏 SPA 页面冲突，请移除该页面`);
    process.exit(1);
  }
}

cpSync(contentDistDir, distDir, { recursive: true });

/** 递归收集目录格式产物中的页面路径（形如 guide/xxx/index.html → /guide/xxx/） */
function collectPagePaths(dir, prefix = '') {
  const paths = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('_astro') || entry.name.startsWith('.')) {
      continue;
    }
    const childPrefix = `${prefix}/${entry.name}`;
    if (entry.isDirectory()) {
      paths.push(...collectPagePaths(path.join(dir, entry.name), childPrefix));
    } else if (entry.name === 'index.html') {
      paths.push(`${prefix}/`);
    }
  }
  return paths;
}

const contentPaths = collectPagePaths(contentDistDir).sort();
const lastmod = new Date().toISOString().slice(0, 10);
const urls = [
  ...SPA_ENTRIES.map(({ urlPath, priority }) => ({
    loc: urlPath,
    priority,
  })),
  ...contentPaths.map((loc) => ({ loc, priority: '0.6' })),
];

const xml = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
  ...urls.map(({ loc, priority }) =>
    [
      '  <url>',
      `    <loc>${SITE_URL}${loc}</loc>`,
      `    <lastmod>${lastmod}</lastmod>`,
      '    <changefreq>monthly</changefreq>',
      `    <priority>${priority}</priority>`,
      '  </url>',
    ].join('\n'),
  ),
  '</urlset>',
  '',
].join('\n');

writeFileSync(path.join(distDir, 'sitemap.xml'), xml);
console.log(
  `merged ${contentPaths.length} content page(s) into dist/, sitemap.xml regenerated with ${urls.length} URLs`,
);
