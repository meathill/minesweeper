import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
);
const LOCALES_DIR = path.join(ROOT_DIR, 'src/locales');
const LOCALES = ['zh', 'en', 'es', 'ru', 'vi', 'de', 'pt', 'fr'] as const;

// Bing / Google 的 SERP 标题通常在 60 字符左右截断。
const TITLE_LIMIT = 60;

function charLength(value: string): number {
  return [...value].length;
}

function readHtmlTitle(filePath: string): string {
  const html = fs.readFileSync(filePath, 'utf8');
  const matched = html.match(/<title>([\s\S]*?)<\/title>/);
  assert.ok(matched, `${filePath} 缺少 <title>`);
  return matched[1].replace(/&amp;/g, '&');
}

function readMetaContent(html: string, pattern: RegExp): string {
  const matched = html.match(pattern);
  assert.ok(matched, `缺少匹配 ${pattern} 的 meta 标签`);
  return matched[1].replace(/&amp;/g, '&');
}

function readAstroProp(filePath: string, prop: string): string {
  const source = fs.readFileSync(filePath, 'utf8');
  const pattern = new RegExp(`\\b${prop}="([^"]+)"`);
  const matched = source.match(pattern);
  assert.ok(matched, `${filePath} 缺少 ${prop} 属性`);
  return matched[1];
}

function readAstroTitle(filePath: string): string {
  return readAstroProp(filePath, 'title');
}

