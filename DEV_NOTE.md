# 开发笔记

长期有效的架构决策与踩坑记录。写给三个月后加入的新人：只解释"为什么"，不复述代码。

## 求解器（`src/solver/`）

> 模块拆分：`probability.js`（主入口、全局雷数贝叶斯条件化与操作效率评分）、`constraints.js`（约束构建、O(n) 传播与连通分量拆分）、`component-solver.js`（按度数排序、精确回溯枚举、SAT forced 快筛与大分量平均近似）、`forced-refiner.js`（后台 idle 分片精算器）。外部调用统一经 `probability.js` 入口导入。

- **旗信任策略分场景**：实时对局（学习模式）默认 `trustFlags=false`，旗只是玩家猜测、可能插错，约束只看已打开数字格、剩余雷数恒为 `bombNumber`，避免错旗误导玩家点雷（中残局前沿易连成上百变量的大分量，需配合有界搜索）；静态概率计算器（`Calculator.astro`）默认传入 `{ trustFlags: true, constrainZeroCells: true }`，把玩家手动录入的 `🚩` 与空白 `0` 格作为已知条件参与消减，同时提供开关切回 `trustFlags=false` 验错模式。
- **有界搜索**：单次 `computeProbabilities` 总节点预算 `CALL_NODE_BUDGET=100000`，目标最坏情况 <500ms。预算耗尽回退 forced 检查 + 平均近似，保证必有界。
- **计算顺序**：O(n) 约束传播先行（定死格直接落子）→ 分量拆分 → 小分量精确枚举 → 大分量近似。重叠边界规则取代子集规则（2026-09 实测更紧）。
- **全局雷数条件化（2026-11）**：归一化以"总雷数=剩余雷数"为条件做贝叶斯联合归一——精确分量的按雷数解分布（`byK`）卷积后与孤立格容量 `C(I,·)` 加权，前沿格取逐格后验，孤立格均摊条件期望剩余雷数。起因：旧实现"前沿期望扣减 + clamp"在尾盘高雷密度下把孤立格整片压成假 0%（真实复盘：99 颗雷挤在 107 个未开格，最右列 3 个孤立格全显 0%，点开即炸）；各分量独立解空间含全局不可能的高雷数解，是期望虚高的根源。近似分量（>28 变量/预算耗尽）按期望两点展开、保持期望不变地卷入；只有全局不可行的脏盘面（真实对局不可能出现）才回退旧 clamp 并标 `hasContradiction`。守卫：`probability-global.test.js` 的真实盘复盘回归 + 12 种子 oracle 暴力枚举属性测试（逐格 1e-9）+ 两链最小合成回归。
- **重写装配逻辑时先保"输出完整性"不变量**：条件化重构曾删掉旧版"frontier 概率整体落盘"一行，而新的可行分支只写孤立格与精确分量，导致中残局大分量（>28 变量）的格子整片从 `map` 缺失——UI 灰格无数字、提示与 `pMin` 全看不见（真实截图复盘：30 格前沿带全灰）。现于分量循环后统一 `fallbackProbs` 补写缺失格（精确分量随后被后验覆盖）。教训：概率 map 对"所有未开格"必须完备是隐式契约，重构装配路径时先用该不变量断言把关（已固化为中残局回归用例）。
- **求解器数值坑**：`byK`/`mineCountsByK` 必须用稠密数组——稀疏数组空洞是 `undefined`，求和变 `NaN` 后 `NaN > 0` 为假，会静默走兜底分支且无报错；贝叶斯展开中 `byK` 相消但分量解总数 `total` 不相消，逐格后验必须除以 `Z × total_i`（漏除表现为概率 > 1，量级恰为整数倍 total）。
- **后台精算**：同步只给近似的大分量，用 `createForcedRefiner` 在 `requestIdleCallback`（Safari 退化为 `setTimeout`）分片补找 forced，找到即覆盖显示。`refinedMap` 只对当前 `boardVersion` 有效，开格变化即作废；插旗/拔旗不改变约束，不作废。
- **依赖纪律**：`probResult` 只依赖"哪些格子已开"（`opened` + `isOpen` 遍历），插旗不触发重算——之前每次点旗全盘枚举是卡顿来源之一。
- **立体棋盘接入（2026-11）**：`computeProbabilities`/`createForcedRefiner` 的 options 支持 `neighborsOf(index)` 注入任意邻接函数，透传给 `buildConstraints`（其内部是全求解器唯一消费 row/column 的地方），缺省回退矩形 8 邻域——现有 2D 调用零影响。

