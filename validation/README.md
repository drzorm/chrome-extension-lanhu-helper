# JSON 还原验证

用于验证**插件输出 JSON → 固定 HTML 渲染**与设计原图的差异。输入分为真实插件复制和原始缓存回归，两者分别记录，不混作扩展端到端验收。流程入口：项目 skill `validate-lanhu-json`，默认从 [targets.json](targets.json) 选择目标。

## 私有文件边界

`targets.json`（真实设计目标清单）、`.cache/` 和日期归档仅保留本地，已加入 Git 忽略，不随源码提交。新环境需由用户提供本地目标清单或指定设计详情 URL；清单缺失时不得擅自使用测试目标或猜测私有设计。公开测试使用 [targets.example.json](targets.example.json) 中的虚构身份，不依赖本地私有清单。提交其他文件前仍需检查是否包含真实设计链接、身份或内容；忽略规则不等于完成全仓隐私审计。

### 本地目标清单示例

公开示例文件为 [targets.example.json](targets.example.json)，只包含虚构身份。首次使用可在仓库根目录执行以下命令（已有私有清单时拒绝覆盖）：

```powershell
if (Test-Path -LiteralPath 'validation/targets.json') {
  throw '本地目标清单已存在，请保留原文件'
}
Copy-Item -LiteralPath 'validation/targets.example.json' -Destination 'validation/targets.json'
```

随后将本地副本改成有权访问的真实目标；不能直接用示例启动蓝湖验证。`targets.json` 内容为数组，每项包含 `name`（设计稿名称）和 `url`（蓝湖设计详情链接）：

```json
[
  {
    "name": "示例设计稿",
    "url": "https://lanhuapp.com/web/#/item/project/detailDetach?tid=00000000-0000-0000-0000-000000000001&pid=00000000-0000-0000-0000-000000000002&image_id=00000000-0000-0000-0000-000000000003"
  }
]
```

以上 ID 均为虚构，不能用于真实验证。使用时替换为有权访问的实际设计详情链接；真实清单仅保留本地，不提交 Git。

## 目录结构与存放规则

```text
validation/
├─ README.md                  # 总入口、目录职责与权威验收规则
├─ acquisition.md             # 真实蓝湖采集流程
├─ cache.md                   # 原始缓存与离线回归
├─ execution.md               # 截图环境与只读复核
├─ loop.md                    # loop-validate-lanhu-json 的修复循环、账本与停止条件
├─ chrome-smoke.md            # 真实扩展冒烟清单
├─ issue-template.md          # issue 模板（保留现有路径）
├─ review-template.md         # 人工复核模板
├─ batch-index.template.html  # 多稿汇总展示模板
├─ targets.example.json       # 公开虚构示例，供初始化与测试使用
├─ targets.json               # 本地私有目标，不提交
├─ .cache/                    # 本地原始输入与资源，不提交
│  ├─ sources/                # 采集来源暂存
│  └─ snapshots/              # 固定工具入库的版本快照
└─ YYYY-MM-DD/                # 本地运行证据，不提交
   ├─ <image_id>[-N]/         # 固定 init 创建的单稿案例
   ├─ targets-<UUID>/         # 多稿计划、进度、报告与汇总入口
   ├─ loop-<UUID>/            # 修复循环
   └─ <任务名>-<UUID>/        # 其它独立证据
```

- **规范与模板**：根目录只放可复用的说明、模板和虚构示例；设计验证执行脚本位于 `scripts/validation/`（见 [工具目录说明](../scripts/README.md)），不在案例目录生成临时替代算法。
- **原始数据**：缓存按 [cache.md](cache.md) 的固定工具入库；不要混入公开示例，也不要手动重排历史快照。
- **运行证据**：按实际本机日期归档。单稿路径使用工具返回值，不手工改名；多稿使用 `targets-<UUID>`，其他新建证据目录使用可辨识的任务名与 UUID。日期层不直接散放日志、截图或设计 JSON。
- **案例内部**：`case.json`、`report.md`、`issues.md` 是案例入口，`plugin.json` 是原文输入，`evidence/` 放来源与工具回执，`actual/` 放主比较证据，`actual-<区域名>/` 放局部比较。详细规则见下文「目录」。
- **入口与状态**：单稿看 `report.md` / `results.html`，多稿看批次 `report.md` / `index.html`；案例状态以报告和 issue 为准。
- **历史保护**：不为整理结构移动、重命名、删除或覆盖日期归档、缓存及旧报告。当前不新增 `runs/` 中间层、不移动模板，避免破坏固定工具、冻结路径和报告相对链接。

## 按任务选择入口

| 任务 | 先读 / 执行入口 | 结果入口 |
| --- | --- | --- |
| 首次配置本地目标 | 上文「本地目标清单示例」 | 本地 `targets.json` |
| 定稿缓存回归 | [cache.md](cache.md)、`pnpm validate:prepare` | 命令返回的全新案例 |
| 真实扩展采集或发布冒烟 | [acquisition.md](acquisition.md)、[chrome-smoke.md](chrome-smoke.md) | 新案例的来源与复制证据 |
| 机械渲染、截图与比较 | 下文「快速闭环入口」、[execution.md](execution.md) | `results.html` / `report.md` |
| 多稿验证与续跑 | 验证 skill、下文「批次 HTML 汇总页」 | 批次 `plan.json` / `report.md` / `index.html` |
| 修复循环（loop 技能） | loop-validate-lanhu-json skill、[loop.md](loop.md)；validate-lanhu-json 保持只读 | `validation/YYYY-MM-DD/loop-<UUID>/loop.md` 与每轮新案例 |

## 文档导航与职责

