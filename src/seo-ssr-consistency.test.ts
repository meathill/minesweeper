import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createI18n } from 'vue-i18n';
import { plainMessageCompiler } from './i18n-compiler.ts';
import { LOCALES, resolveSeoMeta } from './seo-meta.js';
import { syncAllSpaHtml } from '../scripts/sync-spa-html.mjs';

const ROOT_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
);
const LOCALES_DIR = path.join(ROOT_DIR, 'src/locales');

type LocaleCode = 'zh' | 'en' | 'es' | 'ru' | 'vi' | 'de' | 'pt' | 'fr';
type PageKind = 'home' | 'unblocked' | '3d';

function loadLocaleJson(code: string) {
  return JSON.parse(
    fs.readFileSync(path.join(LOCALES_DIR, `${code}.json`), 'utf8'),
  );
}

function decodeHtmlEntities(value: string): string {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function extractTagContent(
  html: string,
  pattern: RegExp,
  label: string,
): string {
  const matched = html.match(pattern);
  assert.ok(matched, `缺少 ${label}`);
  return decodeHtmlEntities(matched[1]);
}

function htmlPathFor(code: LocaleCode, kind: PageKind): string {
  if (kind === 'home') {
    return code === 'zh'
      ? path.join(ROOT_DIR, 'index.html')
      : path.join(ROOT_DIR, 'public', code, 'index.html');
  }
  return code === 'zh'
    ? path.join(ROOT_DIR, 'public', kind, 'index.html')
    : path.join(ROOT_DIR, 'public', code, kind, 'index.html');
}

describe('Issue #17: i18n 管道符无损编译与全站 24 个 SPA 入口页 SSR/CSR 一致性', () => {
  test('plainMessageCompiler 保留所有语言的 | 管道符（title 与公式不截断）并支持 {count} 插值', () => {
    const messages: Record<string, Record<string, unknown>> = {};
    for (const { code } of LOCALES) {
      messages[code] = loadLocaleJson(code);
    }
    const i18n = createI18n({
      legacy: false,
      locale: 'zh',
      fallbackLocale: 'zh',
      warnHtmlMessage: false,
      messageCompiler: plainMessageCompiler,
      messages,
    });

    for (const { code } of LOCALES) {
      i18n.global.locale.value = code;
      const raw = messages[code];

      const walk = (node: unknown, prefix = '') => {
        if (!node || typeof node !== 'object') return;
        for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
          const key = prefix ? `${prefix}.${k}` : k;
          if (typeof v === 'string') {
            if (/\{\w+\}/.test(v)) continue;
            assert.equal(
              i18n.global.t(key),
              v,
              `[${code}] ${key} 经 t() 渲染后与 JSON 原文不一致`,
            );
          } else if (Array.isArray(v)) {
            v.forEach((item, idx) => {
              if (typeof item === 'string' && !/\{\w+\}/.test(item)) {
                assert.equal(
                  i18n.global.t(`${key}.${idx}`),
                  item,
                  `[${code}] ${key}.${idx} 经 t() 渲染后与 JSON 原文不一致`,
                );
              } else if (item && typeof item === 'object') {
                walk(item, `${key}.${idx}`);
              }
            });
          } else {
            walk(v, key);
          }
        }
      };

      walk(raw);
      const minesRendered = i18n.global.t('toolbar.mines', { count: 10 });
      assert.ok(
        minesRendered.includes('10') && !minesRendered.includes('{count}'),
        `[${code}] toolbar.mines 插值异常: ${minesRendered}`,
      );
    }
  });

  test('24 个游戏 SPA 入口页 raw HTML 的 title / description / og / twitter 与客户端 resolveSeoMeta 完全一致', () => {
    const messages: Record<string, Record<string, unknown>> = {};
    for (const { code } of LOCALES) {
      messages[code] = loadLocaleJson(code);
    }
    const i18n = createI18n({
      legacy: false,
      locale: 'zh',
      fallbackLocale: 'zh',
      warnHtmlMessage: false,
      messageCompiler: plainMessageCompiler,
      messages,
    });

    const kinds: PageKind[] = ['home', 'unblocked', '3d'];
    for (const kind of kinds) {
      for (const { code } of LOCALES) {
        const locale = code as LocaleCode;
        i18n.global.locale.value = locale;
        const file = htmlPathFor(locale, kind);
        const rel = path.relative(ROOT_DIR, file);
        const html = fs.readFileSync(file, 'utf8');

        const expected = resolveSeoMeta(
          locale,
          kind,
          i18n.global.t,
          i18n.global.te,
        );

        assert.equal(
          extractTagContent(
            html,
            /<title>([\s\S]*?)<\/title>/,
            `${rel} <title>`,
          ),
          expected.title,
          `${rel} raw <title> 与客户端 document.title 不一致`,
        );
        assert.equal(
          extractTagContent(
            html,
            /<meta name="description" content="([^"]*)"/,
            `${rel} meta description`,
          ),
          expected.description,
          `${rel} meta description 与客户端不一致`,
        );
        assert.equal(
          extractTagContent(
            html,
            /<meta property="og:title" content="([^"]*)"/,
            `${rel} og:title`,
          ),
          expected.ogTitle,
          `${rel} og:title 与客户端不一致`,
        );
        assert.equal(
          extractTagContent(
            html,
            /<meta property="og:description" content="([^"]*)"/,
            `${rel} og:description`,
          ),
          expected.ogDescription,
          `${rel} og:description 与客户端不一致`,
        );
        assert.equal(
          extractTagContent(
            html,
            /<meta name="twitter:title" content="([^"]*)"/,
            `${rel} twitter:title`,
          ),
          expected.twitterTitle,
          `${rel} twitter:title 与客户端不一致`,
        );
        assert.equal(
          extractTagContent(
            html,
            /<meta name="twitter:description" content="([^"]*)"/,
            `${rel} twitter:description`,
          ),
          expected.twitterDescription,
          `${rel} twitter:description 与客户端不一致`,
        );
      }
    }
  });

  test('24 个游戏 SPA 入口页包含同构 H1、#ssr-hero 位于 #app 外部持久化（零 CSR 正文替换）且已移除阻塞 CDN 图标样式', () => {
    const kinds: PageKind[] = ['home', 'unblocked', '3d'];
    const expectedFaqId: Record<PageKind, string> = {
      home: 'id="geo-faq"',
      unblocked: 'id="unblocked-faq"',
      '3d': 'id="spatial-faq"',
    };

    for (const kind of kinds) {
      for (const { code } of LOCALES) {
        const locale = code as LocaleCode;
        const data = loadLocaleJson(locale);
        const file = htmlPathFor(locale, kind);
        const rel = path.relative(ROOT_DIR, file);
        const html = fs.readFileSync(file, 'utf8');

        const h1Text = extractTagContent(
          html,
          /<h1[^>]*>([^<]+)<\/h1>/,
          `${rel} <h1>`,
        ).trim();
        assert.equal(
          h1Text,
          data.header.title,
          `${rel} 静态 H1 应与挂载后顶栏 H1 (${data.header.title}) 一致`,
        );

        // 确保 #ssr-hero 位于 <div id="app">...</div> 闭合之后，避免 app.mount('#app') 清空重绘导致 LCP 重置
        const appStart = html.indexOf('<div id="app">');
        const ssrHeroStart = html.indexOf('id="ssr-hero"');
        assert.ok(appStart !== -1, `${rel} 缺少 #app`);
        assert.ok(ssrHeroStart > appStart, `${rel} #ssr-hero 应在 #app 之后`);
        const beforeHero = html.slice(appStart, ssrHeroStart);
        const openDivs = (beforeHero.match(/<div\b/g) || []).length;
        const closeDivs = (beforeHero.match(/<\/div>/g) || []).length;
        assert.equal(
          openDivs,
          closeDivs,
          `${rel} #ssr-hero 必须位于 #app 容器闭合之后（当前 open=${openDivs}, close=${closeDivs}）`,
        );

        assert.ok(
          html.includes(expectedFaqId[kind]),
          `${rel} 静态 HTML 必须直接预渲染 ${expectedFaqId[kind]}`,
        );
        assert.equal(
          html.includes('bootstrap-icons'),
          false,
          `${rel} 不应再引用阻塞渲染的外部 bootstrap-icons CDN`,
        );
        assert.equal(
          /<script[^>]+src="https:\/\/pagead2\.googlesyndication\.com/.test(
            html,
          ),
          false,
          `${rel} 不应在首屏 HTML 同步声明 adsbygoogle.js 争抢关键带宽`,
        );
      }
    }
  });

  test('24 个 SPA 入口页 HTML 与 src/locales/*.json 预渲染模板保持零漂移同步', () => {
    const outOfSync = syncAllSpaHtml({ checkOnly: true });
    assert.deepEqual(
      outOfSync,
      [],
      `以下文件与语言包不同步，请运行 node scripts/sync-spa-html.mjs: ${outOfSync.join(', ')}`,
    );
  });
});