## 立体扫雷（`src/geometry` + `src/spatial`）

- **几何抽象**：`BoardGeometry { size, neighborsOf, patches }`，patches（3D 多边形面片）与邻接表同源——`adjacency.ts` 把所有面片顶点量化合并（×1e4 取整，远小于最小格距 1/9），**共享任一顶点即相邻**（2D 8 邻域的立体类比）。`requireSharedEdge` 参数为形状库预留（d60/d120 等每顶点 5+ 面相会的骰子形需退化为仅共边）。注意：截角二十面体每个顶点恰 3 面相会且两两共边，共点与共边两种规则在该形状上等价（五边形 5 邻、六边形 6 邻），不要想当然套 2D 8 邻域的度数。
- **生成式几何踩坑**：截角二十面体由二十面体棱 1/3 截角生成；五边形顶点按绕轴方位角排序时，切向基必须先与轴**正交**（直接取坐标轴做 t1 在轴≈该轴方向时歪斜，atan2 排序错乱、五边形边对不上六边形边，表现为邻接度数减半）。测试用欧拉公式 V−E+F=2（60−90+32=2）做拓扑守卫。
- **对局核心独立**：`board-core.ts` 纯数据函数（几何驱动布雷/级联/chord/胜负），不动 `gameStore.js`——它与 `gridItemRefs` 组件实例强耦合，重构风险大。立体级联返回 BFS 分层（`revealLayers`），由 `spatialStore` 按 25ms/层调度，与 2D 涟漪节奏一致；级联会把边界数字格一并翻开（雷不入层），胜负判定用 `isWin` 在每层应用后检查。
- **渲染选型**：three.js + CanvasTexture，不用逐实例材质——魔方 6 面各一张 n×n 画布（数字/旗/雷/浮雕/热力全 canvas 2D 绘制），多面体用通用 atlas（`polyhedron-texture.ts`，每面多边形 tile + 顶点 UV，形状库复用）。**CanvasTexture 默认 flipY=true**：画布底行对应 UV v=0，故魔方 row 0 画在画布底部；atlas 关闭 flipY 用 v=y/H。three.js 仅被 `spatial-game.vue` 动态 import（主 bundle 不膨胀，`spatial-scene` chunk ~550KB）。
- **场景切换坑**：`clearBoard` 必须同时移除可拾取 mesh 与不可拾取 extras（魔方深色内核）——曾因内核残留把半径 1 的足球整个罩进 1.98 的黑盒里。新形状接入 = 1 个几何文件 + levels.ts 一条预设 + （如非魔方）复用 atlas。
- **/3d 落地页与 SPA 入口单源矩阵**：`src/seo-meta.js` 基于 `LOCALES` 与 `LANDING_PAGES` 统一派生 `NON_DEFAULT_LOCALES`、`PAGE_KINDS` 与 `listSpaEntries()`（24 个 SPA 入口），供 `vite.config.js`、`scripts/merge-dist.mjs` 与 `scripts/sync-spa-html.mjs` 共享，消除多处硬编码。`App.vue` 按 `pageKind`（`home` / `unblocked` / `3d`）切换核心组件与 SEO 组件，`app-header.vue` 按 `pageKind` 保路径切换语言。HTML id 不能以数字开头（`#3d-faq` 非法，用 `#spatial-faq`）。e2e 在无外网沙箱会因 AdSense 请求挂起阻塞 load 事件，spec 顶部均用 `page.route` 屏蔽 Google 域。

