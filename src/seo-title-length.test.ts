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

function readAstroTitle(filePath: string): string {
  const source = fs.readFileSync(filePath, 'utf8');
  const matched = source.match(/\btitle="([^"]+)"/);
  assert.ok(matched, `${filePath} 缺少 title 属性`);
  return matched[1];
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

  test('Google Minesweeper 指南明确区分官方搜索版与本站练习棋盘', () => {
    for (const locale of ['en', 'es', 'pt'] as const) {
      const source = fs.readFileSync(
        path.join(
          ROOT_DIR,
          `site/src/pages/${locale}/guide/google-minesweeper.astro`,
        ),
        'utf8',
      );
      assert.match(
        source,
        /lede="[^"]*(oficial|official)[^"]*"/i,
        `${locale} 指南 lede 应说明这是 Google 官方搜索版教程`,
      );
      assert.ok(
        [
          "Meathill's free practice version",
          'versión gratuita de Meathill',
          'versão gratuita do Meathill',
        ].some((phrase) => source.includes(phrase)),
        `${locale} 指南应说明下方棋盘是本站练习版`,
      );
    }
  });
});
