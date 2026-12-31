import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  escapeAttr,
  escapeHtml,
  sanitizeRichHtml,
} from '../scripts/sync-spa-html.mjs';
import {
  LOCALES as SITE_LOCALES,
  gameHomePath,
  getLocaleMeta,
} from '../site/src/i18n.ts';
import {
  HTML_LANG,
  LOCALES,
  NON_DEFAULT_LOCALES,
  PAGE_KINDS,
  landingPathFor,
  listSpaEntries,
  localeFromPath,
  pageKindFromPath,
  resolveSeoMeta,
  spaHtmlRelPath,
  spaUrlPath,
} from './seo-meta.js';

describe('localeFromPath & pageKindFromPath', () => {
  test('根路径和未知路径是中文', () => {
    assert.equal(localeFromPath('/'), 'zh');
    assert.equal(localeFromPath(''), 'zh');
    assert.equal(localeFromPath('/enterprise'), 'zh');
    assert.equal(localeFromPath('/guide/how-to-play/'), 'zh');
  });

  test('语言前缀只匹配完整段', () => {
    for (const code of NON_DEFAULT_LOCALES) {
      assert.equal(localeFromPath(`/${code}`), code);
      assert.equal(localeFromPath(`/${code}/`), code);
      assert.equal(localeFromPath(`/${code}/guide/how-to-play/`), code);
    }
  });

  test('pageKindFromPath 准确识别 home / unblocked / 3d 与异常输入', () => {
    assert.equal(pageKindFromPath('/'), 'home');
    assert.equal(pageKindFromPath('/en/'), 'home');
    assert.equal(pageKindFromPath(null), 'home');
    assert.equal(pageKindFromPath('/unblocked/'), 'unblocked');
    assert.equal(pageKindFromPath('/es/unblocked/'), 'unblocked');
    assert.equal(pageKindFromPath('/3d/'), '3d');
    assert.equal(pageKindFromPath('/fr/3d/index.html'), '3d');
  });
});

describe('SPA 24 入口矩阵与路径派生', () => {
  test('landingPathFor、spaUrlPath 与 spaHtmlRelPath 在源码树和 dist 树下精确映射', () => {
    assert.equal(landingPathFor('unblocked', 'zh'), '/unblocked/');
    assert.equal(landingPathFor('3d', 'de'), '/de/3d/');
    assert.equal(spaUrlPath('home', 'zh'), '/');
    assert.equal(spaUrlPath('home', 'pt'), '/pt/');
    assert.equal(spaUrlPath('3d', 'zh'), '/3d/');
    assert.equal(spaUrlPath('home', 'unknown'), '/');

    assert.equal(spaHtmlRelPath('home', 'zh'), 'index.html');
    assert.equal(spaHtmlRelPath('home', 'zh', { inDist: true }), 'index.html');
    assert.equal(spaHtmlRelPath('home', 'en'), 'public/en/index.html');
    assert.equal(
      spaHtmlRelPath('home', 'en', { inDist: true }),
      'en/index.html',
    );
    assert.equal(
      spaHtmlRelPath('unblocked', 'zh'),
      'public/unblocked/index.html',
    );
    assert.equal(
      spaHtmlRelPath('unblocked', 'zh', { inDist: true }),
      'unblocked/index.html',
    );
    assert.equal(spaHtmlRelPath('3d', 'ru'), 'public/ru/3d/index.html');
    assert.equal(
      spaHtmlRelPath('3d', 'ru', { inDist: true }),
      'ru/3d/index.html',
    );
  });

  test('listSpaEntries 生成 24 个不重不漏的入口且仅根首页 priority 为 1.0', () => {
    assert.deepEqual(PAGE_KINDS, ['home', 'unblocked', '3d']);
    const entries = listSpaEntries();
    assert.equal(entries.length, 24);
    assert.equal(new Set(entries.map((e) => e.urlPath)).size, 24);
    assert.equal(new Set(entries.map((e) => e.sourceHtmlPath)).size, 24);
    assert.equal(new Set(entries.map((e) => e.distHtmlPath)).size, 24);

    const rootEntries = entries.filter((e) => e.isRootHome);
    assert.equal(rootEntries.length, 1);
    assert.equal(rootEntries[0].urlPath, '/');
    assert.equal(rootEntries[0].priority, '1.0');
    assert.ok(
      entries.filter((e) => !e.isRootHome).every((e) => e.priority === '0.8'),
    );
  });

  test('resolveSeoMeta 处理各页面类型、twitterDescription 回退与 htmlLang 映射', () => {
    const fakeT = (key) => `T(${key})`;
    const homeMeta = resolveSeoMeta('pt', 'home', fakeT, () => false);
    assert.equal(homeMeta.isLanding, false);
    assert.equal(homeMeta.pageUrl, 'https://minesweeper.meathill.com/pt/');
    assert.equal(homeMeta.htmlLang, 'pt-BR');
    assert.equal(homeMeta.twitterDescription, 'T(meta.ogDescription)');

    const homeWithTwitter = resolveSeoMeta('zh', 'home', fakeT);
    assert.equal(
      homeWithTwitter.twitterDescription,
      'T(meta.twitterDescription)',
    );
    assert.equal(homeWithTwitter.htmlLang, 'zh-CN');

    const landingMeta = resolveSeoMeta('en', '3d', fakeT);
    assert.equal(landingMeta.isLanding, true);
    assert.equal(
      landingMeta.pageUrl,
      'https://minesweeper.meathill.com/en/3d/',
    );
    assert.equal(landingMeta.title, 'T(threeD.title)');
    assert.equal(landingMeta.twitterDescription, 'T(threeD.ogDescription)');
  });
});

describe('内容子站 site/src/i18n 与游戏侧语言单源对齐', () => {
  test('8 种语言代码与 htmlLang 完全一致，getLocaleMeta / gameHomePath 处理未知语言回退', () => {
    assert.deepEqual(
      SITE_LOCALES.map((l) => l.code),
      LOCALES.map((l) => l.code),
    );
    for (const item of SITE_LOCALES) {
      assert.equal(item.htmlLang, HTML_LANG[item.code]);
      assert.equal(getLocaleMeta(item.code).code, item.code);
    }
    assert.equal(getLocaleMeta('unknown').code, 'zh');
    assert.equal(gameHomePath('zh'), '/');
    assert.equal(gameHomePath('fr'), '/fr/');
    assert.equal(gameHomePath('unknown'), '/');
  });
});

describe('sync-spa-html HTML 转义与富文本净化', () => {
  test('escapeHtml 与 escapeAttr 正确转义特殊字符与空值', () => {
    assert.equal(escapeHtml(null), '');
    assert.equal(escapeHtml('a & b < c > d'), 'a &amp; b &lt; c &gt; d');
    assert.equal(
      escapeAttr('say "hi" & <go>'),
      'say &quot;hi&quot; &amp; &lt;go&gt;',
    );
  });

  test('sanitizeRichHtml 仅转义非标签裸 <，保留合法 HTML 标签', () => {
    const input =
      '得分 <strong>&lt;6</strong> 或 <6 红点，<code>a < b</code><!-- ok -->';
    assert.equal(
      sanitizeRichHtml(input),
      '得分 <strong>&lt;6</strong> 或 &lt;6 红点，<code>a &lt; b</code><!-- ok -->',
    );
  });
});