## 复盘链路

- 快照（`board-replay.js` 位串 `encodeGridState`）→ 操作/效率事件（`operationRecords` store）→ 图表（`chart-data.js`，RPM 桶宽 `SECONDS_PER_BUCKET=6`）→ JSON 导出（`replay-export.js`）。图表点击回放走 `applySnapshot` 完整恢复旗数/开格数/计时器。
- 评分采用固定差距扣分（`scoreForAction`，`SCORE_GAP_FULL=0.5` 扣满）：顺利局不再被系统性打低分，危险局点差格仍得低分。双击批量打开（chord）视为绝对安全决策，固定满分。

## 构建链（游戏 + 内容子站）

- `pnpm build` = vite build（游戏 SPA）→ astro build（`site/` workspace 子包，静态 HTML、零框架 JS）→ `scripts/merge-dist.mjs` 并入 `dist/` 并重生成整站 `sitemap.xml`。游戏 SPA 不动，内容页纯静态。
- `dist/` 不进仓（gitignored），本地有构建产物属正常。
- IndexNow key 放在 `public/<key>.txt`，文件名即内容，随静态资源公开。`pnpm indexnow` 必须等该文件在线上返回 200 后再跑；构建期提交会被拒。
- `meathill-brand` 走 npm registry，不提交 tgz；公开站点与下架过滤已上收至 `meathill-brand`（`getPublicBrandSites()` / `getBrandNetworkLinks('minesweeper')`），`src/brand-network.js` 统一封装品牌外链、页脚法律链接与产品切换器多语言标签，供游戏 SPA、静态预渲染脚本与 Astro `SiteFooter.astro` 共享。

## 多语言

- 游戏 UI 与内容子站全栈对齐 **8 语言**（`zh/en/es/ru/vi/de/pt/fr`）：游戏侧为 `src/locales/*.json` + `src/i18n.js` + `public/<lang>/index.html` 与 `public/(<lang>/)unblocked/index.html`、`public/(<lang>/)3d/index.html`（独立全屏 SPA 落地页，彻底废弃 iframe 方案）；内容侧为 `site/src/pages`（每语种 3 页：`guide/how-to-play`、`guide/google-minesweeper`、`tools/probability-calculator`，整站 `sitemap.xml` 共 48 个 URL）。`site/src/i18n.ts` 的 `gameHomePath()` 按语言返回对应游戏首页。
- **Unblocked 独立落地页架构决策**：`/unblocked/` 与各语种 `/<lang>/unblocked/` 原本套用 Astro 文章模板内嵌 `<iframe src="/">`，导致棋盘被截断、双重顶栏和双重滚动条。改造后直接作为游戏 SPA 的独立全屏落地页（无 iframe、无文章壳、全尺寸棋盘舒展展开），通过定制专属的 Title、Description、Keywords 与 `#ssr-hero` 预渲染块承接海外及本土 SEO 流量，并在语言切换时保持在 unblocked 路径上无缝跳转。
- **核心游戏组件与多页面 SEO 文案解耦**：原本 `App.vue` 混合了 340+ 行游戏主循环、顶栏逻辑与固化的首页长文，导致 `/unblocked/` 加载时在棋盘下方显示了 100% 相同的首页教程，产生严重的搜索引擎重复页面 / 门页风险。拆分后：
  - `minesweeper-game.vue`：独立封装操作区（Toolbar）、棋盘网格（`#stage`）、局后复盘图表（`operation-chart`）与全局快捷键（F2/H/L），高内聚纯粹；
  - `app-header.vue`：独立承载品牌徽标、教程与多语言下拉（含 `/` 与 `/unblocked/` 同步跳转）、站点切换与难度选择；
  - `seo-home-content.vue`、`seo-unblocked-content.vue` 与 `seo-3d-content.vue`：分别承载首页、unblocked 与立体扫雷专属的 SEO 教学、规则说明与完全独立的 FAQ 词条（8 语种对齐，互不雷同）；
  - `App.vue`：作为干净轻量的顶层路由（`home` / `unblocked` / `3d`）与外部 `#ssr-hero` 同构复用编排器，单文件控制在 300 行规范内。