| 文档 | 用途 |
| --- | --- |
| 本文件 [验收规则](#验收规则2026-10-20) | 唯一权威判级口径；流程文档不得另设阈值 |
| [项目 README](../README.md#复制-json-约定) / [转换规则](../CONVERSION_RULES.md) | 输出契约与插件转换条件，不是验证阶段修补布局的依据 |
| [cache.md](cache.md) | 定稿缓存、版本确认与离线生成 |
| [acquisition.md](acquisition.md) | 真实扩展采集、身份核验与诊断预算 |
| [execution.md](execution.md) | 截图环境与独立只读复核 |
| [loop.md](loop.md) | loop 技能的问题→修复→新案例复测循环、轮次账本与停止条件 |
| [review-template.md](review-template.md) / [issue-template.md](issue-template.md) | 人工复核及问题记录 |
| [real-design-acceptance-checklist.md](real-design-acceptance-checklist.md) / [chrome-smoke.md](chrome-smoke.md) | 真实蓝湖设计 / 远程资源 / 剪贴板验收清单；真实扩展冒烟与执行记录 |

仅整理文档或流程时不启动目标验证。下文命令在仓库根目录使用 PowerShell 执行；占位 URL、日期和路径须替换为实际值。

## 当前问题入口

本地存在 `targets.json` 时，可从该私有清单定位目标；新环境不随源码提供此文件，不应把缺失解读为已验证或没有问题。后续问题以重新验证产生的案例报告和 issues 为准；没有历史记录不代表没有历史问题，历史报告也不作为当前结论。新 issue 状态使用 GitHub 的 `open / closed`，关闭原因及标签见 [issue 模板](issue-template.md#状态约定与-github-issues-一致)；case 状态不等同 issue 状态。

## 定稿设计：优先缓存回归

按 [cache.md](cache.md) 将原始 schema、图层/图片 JSON、设计原图及可选 DDS 基准一次性保存到 **`validation/.cache/`**。后续默认用 `pnpm validate:prepare <已确认缓存目录> <设计URL>`，先检查尺寸/倍率，再 init 并复用当前转换器生成 JSON（底层仍用固定 generate），不再逐稿 MCP 复制或重复下载基准。缓存不提交 Git；每轮仍新建案例、机械渲染、截图与比较。

新正式缓存统一写入 `.cache/snapshots/<projectId>/<imageId>/<versionId>/<快照哈希>/`，来源记录写入 `.cache/sources/`；旧团队/no-team 目录仍可查询。`list` 显示团队匹配、待确认或冲突，团队缺失候选须核验后显式 `--confirm-team <teamId>`，不当作未命中直接重采。历史迁移使用 `validate:cache migrate` 先预览、再 `--apply`，保留旧路径与原清单；详见 [目录统一与历史迁移](cache.md#目录统一与历史迁移)。

**缓存未命中时默认补建**：所有候选均不可用后，通过已授权 MCP 获取目标版本的原始 schema、图层 JSON 与设计导出 PNG，完成 `validate:cache store` 和 `inspect`，记录精确缓存目录、快照 ID 与来源证据后，再继续本轮验证；后续同版本直接复用。不能只保存案例中的 plugin.json/原图而漏建正式缓存。采集或入库受阻须记录阶段与原因，不宣称缓存就绪；详见 [缓存未命中闭环](cache.md#缓存未命中的默认闭环用户约定)。这是 agent 流程，不是 CLI 自动浏览器功能。

来源明确标记为 `raw-cache-regression`，不等于本轮真实扩展复制验收；Node Canvas、远程渲染资源和 DDS 原环境的限制见该文档。真实扩展验收/数据链路冒烟仍使用下文真实采集流程；缓存模式下由 cache.md 的输入生成条款替代真实复制步骤，其余验收约束不变。

## 使用

在仓库根目录执行：

```powershell
# 按本机日期建立案例；可在 URL 后追加 YYYY-MM-DD
node scripts/validation/validate-json.js init 'https://lanhuapp.com/web/#/item/project/detailDetach?...'
# 将插件根节点复制结果保存到返回目录的 plugin.json，然后生成页面
node scripts/validation/validate-json.js render 'validation/YYYY-MM-DD/<image_id>'
# 默认通过隔离 headless 截图；参数与约束见 execution.md，不启动服务
pnpm validate:screenshot 'validation/YYYY-MM-DD/<image_id>' --chrome '<Chrome绝对路径>' --width <CSS宽> --height <CSS高> --dpr <倍率>
```

`targets.json` 是后续验证的默认目标清单，数量以当前文件为准，不代表其中设计已经验证。未指定范围时默认挑选3个、优先覆盖不同项目/页面类型；要求全量时按清单顺序验证全部去重目标，只代表清单覆盖，不代表蓝湖项目全量。指定 URL、名称、image ID 或子集时以用户范围为准；明确要求随机才无放回随机抽样。多稿保存清单哈希、冻结计划及逐项进度，阻塞目标不静默替换，支持按计划续跑。不默认遍历团队、文件夹或项目发现新稿。

Skill 请求示例（不是 CLI 参数）：`/skill:validate-lanhu-json`（只读）、`/skill:validate-lanhu-json 验证 targets.json 全部目标`、`/skill:validate-lanhu-json 从 targets.json 挑 3 个验证`、`/skill:loop-validate-lanhu-json`（修复循环）、`/skill:loop-validate-lanhu-json 修复并复测 <目标/issue>`。仅调整文档/skill 不启动验证。初始化只创建 pending 案例，不自动访问蓝湖或取得 JSON。定稿优先按缓存流程生成输入；真实采集所需的登录、扩展加载与原图下载由 skill 引导浏览器完成（MCP），渲染截图默认走 headless CLI（见「截图与 subagents 执行入口」），受权限限制时需要用户配合。

默认使用 `file:///` 访问生成页面，不启动静态服务。使用标准文件 URI 转换处理空格和中文路径。只有用户明确要求 HTTP 环境对照时才运行 `node scripts/validation/validate-json.js serve`，不得因 file 访问失败自动回退 HTTP。报告须记录实际 URL/协议；协议切换另建对照案例，不覆盖或混报既有截图、几何和指标。

HTTP 服务仅监听 `127.0.0.1`，只接受与监听端口一致的 `127.0.0.1` 或 `localhost` Host；其他主机名请求直接拒绝，避免 DNS 重绑定绕过本地访问边界。不要将该服务反向代理到公网或用于共享私有设计。

HTTP 页面可能向远程图片发送 localhost Referer，被资源防盗链策略拒绝；file 访问的请求上下文不同，但仍须实际检查所有图片与背景的加载结果，不能保证所有资源均允许文件来源。

## 快速闭环入口

初始化仍使用上面的 `init`；之后对同一案例重复运行一条命令：

```powershell
$case = 'validation/YYYY-MM-DD/<image_id>'
pnpm validate run $case
```

`run` 只推进已具备输入的阶段：**取得真实 JSON → 固定生成 HTML → 等待浏览器截图 → 固定 T0/T4 比较 → 生成结果入口**。缺数据时输出具体下一步，不伪造输入、截图或通过结论；已有证据不覆盖。输出的 `renderUrl` / `resultsUrl` 是标准绝对 file URI；渲染截图默认使用固定 headless 入口，最终报告页交给已授权 MCP 或手动打开，不启动服务。

1. 确认输入来源：缓存回归按 [cache.md](cache.md) 生成新案例输入；真实扩展验收按 [acquisition.md](acquisition.md) 复制、立即 capture 并下载原图。不得混淆来源或绕过身份核验。
2. `pnpm validate run $case`：自动机械渲染，输出 file URL；缺原图时提示补齐。
3. 默认用固定 `pnpm validate:screenshot $case --chrome <Chrome绝对路径> --width <CSS宽> --height <CSS高> --dpr <倍率>` 截图（隔离 headless，`--force-color-profile=srgb`，先写 geometry 再写 `actual/02-actual.png`），同时检查 ready/errors、资源、字体与视口/DPR；默认流程中 MCP 仅用于蓝湖采集与打开最终报告页（results.html / 批次 index.html）；本地生成页的 MCP 测量/截图仅限 execution.md 规定的独立环境对照案例，不预写 headless 的 geometry，也不作为失败回退。captured 不代表环境或验收通过。
4. 再次 `pnpm validate run $case`：调用既有像素脚本比较，并输出 `resultsUrl`。打开后同屏查看参考/实际/差异/叠加、原始指标、报告和 issue。
5. 目视检查并填写 `report.md` / `issues.md`、更新案例状态；独立复核后仅 edit 变化部分，最后用 `results` 刷新一次结果快照。不会自动把像素差归因为插件缺陷，也不会自动创建/解决 issue。

### 紧凑证据摘要（减少模型往返）

```powershell
pnpm validate run $case --summary       # 与 run 完全相同的执行/校验，只压缩终端输出
pnpm validate summary $case             # 只读：不生成 HTML、比较、报告或更改状态
pnpm validate status $case --summary    # 同上；compare/render 也支持 --summary
```

`summary` 复用原 `inspectCase` 校验，返回记录状态/规则、身份、case.review、next/warnings、原始证据绝对路径、截图回执的视口/就绪/资源/前后 CSS zoom 摘要与 durationMs、各组 T0/T4 当前性和原始数值。省去整份 geometry/schema、重复图片/工具哈希；这些仍保存在原证据中，需细查时按路径读取。

摘要另有 `stage/blocked/reasonCodes/allowedActions`，供编排判断工具阶段；`next` 仅为人类说明。**退出码0不表示允许继续**：检查成功也可能返回 blocked；自动工具阶段不授权跳过人工环境、双方目视或独立复核。

`capture.evidenceCurrent` 表示原有 headless 摘要/缩放完整性门禁是否通过，**不等于环境或人工验收通过**；`browserZoomVerified`/`colorSpaceVerified` 等仅转述回执，不给缺失值补 true。失败、残缺或过期回执保留阻塞，文件缺失为 null，案例目录不存在则直接报错，不搜索历史替代。`groups[].pixelConditionsMet` 仍只表示数值筛选，不改 `recordedStatus`。截图 durationMs 只计算同一回执 startedAt/finishedAt 的时间差，不代表整轮耗时。

正常链路优先 `run --summary → screenshot → run --summary`，每步检查退出码；首稿 raw CDP/色彩控制点核验照常。不要反复 status/整篇重写报告；交接预检、针对性补证、reviewer 增量输出与刷新规则见 [execution.md「有界执行与紧凑交接」](execution.md#有界执行与紧凑交接)。这不是跳过双方目视、必要证据或独立复核的快速通过模式。

独立命令：`pnpm validate status $case`（只读阶段与工具警告）、`render`（不覆盖渲染证据）、`compare $case [组名]`（默认 actual）、`results`（只刷新结果快照）。DDS/局部分组仍遵循原有取证要求；默认 run 只比较 actual 全图。

`results.html` 是可再生成的**只读结果展示**，不是手动比较工具，不含比较算法或页面脚本。它内嵌 report/issues 的转义文本；编辑文档后必须重新生成以刷新。浏览器中的缩略展示可能缩放，指标始终基于原始像素。工具核验输入/渲染器摘要和指标中的图片/像素工具哈希，发现过期或残缺证据就提示阻塞；哈希一致不证明截图来自当前 HTML，也不证明基准、字体、视口或资源正确，这些仍须按取证规范确认。结果页不代替 report，不自动改变 case 状态，不修改历史证据；新一轮复测仍须 init 新目录。

## 截图与 subagents 执行入口

见 [execution.md](execution.md)：**渲染截图默认使用隔离 headless 入口** `pnpm validate:screenshot <案例> --chrome <Chrome绝对路径> --width <CSS宽> --height <CSS高> --dpr <倍率>`（独立临时 profile，固定就绪检查与测量，先落盘 geometry 再截图，`--force-color-profile=srgb`）。当前环境是否满足验收要求须以本轮预检与实际证据确认，不沿用历史环境等价性结论。真实蓝湖采集仍由主 agent 串行通过 MCP 完成；MCP 另用于打开最终报告页（`results.html` / 批次 `index.html`）供人目视，不再用于逐稿截图。失败/过期回执阻止 workflow 继续比较；captured 不代表环境/验收通过。

独立复核使用只读项目agent `lanhu-reviewer`：默认3稿1个新上下文子agent，按双方目视和证据审计返回发现；主agent独占浏览器/剪贴板及报告写入，最终判级不委派。模型/图片/连接不可用时记录未完成，不把自查充作独立复核。权限、授权边界、任务模板与续跑限制均见执行约定。

## 批次 HTML 汇总页

新批次固定入口见 [batch.md](batch.md)：`pnpm validate:batch init/event/refresh/measure` 管理已选计划、事件、静态汇总与有界计时；`pnpm validate:review handoff/verify/archive` 管理冻结交接和单份持久归档。工具不选择目标、不联网、不自动判级；旧批次不自动接管。每稿确认的主检 issue ID 与新增/分歧分开返回，格式见 [review-template.md](review-template.md)。

所有多稿验证批次（指定清单、随机抽查、项目全量及其复测）默认在批次目录生成 `index.html`，无需用户另行要求；部分完成、阻塞暂停和续跑交接时也须生成或刷新。单稿仍使用本案例的 `results.html`，不要求另建批次。汇总页是可刷新的静态导航快照，不是比较工具或新验收证据，不改变既有验收规则版本。

- **固定模板**：后续一律以 [batch-index.template.html](batch-index.template.html) 为汇总页模板，不再每批重新设计。该模板提取自用户确认的41稿汇总页（含mini渲染预览），保留现有统计卡片、八列表格、144×112px等比缩略图、状态配色、响应式布局及新标签页入口。模板保存在规范目录，不依赖日期归档；仅填充实际批次数据和缺项说明，非用户要求不更换版式。模板本身不是可直接交付的批次结果。新批次通过 `validate:batch refresh` 固定展开与校验；历史批次保留原格式，不自动接管。
  - 从模板中的 `<!-- CASE_ROW_START -->` / `<!-- CASE_ROW_END -->` 提取行块，按本批计划顺序展开；无目标时移除行块并明确说明范围，不保留示例行。之后填充全局 `{{大写占位符}}`，写入本批 `index.html`；交付前确认行标记及所有占位符均已处理，不覆盖模板原件。
  - 页级字段包括标题、批次名、日期、范围、报告/计划入口、各统计数、适用阈值说明和来源；行级字段包括序号、mini预览、设计名/日期/身份、原记录状态、T4/MAE、数值筛选和案例入口。统计读取本批真实记录，不继承示范批次的41/31/14/22/5等数值。
  - 普通占位符按文本/属性上下文转义；仅 `REPORT_ENTRY_HTML`、`PLAN_ENTRY_HTML`、`PREVIEW_HTML`、`CASE_LINKS_HTML` 插入受控静态标签片段，内部名称、alt及属性仍需转义，链接须编码并检查存在性。预览片段使用现有 `.preview` 样式及懒加载/异步解码图片；缺项改填可读说明，不生成空href/src。状态CSS类只取 passed/reviewed/failed/pending/blocked/unrecorded，数值类只取 ok/bad或空值，不把外部输入直接拼成类名。
- **范围与数据来源**：按本批冻结计划顺序列出全部目标（随机抽查列选中样本及已授权补充项，不列整个候选池）。设计身份与顺序来自计划，实际案例路径来自本批进度记录；状态读取对应 `case.json`，主指标读取 `actual/05-t4.metrics.json`。不得扫描其它批次后挑选最佳结果；同稿重试只按本批明确关联的当前案例汇总，历史尝试保留关联、不重复计为独立设计。来源冲突或缺失须显示警告，不自行改写记录。
- **页面内容**：展示批次名称、范围/案例日期、批次报告与计划入口；分开统计目标数、主比较完成数、数值达标数、passed/reviewed/failed/pending/blocked及未尝试数。每稿列序号、设计名、案例日期/身份、原记录状态、T4超差比例、RGB MAE、数值筛选结果，以及 `results.html`、`render.html`、`report.md`、`issues.md` 入口。阈值引用本批适用规则，数值达标不得改写为人工通过，不将指标称为综合“还原度”。
- **mini 渲染预览**：列表每稿显示一张已归档实际渲染截图 `actual/02-actual.png` 的缩略图，点击在新标签页打开对应 `render.html`；渲染页不可用但截图存在时可链接原尺寸截图。仅通过 CSS 等比缩小、完整展示画布（如固定144×112px预览框、`object-fit: contain`），不裁切拉伸、不重新采集或生成替代截图、不用设计原图冒充渲染图。使用本地相对路径、描述性alt、懒加载与异步解码，页面安全策略允许本地截图加载，不嵌入逐稿iframe或加载远程图片。截图缺失时显示“暂无渲染截图”，不输出破图；交付前将缩略图src也纳入文件存在性检查。标明预览来自归档截图，不是实时渲染，也不代替原尺寸目视与像素比较。
- **缺项处理**：未尝试、pending/blocked等目标仍保留在表和统计分母中。无案例状态时标注“未记录”及实际进度；无有效主比较指标时显示“未完成/未知”，不填0、不计数值达标。缺失页面显示“未生成/不可用”及原因，不输出死链接，也不为凑齐入口重采、重算或修改证据。需要补 `results.html` 时仅使用已有 `pnpm validate results '<案例目录>'` 刷新衍生展示；固定工具无法生成则如实披露。
- **链接与访问**：使用相对批次目录的链接，正确处理跨日期案例、空格及非ASCII路径；支持直接通过 `file:///` 打开，不启动服务。案例入口在新标签页打开（`target="_blank"`、`rel="noopener"`）。交付前逐项检查所有已输出本地链接的目标文件存在，并核对行数、唯一设计数、状态与指标统计；报告检查数量及缺项，不以文件存在证明案例验收有效。
- **展示与安全**：允许编排汇总页自己的静态 HTML/CSS，但不得据此手写或修补 JSON 机械渲染页面；固定渲染器及比较算法约束不变。使用简洁响应式统计卡片和表格，状态同时显示文字，不只靠颜色。文本及属性转义、路径按URL规则编码；不执行设计文本、不加载外部脚本/资源、不写入鉴权信息，不新增渲染或比较算法。
- **刷新与交付**：案例状态、指标、路径或报告更新后，同步刷新该批 `index.html` 与相关案例的 `results.html`。页内注明数据来源、静态快照不会自动同步、数值筛选不等于验收通过；刷新只更新衍生展示，不修改原始JSON、HTML渲染证据、截图、指标或历史状态。收尾同时给出批次 `index.html` 和 `report.md` 路径，明确是否部分完成及尚缺哪些入口。

## 字体、图片倍率与DDS辅助策略

以下既有接受约定仅适用于明确列出的根因与范围，重置问题记录不撤销授权，也不证明本轮差异符合豁免条件。每轮仍须核验适用性并在案例中记录依据；新缺陷不自动沿用。

- 同次授权允许**已确认由字体导致的文字换行**按具体案例/区域记accepted；必须保留同文本、同容器尺寸与其余排版样式不变的字体因果证据。仅字体名称、fonts loaded、怀疑回退或像素差不足以确认，未隔离仍保持 open，可加 investigating 标签。不得扩大到文本缺失/截断、容器错位或其它几何；验收仍检查换行并披露接受范围。

- 用户已接受工具无法消除的纯字形/字重/抗锯齿环境差异：先做一次实际字体与字重映射核验，未知如实记录，不反复创建相同issue或阻塞验证。文字内容、行高/宽高及布局错位不在忽略范围；换行仅适用上文有字体因果证据的逐案授权。原始全图像素指标保持原口径，不扣除文字区域，不宣称“忽略字体后的还原度”。不盲目替换或注入字体。
- 图片倍率与必要环境的唯一规范见下文「验收规则」；复制前核验真实 UI、图片自然尺寸及未改写引用，不能将参数实验混为代码修复收益。
- 用户已于 2026-10-19 接受 `merge_image` 合成图仅 1x、高 DPR 下放大模糊的上游限制：该根因不再新建 issue、不计为 open P2/P3、不作为阻塞项；但硬门槛仍要求披露未改写引用数与受影响区域，报告须说明像素影响；本轮须核验确属该上游限制并记录适用依据，不依赖已清理的历史案例路径。
- DDS像素验证默认按需，身份DDS摘要仍必须。先完成主比较；只有具备可靠纯画布截图才做DDS两组对比。截图失败不否定已完成主证据。
- 测量成功后立即单独落盘，再调用截图；不要因截图超时丢失前一步数据。可执行 `pnpm validate record-measure '<案例>' '<固定测量输出文件>'`：接受快照JSON或MCP的content/json代码块包装，校验后仅保存快照对象；拒绝undefined、错误响应、不完整数据和覆盖。不要在之后步骤读取依赖失败脚本的临时store。
- 辅助截图避免深层iframe元素截图和全量verbose快照；通过正常官方UI展示完整画布，截图后核验内容而不只看尺寸。超时最多一次list_pages核验，仍失败停止；具体证据与诊断规则见 acquisition.md。不绕过授权连接或增大超时冒充修复。

## 固定快速采集

执行步骤见 [acquisition.md](acquisition.md)：使用已授权 MCP、新案例/标签页、固定只读页面检查、真实复制后立即校验落盘。定位用快照和探索性截图的保存规则统一见该文档“输出与诊断预算”；规定的页面摘要、几何、画布截图和对比证据仍须保存。不得绕过 MCP 连接授权、修改 DDS DOM 截图或使用非指定验证算法。

- `scripts/validation/validation-acquire-page.js`：MCP sourcePath 只读摘要与有界就绪轮询，检查详情页 image/project 与 DDS iframe version。
- `scripts/validation/validation-acquire.js`：prepare / capture / reference，原文保存、来源/工具摘要、追加阶段日志、拒绝覆盖，最多两次 prepare。
- 固定生成器支持真实 `page` 根（映射为 div，不增加样式或包裹层），也支持 block/text/image 节点或节点数组。采集成功不代表渲染或对比通过；其他契约错误仍标 blocked，不改写输入绕过。

## 截图色彩空间预检（2026-10-23）

截图与原图色彩空间不一致可能造成假性色差：例如 Chrome 截图带显示器 ICC，而设计原图为 sRGB，原始 RGB 跨空间比较可能误报；裁切/差异/叠加图也可能丢失 ICC 语义。本轮须核验实际色彩空间和控制点，不能沿用历史归因，也不能未经排查就认定为插件背景色错误或忽略真实色差。

- 默认截图入口（隔离 headless）在进程启动时即带 `--force-color-profile=srgb` 并写入回执 `effectiveArguments`；若改用其它环境，同样必须在启动时显式设定该参数并记录实际生效值。不自动重启用户工作浏览器；连接既有 Chrome 的 MCP 不能替已运行进程补上此参数。
- 每批首稿先检查实际PNG的ICC/sRGB标记，并用固定像素工具在不透明纯色内部核对计算CSS；每张截图继续检查色彩元数据。没有ICC、相同DPR或同一浏览器版本都不能单独证明输出为sRGB。参数是否生效必须实际核验。
- 两张输入须处于已核验的相同比较空间。检测到非sRGB/未知ICC、且固定工具不能可靠统一时，停止颜色判级，记录截图/比较链路环境阻塞，不归为插件色差；原始通道指标至多作诊断，不据此判页面失败。
- 若要支持ICC输入，另行授权、补测试后统一升级固定工具：在完整图片采样/裁切/比较前可信转换到sRGB，保留原图、转换副本及哈希/版本。显示器色域裁切可能不可逆，优先重新用sRGB采集。**仅删除ICC不等于颜色转换**；不改CSS、不提高容差、不手工补偿颜色。
- 固定截图工具会把产出 PNG 标记为 sRGB（写 `sRGB`/`gAMA`/`cHRM` 块，插在 IHDR 之后、IDAT 之前，**不改 IDAT、不重编码、不改像素**），并在回执写 `colorTagging`、`comparisonSpace`、`colorSpaceVerified`：仅当参考图与实际图都带 `sRGB` 时 `comparisonSpace.verified=true`。该标记只解决“同一比较空间可核验”，**仍不做 ICC 输入转换或归一化**；带 ICC 的输入、非 sRGB 环境与首稿不透明纯色控制点仍按人工预检处理，不得凭标记通过。新的色彩环境或算法复测另建案例，不覆盖历史证据、不把环境修正计为插件还原收益，也不自动改旧 case 状态。

## 固定验证工具（禁止临时重写）

每次验证只更换输入文件、参数和对应表，不另写图片算法、HTML 生成器或测量脚本。工具不足时记录阻塞或工具 issue，经过明确授权并补测试后统一升级；同一轮不混用不同版本。

| 工具 | 功能 |
| --- | --- |
| `scripts/validation/validate-json.js` | 初始化案例、固定 JSON→HTML；serve 仅供用户明确要求的 HTTP 对照 |
| `scripts/validation/validation-workflow.js` | 阶段检查、编排固定工具、校验并记录测量、只读 results.html；results 早于 report/issues 时给出非阻塞提醒；T4 叠加图与 T0 相同时只保留 T0（不改像素算法） |
| `scripts/validation/validation-screenshot.js` | 默认隔离 headless 本地截图入口、固定测量及就绪/资源门禁；参数与约束见 [execution.md](execution.md)，不是蓝湖采集或自动验收 |
| `scripts/validation/validation-screenshot-retry.js` | 仅对“截图中断且无实际图/几何”的 CDP WebSocket 连接失败做一次有界重试：用固定 prepare 新建关联案例后重截，不修改失败案例；批次须记录替换 | `pnpm validate:screenshot-retry '<案例>' --chrome … --width … --height … --dpr …` |
| `scripts/validation/validation-regions.js` | 区域裁切/差异编排；只调用固定像素工具，不新增算法、不判级 |
| `scripts/validation/validation-probes.js` | 图标/图片探针：可由 plugin bounds、geometry 路径与缓存源框建议清单（`suggest`），按 geometry/截图 DPR 换算坐标并钳制画布边缘；几何框、白区区间与边缘采样。像素读取只走固定工具，不判级 | `pnpm validate:probes '<案例>' '<清单>'` 或 `pnpm validate:probes suggest '<案例>' [--cache <缓存目录>] [--out <清单>]` |
| `scripts/validation/validation-text-edges.js` | 文字片段边界：按 geometry path 与截图 DPR 映射，用同一 ink 阈值/polarity 测双方行/列片段首末像素（图像 px 与 CSS px）。不是 OCR、字形轮廓或换行判定，不自动选阈值 | `pnpm validate:text-edges '<案例>' '<清单.json>'` |
| `scripts/validation/validation-image-audit.js` | 逐图像源事实：浏览器解码自然尺寸 vs 所需设备像素（`sourceResolutionSufficient` 仅尺寸事实）+ 参考/实际 Laplacian 高频能量与白区 extent 差；无阈值、不代替位图仲裁 | `pnpm validate:image-audit '<案例>'` |
| `scripts/validation/validation-geometry-audit.js` | 关键块几何事实：按 geometry path/DPR 映射，在块中部行/列检测亮度梯度边缘，比较双方首/末边缘与计数（图像 px 与 CSS px）；无容差、不判级 | `pnpm validate:geometry-audit '<案例>' '<清单.json>'` |
| `scripts/validation/validation-map-corners.js` | 地图四角固定测量：reference/actual(/merge) 同坐标 crop、每角完整行/列边缘采样、RGB T4/MAE、工具/输入 SHA 与机器 `generatedAt`；拒绝覆盖；不判级 | `pnpm validate:map-corners '<reference.png>' '<actual.png>' '<merge.png|->' '<output.json>' '<x>' '<y>' '<width>' '<height>' [corner]` |
| `scripts/validation/validation-font-audit.js` | 设计声明字体族 vs 实际平台字体（`glyphEvidence`）：逐文本节点匹配/回退/未知及族汇总；族名相等不等同字体文件或字形一致 | `pnpm validate:font-audit '<案例>'` |
| `scripts/validation/validation-source-paint.js` | 背景图转 CSS 的源绘制事实：指定图层的 fills/borders/shadows/radius/透明度/蒙版/旋转/子层与 `simpleFlatPaintCandidate`（窄门禁，不声称等价） | `pnpm validate:source-paint '<清单.json>'` |
| `scripts/validation/validation-facts.js` | 从既有指标/回执/区域/探针摘要生成事实 JSON、报告表与 `--scaffold` 报告骨架；不写结论/状态 | `pnpm validate:facts '<案例>' [--tag <名称>] [--scaffold]` |
| `scripts/validation/validation-parallel.js` | reviewer 等待期的只读并行计划：校验冻结清单并列出允许/禁止工作；不启动 reviewer |
| `scripts/validation/validation-loop.js` | loop 技能的 triage 冻结与改动文件白名单门禁：校验分类/排除授权/路径，不渲染、不修改源码、不判级 | `pnpm validate:loop freeze/check …` |
| `scripts/validation/validation-review-handoff.js` | 无批次单稿复核冻结清单生成与校验；不启动 reviewer、不判级 |
| `scripts/validation/validation-pixels.js` | Node.js（跨平台）：PNG 图片尺寸、裁切、采样、像素指标/差异/叠加图；`ink`/`energy` 只读区域事实（文字片段首末像素、Laplacian 高频能量），不写文件 |
| `scripts/validation/validation-measure.js` | 浏览器只读采集几何、文本、样式、视口与资源错误 |
| `scripts/validation/validation-compare.js` | Node：两份 JSON 字段差异，以及两份几何快照差异 |

探针补充：`validate:probes suggest` 用 plugin `bounds`、geometry 同框路径与缓存 `image-data.json` 源框生成候选清单（默认写案例 `evidence/probes-suggested.json`，拒绝覆盖）；DPR>1 时几何框按截图尺寸换算，白区/边缘数值为截图像素，显式 `samples` 仍按截图像素。`source.export` 为缓存导出的原始像素尺寸，不等同 DPR 后的绘制像素。

```powershell
$case = 'validation/YYYY-MM-DD/<image_id>'
# 输出 <前缀>.metrics.json / .diff.png / .overlay.png；拒绝覆盖已有证据
node scripts/validation/validation-pixels.js -A "$case/actual/01-reference.png" -B "$case/actual/02-actual.png" -Out "$case/actual/03-t0" -Tolerance 0
# T4 主判，独立新前缀；与 T0 使用同一图片对
node scripts/validation/validation-pixels.js -A "$case/actual/01-reference.png" -B "$case/actual/02-actual.png" -Out "$case/actual/05-t4" -Tolerance 4
# info/px 结果记录进 case/report，不另存重复的 *-info.json
node scripts/validation/validation-pixels.js -Mode info -A "$case/actual/02-actual.png"
node scripts/validation/validation-pixels.js -Mode px -A "$case/actual/02-actual.png" -Points '10,20;30,40'
# 局部对比单独建组，双方必须裁切相同区域；目录仅在需要时创建
New-Item -ItemType Directory -Path "$case/actual-title" -ErrorAction Stop
node scripts/validation/validation-pixels.js -Mode crop -A "$case/actual/01-reference.png" -Out "$case/actual-title/01-reference.png" -X 140 -Y 145 -W 100 -H 40
node scripts/validation/validation-pixels.js -Mode crop -A "$case/actual/02-actual.png" -Out "$case/actual-title/02-actual.png" -X 140 -Y 145 -W 100 -H 40
node scripts/validation/validation-pixels.js -A "$case/actual-title/01-reference.png" -B "$case/actual-title/02-actual.png" -Out "$case/actual-title/03-t0" -Tolerance 0
# JSON Pointer 精确记录所有字段增删改，不忽略零值/元数据，不以 ID 强行配对
node scripts/validation/validation-compare.js json before/plugin.json after/plugin.json "$case/json-diff.json"
# 同一结构路径的前后快照；容差单位 CSS px，默认 0.5
node scripts/validation/validation-compare.js geometry before/actual/geometry.json after/actual/geometry.json "$case/actual/geometry-diff.json" 0.5
# 涉及官方 DOM 时必须提供明确的一对一对应表
node scripts/validation/validation-compare.js geometry "$case/actual/official-geometry.json" "$case/actual/geometry.json" "$case/actual/geometry-diff.json" 0.5 "$case/actual/node-map.json"
```

`actual/node-map.json` 为数据文件：`[{"before":"0/5","after":"0/2"}]`。路径只是结构位置，插入、循环重排后不保证同一业务对象，须先确认对应关系；无法对应的节点不比较，工具会列出未匹配项，不取最小节点数强行配对。

默认本地生成页的几何由 headless 截图入口自动保存，不通过 MCP 预采。仅官方页采集或 [独立环境对照案例](execution.md#环境对照要求) 可通过 Chrome DevTools MCP `evaluate_script` 执行固定 `scripts/validation/validation-measure.js`：`sourcePath` 使用该文件绝对路径，`format: "function"`。在生成页面不传 args；官方页面通过 `args: ["画布根元素uid"]` 指定根元素。将返回的 JSON 对象分别保存为独立环境对照案例的 `actual/geometry.json` / 官方几何的 `actual/official-geometry.json`，不预写或覆盖 headless 案例的 `actual/geometry.json`，不把 MCP 外层包装写成快照。快照记录视口坐标，不自动中和 transform、对齐原点或修改滚动位置；两个环境不同须先披露，不能靠测量脚本修正。

图片指标仅使用固定 `validation-pixels.js`（`algorithmVersion: "rgba-white-v2"`）；单次脚本只比较一个容差，默认 T0，diff 模式必须显式给非空 `-Out` 前缀，已有输出拒绝覆盖。`pnpm validate run/compare` 才会编排同一图片对的 T0 与 T4，不自动缩放。容差 8 对照仅由用户按需指定，使用 `-Tolerance 8`，独立保存为对应组的 `04-t8.*`（`-Out '<组>/04-t8'`），不与容差 0 混报。不生成或使用 `compare.html`；打开手动比较页不算完成比对，实际结果以脚本输出的 metrics/diff/overlay 为准。像素工具使用 Node.js + pngjs（纯 JS），不需要 PowerShell 或 System.Drawing；只处理 PNG，不自动应用 gamma/ICC 色彩转换。输出记录输入和工具 SHA256；JSON/几何对比也记录输入与工具 SHA256。图像解码/色彩管理仍可能存在平台差异，严谨复测应保持同一运行环境。JSON/几何 CLI 输出已存在时拒绝覆盖。

解码口径（v2）：所有输入由固定版本 pngjs 解码为非预乘 RGBA8；16-bit RGB、RGBA、灰度及灰度+alpha 的各通道统一按 `round(value × 255 / 65535)` 归一化，采样和裁切也使用该 RGBA8 结果（裁切输出为 8-bit PNG）。不比较原始 16-bit 通道精度，不做 gamma/ICC 校正；随后仍按白底合成 RGB、任一通道差严格大于容差计超差，MAE 不提前舍入。此为新的跨平台工具口径，不承诺与 System.Drawing 的 16-bit 降位深结果一致。

版本说明：像素工具当前只使用 v2 口径；旧 v1 指标不被 workflow 认作当前结果，不覆盖、自动升级或重算旧证据；须新建案例/新输出前缀执行 v2 验证，不能混用版本得出改善结论。CLI 同时接受原有 `-Mode/-A/-Out` 和小写双横线参数（如 `--mode/--a/--out`）。系统剪贴板采集仍有独立的 Windows 限制，不属于像素工具。

## 目录

```text
validation/YYYY-MM-DD/<image_id>[-复测序号]/
  case.json          URL、环境、画布、基准类型与状态
  plugin.json        插件真实复制结果，保持原文
  render.html        从 JSON 生成的独立页面
  results.html       按需生成/刷新的只读结果快照（非证据，非比较工具）
  report.md          证据、差异归因、限制与结论
  issues.md          缺陷与优化建议
  actual/            全画布对比组
    01-reference.png 设计原图
    02-actual.png    HTML 画布截图
    03-t0.diff.png   容差0差异
    03-t0.overlay.png 50%叠加
    03-t0.metrics.json 容差0指标
    05-t4.diff.png   容差4差异（独立新前缀）
    05-t4.overlay.png 容差4叠加
    05-t4.metrics.json 容差4指标
    04-t8.diff.png   用户指定时才生成的容差8差异
    04-t8.metrics.json 用户指定时才生成的容差8指标
    geometry.json / official-geometry.json / geometry-diff.json
    node-map.json / node-map-evidence.md / render-check.json
  actual-title/      按需局部对比组，其他区域用 actual-<区域名>/
    01-reference.png / 02-actual.png
    03-t0.diff.png / 03-t0.overlay.png / 03-t0.metrics.json
  evidence/          采集、环境与工具原始证据
    detail.json / dds.json / acquisition-<ID>.json
    acquisition-receipt.json / acquisition-log.jsonl / reference-source.json
    environment.json / extension-resources.json / render-info.json
  diagnostics/       仅失败时创建，保留必要诊断证据
```

图片按文件名排序即“参考→实际→差异→叠加”，不在根目录混放全图和局部图。只有实际取得的数据才创建相应分组；DDS 两组对比可分别建 `dds-vs-design/`、`actual-vs-dds/`，每组同样采用 01/02/03 命名，组内两张输入图的必要副本用于连续翻图。

init 仅创建 case/report/issues，render 生成 render.html 和 evidence/render-info.json；不预建 assets 等空目录。尺寸检查仍执行，但结果写进 case/report 或现有指标，不单存 *-info.json；控制台无错误写进 report，不留空结果文本。多容差对同一图片对的 overlay 与容差无关，核验 SHA256 一致后只保留 03-t0.overlay.png，后续指标独立保留。采集原文、指标、映射和已引用失败诊断不是垃圾文件，不自动删除。用户明确授权整理历史案例时，移动不重算证据，更新 case/report/issues 链接，并记录旧→新路径及哈希；原始指标里的生成时路径不伪装成新采集路径。

同日同稿重新初始化不会覆盖原案例。日期目录默认被 Git 忽略，避免提交设计数据、图片及敏感内容；仅在确认授权、去除敏感信息后选择性归档，不提交 Cookie 或鉴权链接。

## 对比与取证方法

- 三方对比：有 DDS 截图时，分别比较 `actual vs design`、`dds vs design`、`actual vs dds`，独立保存各组指标和差异图。设计原图是主要目标，DDS 只辅助区分上游问题和转换差异。
- 差异定位：`metrics.json` 的 `diffBounds` 是超容差像素的最小包围框（截图像素坐标，无差异为 null）。局部对比须双方使用相同裁切区域，并保留全图结果。
- 几何证据：浏览器执行 `window.validation.measure()`，返回 JSON 路径、实际 rect、文本和字体样式，可存为 `actual/geometry.json`。该方法只读，不纠正布局；与官方 DOM 比较时必须明确节点对应关系，不能按索引或重复 ID 强配。
- 真实采集：在用户允许覆盖剪贴板时可用唯一哨兵确认插件复制确实发生；每次重采保留原 JSON 和摘要。离线变体实验不等于真实扩展验证。
- 独立复测：修复前后统一基准、视口/DPR、字体与容差，记录字段变化、像素差百分点（pp）及局部退化，不直接相信修复会话的结论。

所有工具均在本仓库内，运行不依赖外部验证目录。禁止省略 `fontSize: 0`、额外固定 body 尺寸/隐藏溢出、按树序强配官方几何、修改官方 DOM 截图或自动修复布局；不同渲染规则、容差或 alpha 合成口径的指标不能直接横向比较。

## 验收规则（2026-10-20）

当前规则版本：`2026-10-21.1`。本节是唯一权威口径；其它流程和 skill 引用本节，不复制完整规则。T4 为主要像素条件，数值筛选与人工验收分开，不追溯改写历史证据或状态。

优先级：**本轮用户明确约定 > 本仓库生效默认规则**。本仓库验证无需每次重新询问阈值；明确覆盖须记录范围、数值、依据及与默认规则的差别，不暗中降低证据要求。

**本仓库长期有效的人工复核覆盖约定（用户 2026-12-07 明确要求，后续验证同样适用，除非用户撤销）：忽略所有由文字字体、字重导致的差异。** 范围限于纯字形轮廓、字重粗细、字宽与抗锯齿差异，它们不作为缺陷、不计入判级；文字内容缺失或多余、位置错位、换行位置不同、截断/遮挡、颜色错误不在豁免范围内。被豁免的差异仍须在报告中披露，不代表已修复；新案例在 case.json 的 `validationOverrides` 中引用本条。其它项目未确认适用范围时只报告事实，不继承历史阈值。新案例记录 validationRuleVersion 与覆盖约定；旧案没有版本时记未记录，不猜填或自动迁移。

Web 页面必须通过真实 UI 选择 @1x（默认 PNG）并核验控件；标准验证 DPR 1、缩放 100%、CSS 画布与设计逻辑尺寸一致。高 DPR Web 对照另建案例，未经另行指定仍保持 @1x。手机依据设计逻辑尺寸、参考图像素尺寸和目标 DPR 确认 @1x/@2x/@3x，依据不明先询问，不凭页面宽度猜测。核验图片自然尺寸及未改写引用，资源不足如实披露，不手工重采样或改写 JSON；不改插件全局默认。倍率变化是独立参数实验，不归为代码修复收益。

- 固定算法白底合成后比较 RGB，不缩放对齐。T4：任一通道绝对差 >4 计为超差；全图比例 **<10%** 且 RGB MAE **≤4.0**，两者同时满足。恰好 10% 不满足，MAE 不随容差改变。4 是通道强度差（0–255），不是允许偏移 4px；几何门槛不变。
- T0 留档，不单独否决；T8 仅诊断，不能因 T4 超标升级容差判通过。T0−T4 只表示最大通道差落在 (0,4] 的像素比例，不证明它们全部无害，不把数值下降宣称为代码修复收益。不扣除背景、文字或困难区域，不称 1-mismatchRatio 为综合还原度。
- 硬门槛：ready=true、errors=[]，全部 img/背景资源成功；双方像素尺寸、区域、底色一致；核验并记录视口、DPR、缩放、字体环境，未知不得伪造。哈希一致不证明截图来源或环境合格。
- 无缺失层、多余内容、明显错位、新增重叠、溢出、错误裁剪、错误换行或截断。关键块位置原则上偏差 ≤1 CSS px、总高一致；特定已接受残差须单独引用，不推广豁免。参考图本身为空白时，不仅凭空白区认定插件缺内容或未加载。
- **必须目视参考图和实际图**的全图及关键区域，并结合差异图/叠加图记录检查范围；只看实际图、低比例或 diffBounds 不能证明内容一致。未完成双方目视或必要环境/来源核验时，记录缺项为 pending/blocked，不能靠“已披露限制”判 passed。
- 独立复核文字内容/换行、按钮、二维码、Logo、照片清晰度及边框、阴影、圆角、遮罩、溢出绘制和层叠覆盖。全图或局部比例达标也不能证明内容完整；多余文字、少量有效像素被裁或阴影缺失不能被低比例掩盖。局部双方同坐标裁切，保留区域和容差，不能替代全图，也不直接套用全图 10% 线宣称局部无缺陷。
- 图片清晰度下降、照片差异、明显色偏不能一律归为背景微色差或字体抗锯齿。明显色偏须单列同坐标采样、相关 JSON 颜色与环境证据；JSON 字面值正确也不保证截图颜色正确，原因未隔离写待归因，不自动认定插件缺陷或豁免。已接受的纯字形、字重、抗锯齿限制仍披露，不豁免内容、尺寸、换行、布局及其它外观缺陷。
- 判级按下方有序决策表执行，不让“数值超标/P2 → reviewed”覆盖已经确认的硬失败。归因未知不等于差异不存在；优先级与确认程度分开，P1/P2 指本案例适用问题，不将无关的全仓库优化项算作本稿缺陷。环境原因不能把确认失败改成通过。
- report/issues/case 必须反映同一轮结论；issues 仍为“待评估”模板时不判 passed。复核旧 passed 发现问题时独立追加复核记录、关联原案例，不自动改写旧 case/证据；修复后另建真实重采案例，未复测不标 resolved。
- 批次将数值达标数与人工验收状态分开统计，同时列出候选、已比较、pending/blocked 和未尝试数；局部/诊断组、多容差和同稿重复版本不充作独立设计，部分完成不称全量通过。不跨倍率、DPR、字体、浏览器/色彩环境直接解释代码收益。
- 工具只展示证据，不自动判通过，不解析 issue 文本自动判级，不修改历史状态。规则版本缺失/不一致，或记录为 passed 但人工清单未完成时，只给只读警告，不擅自升级/降级历史状态。清单形态完整也不证明证据真实或无缺陷。

### 人工判级顺序

**先匹配即停止**，每次记录首个命中条件及证据；数值与 issue 优先级不能推翻更早命中的硬失败或证据不足。

| 顺序 | 条件 | 人工状态 |
| --- | --- | --- |
| 1 | 已有有效证据确认内容、缺失层、布局、错误裁剪等本案例硬门槛失败（包括 P1 实质失败） | failed，即使数值达标或同时有 P2 |
| 2 | 未命中1，但缺主比较、必要来源/环境证据、双方目视或其它必要检查 | pending（未到阶段/未完成）或 blocked（已尝试但受阻）；有效截图尚无法取得也属此项 |
| 3 | 未命中1/2，主比较及必要检查完成，但数值未达标或有本案例适用的未解决 P1/P2 | reviewed；未解决 P2 最高 reviewed，不能用数值兜底 P1，也不能把尚未证实的风险直接当已确认硬失败 |
| 4 | 未命中1/2/3，T4/MAE 达标、全部硬门槛及双方目视完成、无未解决 P1/P2，issue 文档已评估 | passed，仅人工判定；accepted 仍需披露 |

`accepted` 是 issue 标签，表示用户明确接受的**特定残余风险或限制**，不限字体，不是状态，不代表修复或自动通过。必须记录接受依据、案例/区域、参数环境及豁免范围；既有字体通用授权仍按一次有界检查执行。不得扩展至新缺陷、扣除像素、放宽数值阈值或自动改变历史 case 状态。没有明确授权保持 open，可加 investigating 标签。仅明确决定不再处理时才能以 not_planned 关闭并加 accepted 标签；不记为修复完成。

### 必要证据与复核记录

新案例 init 记录 validationRuleVersion 和 case.review，并在 report 中附 [人工复核模板](review-template.md)。review 的 referenceViewed、actualViewed、environmentVerified、hardGatesVerified、issuesReviewed 只按实际核验填写；regions 列全图及关键区域。null=未记录，false=已确认不满足/未完成；issuesReviewed 不表示无 P1/P2。

- 必要环境核验包括来源/身份、访问协议、尺寸/区域、视口、DPR、浏览器原生缩放及 img/背景加载。visualScale=1、fonts loaded 或文件哈希不能替代相应证据。
- 默认 headless 入口现已在截图前后采集 `Page.getLayoutMetrics`，依据 `cssVisualViewport.zoom=1` 及独立的 scale/视口/坐标门禁核验原生缩放；成功回执含 `browserZoomVerified=true` 和 `zoomVerification.before/after` 原始证据，可引用完成 browserZoom 子项，无需再人工证明同一进程的缩放。流程、首稿预检与失败处理见 [execution.md](execution.md#原生缩放取证与批次首稿预检)。其它环境或旧回执仍按实际证据记录，不能由 visualScale/DPR 单独推断。原生缩放不能核验时记录缺项，不判 passed。已完成一次有界检查但无法取得实际 glyph 的已授权纯字体限制可引用 accepted 继续，不因此跳过内容、换行、行高和尺寸检查。
- 关键块 ≤1 CSS px 须列对应节点/设计区域、参考坐标来源、DPR 换算及测量/同坐标采样依据。官方 DOM 几何按需，但缺可靠基准时不能只凭目视声称满足精确位置门槛；必要项无法核验进入决策表2，不为消除阻塞猜测节点对应。

### 独立真实复测与交接

冻结设计身份、版本、URL、安全来源、范围、规则版本与实际环境；每稿新建案例、真实复制、固定渲染/测量/截图及 T0/T4 对比。修复收益需相同参考、区域、倍率/格式、字体、DPR 和色彩环境，参数变化另建对照。

交接必须明确是续跑未完成项，还是独立会话重新覆盖全量；用户要求后者时不能静默复用先前子集。模型/窗口有指定则核验实际值并记录，无法确认先请求配合；未指定不强制历史任务中的本机路径或模型。共享剪贴板只由一个会话串行操作。每稿落盘，部分完成列断点与剩余数量，不把启动文件或旧会话状态当完成证据。历史 docs 方案及日期目录为本地归档，不是执行所必需的规范依赖。

## Issue 记录

对比后将有证据的缺陷和优化空间写入案例目录的 `issues.md`，按 [issue-template.md](issue-template.md) 记录复现、节点路径、预期/实际、影响、归因、优先级、建议与验收方法，并从 `report.md` 链接。事实与原因假设分开，避免将字体、资源或渲染器问题误判为插件缺陷。

issue 状态仅使用 `open / closed`，按 [issue 模板](issue-template.md) 记录关闭原因和可选标签。同一根因跨次验证关联历史 issue，不重复计数；修复及适用复测通过后才能以 completed 关闭。重复或明确接受不再处理的问题以 not_planned 关闭，分别加 duplicate / accepted 标签并记录依据，不代表修复。未完成对比保持“待评估”，无发现时说明检查范围。默认只读记录，不修改代码；使用 loop-validate-lanhu-json 时按 [loop.md](loop.md) 修复可归因的转换缺陷。也不自动向外部平台提交或上传私有设计。

## 修复循环（loop-validate-lanhu-json）

`validate-lanhu-json` 保持只读；`loop-validate-lanhu-json` 复用同一验证流程并进入循环：发现问题后确认归因，按 [loop.md](loop.md) 建立 `validation/YYYY-MM-DD/loop-<UUID>/loop.md` 账本，按“基线 → 最小通用修复 → 测试/回归/影响面 diff → 新案例复测 → 独立复核 → 判定”迭代。只改转换源码及必要测试（规则文本变更需另行请示），不改固定工具、容差、验收规则、私有证据或历史案例；triage 与改动文件门禁用 `pnpm validate:loop freeze/check`，`check` 失败即停止；每轮新建案例，最终以同一基准/环境复测并通过 `pnpm check`/回归后才可把 issue 记 `closed/completed`。默认每 issue 最多 3 轮，无改善或新回归即停止并保留证据。不能处理、不值得修复或不建议修复的 issue 可按 [loop.md](loop.md) §3.1 排除（`not_planned`；`accepted` 需用户授权），单列不计入 fixed，不阻塞其它 issue。只有用户明确禁止循环时，才退回只读并只给出修复建议。

## 验证约束

- 输入只接受插件输出的 block/text/image 节点、page 根节点或这些根节点组成的数组；page 不得嵌套为子节点。渲染器不接受原始 schema；真实扩展验收不重新调用解析器替代插件复制结果。[缓存回归模式](cache.md) 可用固定脚本先生成节点 JSON，但必须标记离线来源，不计为真实复制。page 与 block 均机械映射为 div，保留原层级和结构路径（根为 `0`、子节点为 `0/0` 等），不新增包裹层或默认样式。
- **只运行固定脚本生成 HTML，不允许 AI 手写页面或调用设计/布局优化类 skill。** 浏览器工具仅用于采集和取证，不修改 DOM/CSS 改善结果。
- JSON 是唯一布局来源，保留层级、顺序、显式样式和零值；不根据设计图、官方 DOM 或 bounds 补齐布局，不修复重叠、溢出、间距、换行或图片适配。text 映射为 span，但不覆盖显式 display；`fontSize: 0` 原样应用为 `0px`，不采用主 README 所述的可选下游字号省略适配。
- 只做必要的格式映射（类型到标签、camelCase 属性名转换、数值长度补 px）和安全净化。布局错误只记录，未经用户明确授权不修改 JSON、HTML、渲染器或插件。
- 文本 HTML 仅保留常用格式标签与 style，其他标签/属性删除，页面 CSP 禁止文本脚本执行。仅打开可信设计数据；此工具不是通用 HTML 安全净化库。资源可使用远程 URL，但复现可能受有效期/网络限制；需要本地化时保留原 JSON，另外保存衍生 JSON 与 URL 映射。
- `window.validation.ready` 表示字体加载任务和图片加载任务结束，不保证成功；须同时检查 `window.validation.errors`、网络和实际字体。CSP 不允许脚本联网，图片与字体仍可请求外部资源。
- 不注入字体、reset、框架或业务 CSS，不向 JSON 节点补默认样式；缺少属性交给浏览器默认行为。外层 html/body 仅固定零 margin/padding 和白底，main 不施加布局样式。记录字体缺失及渲染器限制，不能归咎于插件；获用户明确授权的字体环境对照另存案例，不覆盖基线。
- 原图与实际截图须使用相同区域、尺寸、DPR 和背景。不得缩放补齐，也不能把 DDS 截图等同于设计原图。
- 固定像素脚本读取组内两个 PNG，每次只比较指定容差并要求非空 -Out；workflow 编排 T0/T4。白底合成后比较 RGB，报告任一通道超差的像素比例和 RGB MAE（0–255）。容差 8 对照仅由用户按需指定，独立保存为 `04-t8.*`，不混报。指标不是综合还原度，需结合布局、文字和装饰的目视检查。
- 未取得输入/原图、无法取得有效截图时标记 pending/blocked；判级及阈值适用范围按「验收规则」执行，不继承其它项目或旧报告的过期口径。
- 每个阻塞项必须包含可复核理由，按下列格式填写到 `report.md`；未知或未尝试须明确写明，已确认事实与推测分开。遵守既有重试预算，不为填写字段额外试探，也不把单案例限制直接推广为永久阻塞。

### 报告阻塞项填写格式

每个阻塞项单独填写；无阻塞时写“无”。此格式是报告的文档契约，不改变 init 生成器。

```markdown
### <阻塞项名称与受影响阶段>

- 尝试的操作：
- 实际读到的数值及证据路径：（无法读取时写未知及原因）
- 为何不可行：（已确认事实；推测另列）
- 能否通过用户配合解除及所需配合：（是 / 否 / 未知，并说明依据）
- 是否已尝试一次及重试情况：（未尝试 / 已尝试一次 / 已针对性重试一次；未尝试说明原因）
```