describe('语言页与重点内容页 title 长度约束', () => {
  test('8 种语言首页与 unblocked 落地页 title / ogTitle 不超过 60 字符', () => {
    for (const locale of LOCALES) {
      const data = JSON.parse(
        fs.readFileSync(path.join(LOCALES_DIR, `${locale}.json`), 'utf8'),
      );
      for (const [key, value] of [
        ['meta.title', data.meta.title],
        ['meta.ogTitle', data.meta.ogTitle],
        ['unblocked.title', data.unblocked.title],
        ['unblocked.ogTitle', data.unblocked.ogTitle],
      ] as const) {
        assert.ok(value, `${locale} 缺少 ${key}`);
        assert.ok(
          charLength(value) <= TITLE_LIMIT,
          `${locale} ${key} 长度为 ${charLength(value)}，超过 ${TITLE_LIMIT}：${value}`,
        );
      }
    }
  });

  test('静态 HTML 的 title / og:title / twitter:title 与语言包同步且不超长', () => {
    for (const locale of LOCALES) {
      const data = JSON.parse(
        fs.readFileSync(path.join(LOCALES_DIR, `${locale}.json`), 'utf8'),
      );
      const pages = [
        {
          file: path.join(
            ROOT_DIR,
            locale === 'zh' ? 'index.html' : `public/${locale}/index.html`,
          ),
          expected: data.meta.title,
        },
        {
          file: path.join(
            ROOT_DIR,
            locale === 'zh'
              ? 'public/unblocked/index.html'
              : `public/${locale}/unblocked/index.html`,
          ),
          expected: data.unblocked.title,
        },
      ];
      for (const page of pages) {
        const html = fs.readFileSync(page.file, 'utf8');
        assert.equal(
          readHtmlTitle(page.file),
          page.expected,
          `${path.relative(ROOT_DIR, page.file)} 的 <title> 与语言包不一致`,
        );
        for (const [label, pattern] of [
          ['og:title', /<meta property="og:title" content="([^"]*)"/],
          ['twitter:title', /<meta name="twitter:title" content="([^"]*)"/],
        ] as const) {
          const value = readMetaContent(html, pattern);
          assert.ok(
            charLength(value) <= TITLE_LIMIT,
            `${path.relative(ROOT_DIR, page.file)} ${label} 长度为 ${charLength(value)}，超过 ${TITLE_LIMIT}`,
          );
        }
      }
    }
  });

  test('本轮修复的重点内容页 title 不超过 60 字符', () => {
    const pages = [
      'site/src/pages/en/guide/google-minesweeper.astro',
      'site/src/pages/es/guide/google-minesweeper.astro',
      'site/src/pages/pt/guide/google-minesweeper.astro',
      'site/src/pages/ru/tools/probability-calculator.astro',
    ];
    for (const page of pages) {
      const title = readAstroTitle(path.join(ROOT_DIR, page));
      assert.ok(
        charLength(title) <= TITLE_LIMIT,
        `${page} title 长度为 ${charLength(title)}，超过 ${TITLE_LIMIT}：${title}`,
      );
    }
  });

  test('Google Minesweeper 指南首屏给出插旗直接答案、前置插旗 H2 并区分练习棋盘', () => {
    const cases = [
      {
        locale: 'en',
        practicePhrase: "Meathill's free practice version",
        spacePhrase: 'Spacebar',
        flagH2: '<h2>How to Place a Flag in Google Minesweeper</h2>',
        openH2: '<h2>How to Open and Play Minesweeper on Google</h2>',
      },
      {
        locale: 'es',
        practicePhrase: 'versión gratuita de Meathill',
        spacePhrase: 'barra espaciadora',
        flagH2:
          '<h2>Controles: cómo poner banderas en PC, laptop sin ratón y celular</h2>',
        openH2:
          '<h2>Cómo abrir y jugar al Buscaminas de Google paso a paso</h2>',
      },
      {
        locale: 'pt',
        practicePhrase: 'versão gratuita do Meathill',
        spacePhrase: 'Espaço',
        flagH2:
          '<h2>Como colocar bandeiras (PC, Notebook sem mouse e Celular)</h2>',
        openH2:
          '<h2>Como abrir e jogar o Campo Minado do Google passo a passo</h2>',
      },
    ] as const;

    for (const item of cases) {
      const filePath = path.join(
        ROOT_DIR,
        `site/src/pages/${item.locale}/guide/google-minesweeper.astro`,
      );
      const source = fs.readFileSync(filePath, 'utf8');
      const lede = readAstroProp(filePath, 'lede');
      const words = lede.trim().split(/\s+/);
      assert.ok(
        words.length <= 42,
        `${item.locale} 指南 lede 应控制在约 40 词以内确保手机首屏可见，当前 ${words.length} 词`,
      );
      assert.match(
        lede,
        /(oficial|official)/i,
        `${item.locale} 指南 lede 应点明针对 Google 官方搜索版`,
      );
      assert.match(
        lede,
        /trackpad/i,
        `${item.locale} 指南 lede 应给出触控板无鼠标插旗方式`,
      );
      assert.match(
        lede,
        /Chromebook/i,
        `${item.locale} 指南 lede 应包含 Chromebook 插旗快捷键`,
      );
      assert.ok(
        lede.includes(item.spacePhrase),
        `${item.locale} 指南 lede 应说明空格键无法插旗`,
      );
      assert.ok(
        source.includes(item.practicePhrase),
        `${item.locale} 指南应保留本站练习棋盘单句说明`,
      );
      const flagIdx = source.indexOf(item.flagH2);
      const openIdx = source.indexOf(item.openH2);
      assert.ok(flagIdx !== -1, `${item.locale} 缺少插旗 H2`);
      assert.ok(openIdx !== -1, `${item.locale} 缺少打开步骤 H2`);
      assert.ok(
        flagIdx < openIdx,
        `${item.locale} 插旗 H2 应前移至打开步骤 H2 之前`,
      );
      assert.equal(
        readAstroProp(filePath, 'updated'),
        '2026-12-31',
        `${item.locale} updated 日期应为 2026-12-31`,
      );
    }

    const enPath = path.join(
      ROOT_DIR,
      'site/src/pages/en/guide/google-minesweeper.astro',
    );
    assert.equal(
      readAstroTitle(enPath),
      'How to Play & Place Flags in Google Minesweeper (No Mouse)',
    );
    assert.match(
      readAstroProp(enPath, 'description'),
      /^Spacebar won't flag in Google Search Minesweeper\./,
    );
  });

  test('内容站 SeoHead 按语言区分站点名并输出与 SPA 对齐的 WebSite JSON-LD', () => {
    const seoHead = fs.readFileSync(
      path.join(ROOT_DIR, 'site/src/components/SeoHead.astro'),
      'utf8',
    );
    assert.equal(
      seoHead.includes('property="og:site_name" content="肉山扫雷"'),
      false,
      'SeoHead 不得对所有语言硬编码中文 og:site_name',
    );
    assert.match(
      seoHead,
      /const siteName = lang === 'zh' \? '肉山扫雷' : 'Meathill Minesweeper'/,
      'SeoHead 应按中文与非中文区分站点名称',
    );
    assert.ok(
      seoHead.includes('<meta property="og:site_name" content={siteName} />'),
      'og:site_name 应绑定 siteName',
    );
    assert.ok(
      seoHead.includes("'@type': 'WebSite'"),
      'SeoHead JSON-LD 应包含 WebSite 节点',
    );
    assert.ok(
      seoHead.includes('`${siteRootUrl}#website`'),
      'WebSite @id 应与游戏 SPA 各语种首页一致',
    );
  });
});