- 语言唯一来源：`SUPPORTED_LOCALES` 与 `LOCALES`（含 URL path）定义在 `src/i18n.js` / `src/seo-meta.js`，`App.vue` 只消费不重复定义。内容子站侧组件 Props 只认 `SiteLang` 联合类型（`site/src/i18n.ts`），新增语言时同步改它；`SiteNav`/`SeoHead` 保持 `string` + fallback，刻意宽容。`document.lang` 映射（`zh→zh-CN`、`pt→pt-BR`）与 hreflang 互指逻辑集中维护。
- 游戏壳的 locale 只由 pathname 决定，不用 `localStorage` 或 `navigator.language`。否则英文爬虫打开 `/` 会把 canonical 改写成 `/en/`。语言切换仍 `pushState` 到对应首页。
- SEO 与合规：内容页 `SeoHead`/`GuideLayout` 自动生成 Organization + WebSite + BreadcrumbList + FAQPage + HowTo（`og:site_name` 与 `WebSite.name` 仅 `zh` 用“肉山扫雷”，其余外语统一用 `Meathill Minesweeper`，对齐游戏 SPA）；首页 JSON-LD 用 WebSite + WebPage，不伪造评分（2026-09 降级决策）。因游戏 SPA 接入了 Google AdSense，全站多语言文案严禁宣称“无广告 / Ad-Free / sin anuncios”（由 `src/seo-content-site.test.ts` 守卫）。

## 教程页即时转化（`MiniBoard` + `StickyPlayCta`）

- `/guide/*` 教程页首屏挂载轻量原生 TS 的 9×9（10 雷）初级微缩棋盘（`site/src/components/MiniBoard.astro` + `mini-board-core.ts`，独立于 Vue 主包，gzip ~2.5 kB）：容器设 `contain: layout style paint` 并固定 9×9 网格占位高度保证 `CLS = 0`；81 个按钮延后到双 `requestAnimationFrame` 挂载，确保 H1 与首段继续作为 LCP。
- `StickyPlayCta.astro` 采用被动滚动监听 + `requestAnimationFrame` 节流，页面滚动超 30% 时滑出转化条，并通过 `IntersectionObserver` 在文末 `.cta-box` 进入视口时自动收起（收起态同步切换 `inert` 避免焦点落入屏外）。

## 首页与落地页静态预渲染 / LCP（issue-12 → issue-17）

