# 开发工具目录

所有命令在仓库根目录运行，优先使用 `package.json` 中的 pnpm 入口。

| 位置 | 职责 | 常用入口 |
| --- | --- | --- |
| `build.js` / `zip.js` | esbuild 构建与发布 ZIP；只处理包内生成文件 | `pnpm build` / `pnpm build:dev` |
| `dev.js` | 开发循环：重建 dev 包，在专用 Chrome 中重载扩展并刷新蓝湖标签页 | `pnpm dev` |
| `lint.js` | 递归检查脚本及测试 JS 语法；Biome 另由 package 命令执行 | `pnpm lint` |
| `test.js` | 显式发现 `tests/units/**/*.test.js` 及根目录临时 `*.test.js` | `pnpm test:node`（同 `pnpm test` 第一段） |
| `package.json`（无脚本文件） | Vitest 规则测试、Biome 格式化、三个 TS 项目类型检查与组合门禁 | `pnpm test:unit` / `pnpm format` / `pnpm typecheck` / `pnpm check` / `pnpm test:browser` |
| `validation/` | 设计目标采集、缓存、机械渲染、截图、测量及比较 | `pnpm validate` / `pnpm validate:cache` / `pnpm validate:prepare` / `pnpm validate:screenshot` |
| `validation/validation-webmcp-page.js` | 真实页五个只读工具一致性检查；只返回摘要，不采集案例 | 已授权 MCP `evaluate_script`，见 [冒烟清单](../validation/chrome-smoke.md#webmcp-只读冒烟) |
| `validation/validation-batch.js` | 已选目标冻结、只追加事件、受保护的固定模板汇总与固定命令计时；init 会预检 no-team/team-unconfirmed 缓存与计划 teamId 冲突；不自动验收 | `pnpm validate:batch init/event/refresh/measure`，参数见 [batch.md](../validation/batch.md) |
| `validation/validation-regions.js` | 按区域清单批量裁切双方图并调用固定像素工具出 T4 指标；不新增算法、不判级 | `pnpm validate:regions '<案例>' '<区域清单.json>' [--tolerance 4]` |
| `validation/validation-probes.js` | 图标/图片探针：几何框、白区水平/垂直区间、边缘采样；`suggest` 从 plugin/geometry/缓存自动生成候选清单，按 DPR 换算并钳制边缘；像素读取只走固定工具 | `pnpm validate:probes '<案例>' '<清单>'` 或 `pnpm validate:probes suggest '<案例>' [--cache <缓存目录>] [--out <清单>]` |
| `validation/validation-text-edges.js` | 文字片段边界：按 geometry path 与截图 DPR 映射，同一 ink 阈值/polarity 测双方行/列片段首末像素（图像 px 与 CSS px）；不是 OCR/换行判定，不自动选阈值 | `pnpm validate:text-edges '<案例>' '<清单.json>'` |
| `validation/validation-image-audit.js` | 逐图像源事实：截图回执的浏览器解码自然尺寸 vs 所需设备像素（仅尺寸事实）+ Laplacian 高频能量 + 白区 extent 差；无阈值、无自动判级 | `pnpm validate:image-audit '<案例>'` |
| `validation/validation-geometry-audit.js` | 关键块几何事实：块中部行/列亮度边缘首/末位置与计数对比（图像/CSS px）；无容差、不判级 | `pnpm validate:geometry-audit '<案例>' '<清单.json>'` |
| `validation/validation-map-corners.js` | 地图四角固定测量：reference/actual(/merge) 同坐标 crop、每角完整行/列边缘采样、RGB T4/MAE、工具/输入 SHA 与机器 `generatedAt`；拒绝覆盖；不判级 | `pnpm validate:map-corners '<reference.png>' '<actual.png>' '<merge.png|->' '<output.json>' '<x>' '<y>' '<width>' '<height>' [corner]` |
| `validation/validation-font-audit.js` | 声明字体族 vs 实际平台字体逐节点映射（匹配/回退/未知）；不证明字体文件或字形一致 | `pnpm validate:font-audit '<案例>'` |
| `validation/validation-source-paint.js` | CSS 候选源绘制事实：指定图层的填/描/影/半径/透明度/蒙版/子层与窄门禁 `simpleFlatPaintCandidate`；不声称等价 | `pnpm validate:source-paint '<清单.json>'` |
| `validation/validation-screenshot-retry.js` | CDP WebSocket 连接失败的一次有界重试封装：无实际图/几何且为缓存回归时，用固定 prepare 新建关联案例并重截；不改失败案例，不自动记批次 | `pnpm validate:screenshot-retry '<案例>' --chrome … --width … --height … --dpr …` |
| `validation/validation-facts.js` | 从既有指标/回执/区域/探针摘要生成事实 JSON 与报告表；`--scaffold` 另写报告骨架（拒绝覆盖） | `pnpm validate:facts '<案例>' [--tag <名称>] [--scaffold]` |
| `validation/validation-parallel.js` | reviewer 等待期只读并行计划：校验冻结清单与允许/禁止工作；不启动 reviewer | `pnpm validate:parallel plan '<案例>'`，规则见 [execution.md](../validation/execution.md#等待期并行编排) |
| `validation/validation-loop.js` | loop 技能 triage 冻结与改动文件白名单门禁：校验分类/排除授权/路径，不渲染或判级 | `pnpm validate:loop freeze/check '<loop目录>' '<输入JSON>'` |
| `validation/validation-review-handoff.js` | 无批次单稿冻结清单生成与校验；只哈希/冻结，不启动 reviewer | `pnpm validate:handoff handoff/verify …`，参数见 [execution.md](../validation/execution.md#无批次单稿交接与归档) |
| `validation/validation-review.js` | 本批精确案例的不可变交接清单（含 probes/regions 摘要与 review digest）、校验与单份持久输出归档；不启动 reviewer | `pnpm validate:review handoff/verify/archive`，参数见 [batch.md](../validation/batch.md) |

## 浏览器行为测试

```powershell
pnpm test:browser
```

入口使用独立 `playwright.async.config.cjs` 和 `tests/browser/`，内存构建当前 Content/CSS，显式控制模拟消息交付与剪贴板结算；覆盖等待期交互、乱序、断线保留现有树、重挂载后旧回调失效。不写 dist，也不读写截图基准。测试使用 Playwright Chromium，首次运行 `pnpm playwright:install chromium`；验证边界见 [tests/README.md](../tests/README.md#浏览器行为测试)。

## 边界

- 以上均为开发工具，不是扩展生产入口。生产代码在 `src/`；不要为工具路径创建生产代理。
- 测试专用 DOM 与加载器在 `tests/helpers/`，公开样本在 `tests/fixtures/`。
- 验证的规范、模板与本地证据入口仍在 [validation/README.md](../validation/README.md)，不放进执行脚本目录。私有目标、缓存、运行证据不得提交或打包。
- 工具源码哈希会使不同版本的运行证据可区分；不能因改路径而重写旧回执或把过期证据当作当前验证通过。