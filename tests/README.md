# 测试目录约定

实时测试统一放在本目录；根目录的临时测试发现规则见下文。

| 目录 | 内容 | 是否进入 `pnpm test` |
| --- | --- | --- |
| `tests/units/` | 生产代码的 Node 特征/工具测试（`*.test.js`） | 是 |
| `tests/rules/` | Vitest 原生 TS 规则测试（`*.test.ts`） | 是 |
| `tests/helpers/` | 模拟 DOM、模块加载器与浏览器测试辅助 | 否（只被测试 require） |
| `tests/fixtures/` | 公开规则/转换样本 | 否（作为输入读取） |
| `tests/browser/` | 独立异步 UI 行为测试（Playwright） | 否（由 `pnpm test:browser` 驱动） |
| `tests/background-relay-fixture.cjs` | 后台中继的测试专用装配 | 否（只被单元测试 require） |

- 发现规则：`scripts/test.js` 扫描仓库根目录的临时 `*.test.js`，并递归收集 `tests/units/**/*.test.js`。
- 单元测试内的项目路径相对 `tests/units/`，因此引用生产代码/样本/脚本需用 `../../src/...`、`../../scripts/validation/...`、`../helpers/...`、`../fixtures/...`；请勿依赖进程当前目录解析项目文件（运行入口统一从仓库根启动）。
- 单文件运行：`node --test tests/units/<name>.test.js`。
- 生产源码不得引用 `tests/`。

## 浏览器行为测试

运行 `pnpm test:browser`，使用 `playwright.async.config.cjs`；无需外部截图基准或预先构建 dist。测试在内存中按发布参数打包实际 Content 入口与 CSS，转换使用真实后台转换模块，Chrome 消息与剪贴板为测试端口。回复在请求时计算并固定，测试按 requestId 显式交付乱序响应；不暴露或直接调用 Content helper 实例。

覆盖刷新等待期的复制/备注/选中与编辑重放、源通知及参数回复乱序、lastError/缺响应/同步抛错保留旧树与恢复，以及宿主移除重挂载后的旧树回调/旧监听/复制成功或失败归属。lastError 用 callback-scoped getter 按单次交付计数，当前请求、被新请求取代的回复及旧挂载回复都须在回调内消费错误，避免仅靠“缺响应”分支通过。交互使用真实 Chromium DOM、点击与 MutationObserver；剪贴板不触及用户数据。

`pnpm test:browser webmcp` 在合成 DDS 页验证工具自动注册、调用、刷新、冲突回滚及冒烟脚本。参数、分页、备注和导出契约见 `tests/units/webmcp.test.js`。

浏览器只使用 Playwright Chromium，首次运行 `pnpm playwright:install chromium`；未安装则明确失败，不回退系统浏览器、不静默跳过或自动下载。每次运行的报告、失败截图及 trace 写入新建的系统临时目录，命令打印证据路径；自动重试为 0。该测试不进入默认 `pnpm check`，不读写截图基准。通过只证明合成页面行为，不代表真实 Worker、安装扩展、真实设计或最终视觉验收。

新增测试请沿用命名 `*.test.js`（Node 测试）、`tests/rules/*.test.ts`（规则级 Vitest）或 `tests/browser/*.spec.js`（独立浏览器行为），并保留既有断言。