- **LCP 必须与 Vue mount 解耦（`#ssr-hero` 置于 `#app` 外部持久化）**：#12 曾把简短的 `#ssr-hero` 放在 `#app` 内并把棋盘延后到双 `rAF`，但 `app.mount('#app')` 会销毁 `#ssr-hero`，同时挂载面积更大的 `<SeoHomeContent>` 首段（~59k px² > `.ssr-intro` ~37k px²），导致浏览器在 JS 执行完那一刻重置 LCP（线上移动端 Slow 4G 被拖到 6.7s），且造成 raw HTML 与渲染后正文大幅替换。现由 `scripts/sync-spa-html.mjs` 从 `src/locales/*.json` 单一数据源将完整 SEO 正文、FAQ 与页脚静态预渲染到 `#app` **外部**的 `#ssr-hero` 中：首次加载 Vue 只接管 `#app` 游戏区（内部预置等高顶栏与棋盘骨架，且 2D 空盘同步初始化，取消双 `rAF` 塌陷，保证 `CLS = 0`），`#ssr-hero` 原位保留不销毁，LCP 永久锁定在 FCP 首帧；仅当客户端无刷新切换语言/路由时才移除 `#ssr-hero` 并按需拉起异步 SEO 组件。改 `src/locales/*.json` 后需跑 `node scripts/sync-spa-html.mjs`（由 `seo-ssr-consistency.test.ts` 守卫零漂移）。
- **`vue-i18n` 管道符 `|` 截断坑与编译器瘦身**：`vue-i18n` 默认编译器把字符串中的 `|` 解析为复数分支分隔符，曾导致含 `|` 的中英首页 `<title>` 在挂载后被截断掉后半截（引发 raw HTML 与渲染后 `document.title` 跳变），更把 8 语种含绝对值公式 `|a − b|` 的 `seo.efficiencyDesc` 整段截断得只剩 4 个词。现统一走 runtime-only 版 `vue-i18n`（配合编译期 flag 摇掉 `@intlify/message-compiler`）+ `src/i18n-compiler.ts` 的 `plainMessageCompiler`（只处理 `{key}` 插值，保留 `|` 原义）。
- **多语言包按需分包 + 构建后按语种 `modulepreload`**：`src/i18n.js` 按 URL 语种动态 `import('./locales/<lang>.json')`（产出 `assets/locale-<lang>-*.js`，避免与 `js-confetti/dist/es` 等重名），首屏主包不再捆绑其余 7 国长文；`scripts/merge-dist.mjs` 的 `patchLocaleGameHtmlAssets` 同步根页 `/assets/*` CSS/JS 时，为 24 个入口各自注入对应单语种 chunk 的 `modulepreload`，兼顾单语种最小体积与零串行瀑布流。
- **首屏带宽与图标纪律**：全站图标统一用 `@phosphor-icons/vue` 按需 tree-shake，严禁为个别图标引外部全量字体 CSS（曾因 1 个评论图标在 24 页加载 jsdelivr `bootstrap-icons.css` + 130KB woff2）；AdSense 与 `gtag/js` 外链脚本均退至 `load` 后空闲或首次交互注入（GA 保持 `<head>` 内 `dataLayer` 同步排队不丢早期事件），避免在移动端 Slow 4G 首屏窗口抢带宽和主线程。
- 首页 JSON-LD 已去掉 HowTo；Organization 补 `logo`。内容页 Guide 的 HowTo 保留。


## 框架坑

