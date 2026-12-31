import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

const ROOT_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
);
const SITE_DIST_DIR = path.join(ROOT_DIR, 'site', 'dist');

const LOCALES = ['zh', 'en', 'es', 'ru', 'vi', 'de', 'pt', 'fr'] as const;
const CONTENT_ROUTES = [
  '/guide/google-minesweeper/',
  '/guide/how-to-play/',
  '/tools/probability-calculator/',
] as const;

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

let contentServer: http.Server | null = null;
let contentBaseUrl = '';

function startContentStaticServer(
  rootDir: string,
): Promise<{ server: http.Server; baseUrl: string }> {
  return new Promise((resolve) => {
    const server = http.createServer(function handleRequest(req, res) {
      const cleanPath = decodeURIComponent((req.url ?? '/').split('?')[0]);
      let filePath = path.join(rootDir, cleanPath);
      if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
        filePath = path.join(filePath, 'index.html');
      }
      if (!fs.existsSync(filePath)) {
        res.writeHead(404);
        res.end('Not Found');
        return;
      }
      const ext = path.extname(filePath);
      res.writeHead(200, {
        'Content-Type': MIME_TYPES[ext] ?? 'application/octet-stream',
      });
      fs.createReadStream(filePath).pipe(res);
    });

    server.listen(0, '127.0.0.1', function handleListening() {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      resolve({ server, baseUrl: `http://127.0.0.1:${port}` });
    });
  });
}

async function assertNoHorizontalOverflow(
  page: Page,
  targetViewportWidth: number,
  pageLabel: string,
): Promise<void> {
  const result = await page.evaluate((maxWidth) => {
    const docScrollWidth = document.documentElement.scrollWidth;
    const bodyScrollWidth = document.body.scrollWidth;
    const offenders: string[] = [];

    for (const el of Array.from(
      document.querySelectorAll('header, header *, .mb-full-cta'),
    )) {
      const rect = el.getBoundingClientRect();
      if (
        rect.width > 0 &&
        rect.height > 0 &&
        (rect.right > maxWidth + 0.5 || rect.left < -0.5)
      ) {
        const tag = el.tagName.toLowerCase();
        const text = (el.textContent ?? '').trim().slice(0, 24);
        offenders.push(
          `${tag}[${Math.round(rect.left)}..${Math.round(rect.right)}]:"${text}"`,
        );
      }
    }

    return {
      docScrollWidth,
      bodyScrollWidth,
      innerWidth: window.innerWidth,
      offenders: offenders.slice(0, 5),
    };
  }, targetViewportWidth);

  expect(
    result,
    `${pageLabel} 在 ${targetViewportWidth}px 视口下发生横向溢出`,
  ).toEqual({
    docScrollWidth: targetViewportWidth,
    bodyScrollWidth: targetViewportWidth,
    innerWidth: targetViewportWidth,
    offenders: [],
  });
}

test.describe('移动端手机模拟视口无横向溢出与导航可用性回归', () => {
  // 单用例内串行遍历 16~24 个多语言页面，放宽超时阈值避免高负载下触碰默认 30s 上限
  test.setTimeout(60_000);
  // 开启真实手机模拟（isMobile + hasTouch）：溢出时浏览器可能撑大 window.innerWidth，断言严格对齐设定视口宽度 375
  test.use({
    viewport: { width: 375, height: 667 },
    isMobile: true,
    hasTouch: true,
  });

  test.beforeAll(async () => {
    execFileSync('pnpm', ['--filter', 'minesweeper-content-site', 'build'], {
      cwd: ROOT_DIR,
      stdio: 'pipe',
    });
    const started = await startContentStaticServer(SITE_DIST_DIR);
    contentServer = started.server;
    contentBaseUrl = started.baseUrl;
  });

  test.afterAll(async () => {
    await new Promise<void>((resolve) => {
      if (!contentServer) {
        resolve();
        return;
      }
      contentServer.close(() => resolve());
    });
  });

  test.beforeEach(async ({ page }) => {
    await page.route(
      /googletagmanager|googlesyndication|google-analytics|doubleclick/,
      (route) => route.abort(),
    );
  });

  test('内容子站 8 语言全部 24 页在 375×667 手机视口下零横向溢出且顶栏导航可用', async ({
    page,
  }) => {
    for (const locale of LOCALES) {
      const prefix = locale === 'zh' ? '' : `/${locale}`;
      for (const route of CONTENT_ROUTES) {
        const urlPath = `${prefix}${route}`;
        await page.goto(`${contentBaseUrl}${urlPath}`);
        await assertNoHorizontalOverflow(page, 375, `content:${urlPath}`);
      }
    }

    // 验证代表性长文案语言（葡语/西语/英语）顶栏导航链接可见且语言下拉弹层不越界
    for (const samplePath of [
      '/en/guide/google-minesweeper/',
      '/es/guide/google-minesweeper/',
      '/pt/guide/google-minesweeper/',
    ]) {
      await page.goto(`${contentBaseUrl}${samplePath}`);
      await expect(page.locator('header .site-brand')).toBeVisible();
      await expect(page.locator('header .site-nav-link')).toBeVisible();
      await expect(page.locator('header .site-nav-cta')).toBeVisible();

      const langTrigger = page.locator('#site-lang-trigger');
      await expect(langTrigger).toBeVisible();
      await langTrigger.click();

      const langMenu = page.locator('#site-lang-menu');
      await expect(langMenu).toBeVisible();
      const box = await langMenu.boundingBox();
      expect(box).toBeTruthy();
      if (box) {
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(375);
      }
      await page.keyboard.press('Escape');
      await expect(langMenu).toBeHidden();
    }
  });

  test('游戏 SPA 8 语言（首页与 unblocked 共 16 页）在 375×667 手机视口下零横向溢出且下拉弹层不越界', async ({
    page,
  }) => {
    for (const locale of LOCALES) {
      const prefix = locale === 'zh' ? '' : `/${locale}`;
      for (const suffix of ['/', '/unblocked/']) {
        const urlPath = `${prefix}${suffix}`;
        await page.goto(urlPath);
        await expect(page.locator('#stage .grid-item')).toHaveCount(81);
        await assertNoHorizontalOverflow(page, 375, `spa:${urlPath}`);
      }
    }

    // 在最长标签语种（德语）首页逐个点开顶栏所有下拉菜单，确保弹层全部落在 375px 视口内
    await page.goto('/de/');
    const triggers = page.locator('header .coss-dropdown-trigger');
    const triggerCount = await triggers.count();
    expect(triggerCount).toBe(4);

    for (let i = 0; i < triggerCount; i++) {
      const trigger = triggers.nth(i);
      await expect(trigger).toBeVisible();
      await trigger.click();
      const panelId = await trigger.getAttribute('popovertarget');
      expect(panelId).toBeTruthy();
      const panel = page.locator(`#${panelId}`);
      await expect(panel).toBeVisible();
      const box = await panel.boundingBox();
      expect(box).toBeTruthy();
      if (box) {
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(375);
      }
      await page.keyboard.press('Escape');
      await expect(panel).toBeHidden();
    }
  });

  test('立体扫雷 /3d/ 8 语言在 375×667 手机视口下零横向溢出', async ({
    page,
  }) => {
    for (const locale of LOCALES) {
      const urlPath = locale === 'zh' ? '/3d/' : `/${locale}/3d/`;
      await page.goto(urlPath);
      await expect(page.locator('.spatial-game')).toBeVisible();
      await assertNoHorizontalOverflow(page, 375, `spa:${urlPath}`);
    }
  });
});
