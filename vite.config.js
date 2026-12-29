import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vite';
import {
  applyGoogleAnalytics,
  readGoogleAnalyticsId,
} from './scripts/google-analytics.mjs';

const GAME_LOCALES = ['en', 'es', 'ru', 'vi', 'de', 'pt', 'fr'];

function googleAnalyticsPlugin() {
  let measurementId = '';
  let root = process.cwd();
  let outDir = 'dist';

  function patchFile(file) {
    if (!existsSync(file)) return;
    const html = readFileSync(file, 'utf8');
    const next = applyGoogleAnalytics(html, measurementId);
    if (next !== html) writeFileSync(file, next);
  }

  return {
    name: 'inject-google-analytics',
    configResolved(config) {
      root = config.root;
      outDir = path.resolve(config.root, config.build.outDir);
      measurementId = readGoogleAnalyticsId();
      console.log(
        measurementId
          ? 'GA 已注入'
          : 'GA 未注入：NEXT_PUBLIC_GOOGLE_ANALYTICS_ID 未设置',
      );
    },
    transformIndexHtml(html) {
      return applyGoogleAnalytics(html, measurementId);
    },
    closeBundle() {
      for (const code of GAME_LOCALES) {
        patchFile(path.join(outDir, code, 'index.html'));
        patchFile(path.join(outDir, code, 'unblocked', 'index.html'));
        patchFile(path.join(outDir, code, '3d', 'index.html'));
      }
      patchFile(path.join(outDir, 'unblocked', 'index.html'));
      patchFile(path.join(outDir, '3d', 'index.html'));
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          next();
          return;
        }
        const url = req.url?.split('?')[0] ?? '';
        const landingMatch = url.match(
          /^\/(?:(en|es|ru|vi|de|pt|fr)\/)?(unblocked|3d)(?:\/(?:index\.html)?)?$/,
        );
        if (landingMatch) {
          const lang = landingMatch[1];
          const landing = landingMatch[2];
          const file = lang
            ? path.join(root, 'public', lang, landing, 'index.html')
            : path.join(root, 'public', landing, 'index.html');
          if (existsSync(file)) {
            const html = applyGoogleAnalytics(
              readFileSync(file, 'utf8'),
              measurementId,
            );
            res.setHeader('Content-Type', 'text/html; charset=utf-8');
            res.end(req.method === 'HEAD' ? undefined : html);
            return;
          }
        }
        const match = url.match(
          /^\/(en|es|ru|vi|de|pt|fr)(?:\/(?:index\.html)?)?$/,
        );
        if (!match) {
          next();
          return;
        }
        const file = path.join(root, 'public', match[1], 'index.html');
        if (!existsSync(file)) {
          next();
          return;
        }
        const html = applyGoogleAnalytics(
          readFileSync(file, 'utf8'),
          measurementId,
        );
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.end(req.method === 'HEAD' ? undefined : html);
      });
    },
  };
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [tailwindcss(), vue(), googleAnalyticsPlugin()],
  define: {
    __VUE_I18N_FULL_INSTALL__: false,
    __VUE_I18N_LEGACY_API__: false,
    __INTLIFY_PROD_DEVTOOLS__: false,
    __INTLIFY_JIT_COMPILATION__: true,
    __INTLIFY_DROP_MESSAGE_COMPILER__: true,
  },
  resolve: {
    alias: {
      // 生产与开发打包均使用 runtime-only 版 vue-i18n（配合 plainMessageCompiler 剔除运行时编译器）
      'vue-i18n': 'vue-i18n/dist/vue-i18n.runtime.esm-bundler.js',
    },
  },
  build: {
    rollupOptions: {
      output: {
        chunkFileNames(chunkInfo) {
          if (chunkInfo.facadeModuleId?.includes('/src/locales/')) {
            return 'assets/locale-[name]-[hash].js';
          }
          return 'assets/[name]-[hash].js';
        },
      },
    },
  },
  // ensure /en/ serves same SPA in dev and preview
  appType: 'spa',
});