- **ref 不要穿过模板边界**：模板表达式会自动解包 ref，把 ref 对象当参数传给函数拿到的是裸值。子组件实例注册表放 store 里、用 `:ref="(el) => setGridItemRef(el, index)"` 函数 ref 收集（2026-09 曾因此导致空白级联全灭的回归）。
- **e2e 端口固定 5199**：本机 5173/5174 常被其他项目占用，`playwright.config.ts` 用 `--strictPort` 避免静默跑错应用；`pnpm dev --` 在 pnpm v10 下透传参数不可靠，webServer 直接调 `pnpm exec vite`。
- `operation-chart.vue` 用 `defineAsyncComponent` 懒加载，避免首屏拉起 chart.js。
- GA 的 `gtag` 调用全部经 `trackEvent` 包一层 try/catch，无痕模式/屏蔽插件下不抛错。
- Measurement ID 不进仓库。Vite 与 Astro 构建读取 `NEXT_PUBLIC_GOOGLE_ANALYTICS_ID`（Vercel 环境变量）；未设置就去掉 gtag，构建不因此失败，日志只说明是否注入。
- `index.html` 内联的 `aria-hidden` MutationObserver 是为了修复 Google Vignette 误标 body，具体见行内注释，勿删。
- **Tailwind v4 `@layer` 与可折行顶栏 Flexbox 纪律**：Tailwind v4 的工具类全部位于 `@layer utilities`，自定义组件的基础 `display`（如 `.coss-dropdown`）必须放在 `@layer components`，否则未分层 CSS 会压过 `.hidden sm:inline-flex` 导致移动端响应式隐藏失效；`flex-wrap` 顶栏中，嵌套折行的动作组不得加 `shrink-0`（`flex-shrink: 0` 会阻止容器收缩到视口宽度以内、使内部 `flex-wrap` 失效并横向溢出），左侧标题组用 `flex-auto`（`1 1 auto`）而非 `flex-1`（`1 1 0%`）避免中等视口下标题被挤占截断。
- **单测显式列表与 Node >= 24 直跑约束**：`package.json` 的 `pnpm test` 显式列出 `node --test` 目标文件以隔离 Playwright `e2e/*.spec.ts`，新增 `src/**/*.test.{js,ts}` 必须同步登记进 `package.json`（已有守卫用例自动校验防漏）；Node 原生 ESM 下，被单测直接引入的模块（如 Pinia store）不得无属性静态 `import` JSON（如 `package.json` 版本号由组件侧注入或脚本 `fs.readFileSync` 读取）。
- **移动端横向溢出 E2E 判据**：Playwright 检测移动端横向溢出必须同时开启 `isMobile: true, hasTouch: true` 真实手机模拟，并严格断言 `documentElement.scrollWidth === targetViewportWidth`（如 375），切勿仅断言 `scrollWidth <= window.innerWidth`——手机模拟下发生横向溢出时浏览器会自动撑大 `window.innerWidth`，相对比较会产生假阴性漏报。

## 交互（棋盘惰性 + 快捷键）

- 终局棋盘不用 `pointer-events: none`：事件落到棋盘外会导致 `@contextmenu.prevent` 失效、原生右键菜单透出。改用 `game-over` 类（只改 cursor/hover）+ 格子 `disabled` prop + store 三动作 `!isStart` 兜底，事件仍被棋盘吞掉（Windows 版同款惰性）。
- `#stage` / `.grid-item` 用 `touch-action: manipulation` 禁双击缩放：保留 pinch、不伤无障碍，双击仍走 chord；`user-scalable=no` 不用。
- 快捷键走 `src/utils/shortcuts.js` 纯函数（F2/N 新开、H 提示、L 教学；F2 对齐 Windows 经典键位）：输入框聚焦、弹窗打开、长按连发、修饰键全部放行不抢键。评论弹窗另有 capture 隔离（见下节），快捷键里再加一道 `dialog[open]` 守卫。

## 评论（`src/comment-dialog.vue`）

- 复用 Awesome Comment 的 `meathill.com` 站点（`siteId=47de…`，域名已验证，无需新建站点），全站统一 `postId=https://minesweeper.meathill.com`，中英共用一个评论区。
- SDK 用 `awesome-comment@0.12.0` + `awesome-auth@0.1.5`（0.12 的 `init` 参数含 `siteId`/`locale`，与 keytest 的 0.10.3 不同；`turnstileSiteKey` 可选，官方生成代码没带就不用传）。
- 弹窗复刻 keytest 形式：Header 按钮 → `<dialog class="modal">` + 骨架屏，首次打开才动态 `import`（JS 走 unpkg，`/* @vite-ignore */` 必加，否则 vite 试图预构建远端 URL）。`close` 回焦 `body`，`keydown` capture 隔离传播但不 `preventDefault`（保证输入法与 ESC 原生关闭正常）。
- 样式必须走本地 `src/vendor/awesome-comment.css`（Vite 打包成独立懒加载 chunk），不经过 unpkg：unpkg 在部分网络下会 hang 住，JS 到了、CSS 没到时组件永久裸奔（2026-09 真实踩坑），且样式失败无从重试。CSS 选择器全在 `.awesome-comment` 作用域下，不会污染主站。
- CDN 被拦截时降级保留骨架、不影响游戏（`initialized` 失败回滚允许重试）。
