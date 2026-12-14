# 固定快速采集流程

本流程只编排采集，不改变插件、JSON、布局、渲染器或比较算法。蓝湖页面/扩展采集始终使用已授权 Chrome DevTools MCP；不能连接时停止等待用户，不读取远程调试端口作为回退。本地固定 render.html 默认通过 `pnpm validate:screenshot` 隔离 headless 截图，具体参数、约束及只读 subagent 复核见 [execution.md](execution.md)：只连接工具新启动的临时Chrome，不连接用户浏览器，不替代或绕过蓝湖MCP采集。

只读查询或五工具验收见 [WebMCP 冒烟](chrome-smoke.md#webmcp-只读冒烟)。它不读取剪贴板，不是下文 `prepare/capture` 的输入或失败回退。

## 定稿缓存入口

定稿设计优先按 [cache.md](cache.md) 查找并确认目标版本的 `validation/.cache/` 快照。缓存回归使用固定 generate 生成新案例输入、复制已归档基准，跳过下文每稿新开蓝湖/真实点击/capture/reference 步骤，不重复下载或采集官方 DDS。输出必须标记 raw-cache-regression，真实复制计数不包含离线生成；本轮实际渲染、截图、色彩/环境预检和固定比较仍执行。需要首次缓存、版本更新或真实扩展验收时，才进入以下真实采集流程。

## 每轮一次预检

1. 完整读取 SKILL.md / validation/README.md，检查历史同根因 issue。
2. 记录 git HEAD、工作区改动、浏览器/OS、扩展加载状态及文件摘要；扩展未变化时不逐设计重复全量校验。真实扩展须先 `pnpm build` 或 `pnpm build:dev`，再加载对应 `dist/chrome-extension-lanhu-helper/` 或 `dist/chrome-extension-lanhu-helper-dev/`，记录实际加载路径，不加载仓库根目录的 Manifest 模板。
3. 核对本轮固定生成器的输入契约及历史工具阻塞，不将历史状态当作当前结论。当前生成器支持真实 `page` 根并机械映射为 div（不补样式或层级），拒绝嵌套 page 与原始 schema。采集成功不代表生成器支持该输入；发现共性阻塞时明确告知，不反复排查同一错误或改写类型绕过。用户仍要求完成各目标输入采集时可继续，受阻阶段分别标 blocked，不据此判定其他阶段失败。
4. 多目标的 JSON 采集串行，禁止并行操作共享剪贴板。请用户在短暂复制窗口内避免其他剪贴板写入。仅明确授权后才使用哨兵。
5. 执行 [截图色彩空间预检](README.md#截图色彩空间预检2026-10-23)：优先使用实际生效的sRGB截图环境，首稿做纯色控制点核验，每张PNG检查色彩标记。显示器ICC截图不能直接与sRGB原图按原始RGB比较；固定工具当前不会自动统一ICC，无法确认时停止颜色验收，不把截图链路问题报成插件背景色缺陷。

### 剪贴板哨兵授权

默认 prepare 只记录复制前哈希，不覆盖剪贴板。只有用户明确授权本轮或指定批次覆盖当前剪贴板时，才允许使用 `--allow-clipboard-overwrite` 写入唯一哨兵；在本轮报告记录授权来源、范围及适用重试。不得继承旧批次授权，用户撤销后立即停止使用。

仍须真实点击根复制并立即 capture，确认哨兵被合法插件节点 JSON 替换；不放宽来源、身份、变化校验或重试预算。已耗尽预算的案例保留 blocked 证据，恢复时通过固定 init 新建复测案例，不覆盖旧输入或失败证据。

## 每设计固定步骤（最多正常一次 + 针对性重试一次）

### 1. 新案例、新标签页

运行 `node scripts/validation/validate-json.js init '<用户指定URL>'`，使用返回的新目录。每设计新建标签页打开用户原始 URL，避免只切 hash 后复用旧 SPA 状态。记录实际 pageId。

不要搜索官方压缩 JS，不遍历全部网络，不重复截图找入口。已知入口固定为详情页“代码”标签。身份不匹配时最多整页 reload 一次，仍不匹配则 blocked。

### 2. 打开 DDS 并取得两份简短摘要

登录提示处理（用户2026-10-21明确授权）：详情页出现“由于打开过分享页，用户状态发生变化，为安全起见，请重新登录”时，忽略该提示本身，不仅凭此文案判定登录阻塞；继续通过正常 UI 进入代码/DDS，并按下述固定摘要核验实际访问、身份与资源就绪。该授权不豁免身份/版本检查；若实际跳转登录、访问被拒或必要数据无法取得，仍记录事实并请求用户配合，不绕过认证。

用新快照的 UID 点击“代码”，等待对应 DDS iframe 和结构面板。定位用快照按下文“输出与诊断预算”处理。

MCP `evaluate_script` 使用：

- `sourcePath`: 仓库绝对路径 `scripts/validation/validation-acquire-page.js`
- `format`: `"function"`
- `waitForStableDom`: `false`
- 详情页：不传 args，返回值保存为 `<案例>/evidence/detail.json`。
- DDS：`args: ["当前快照中 DDS iframe 内元素的 uid"]`（传内部元素，不是外层 iframe 元素），返回值保存为 `<案例>/evidence/dds.json`。直接在 DDS 顶层页执行时不传 args。
- 保存返回的快照对象，不保存 MCP 外层包装。

摘要只读公开 DOM，不读扩展对象、Cookie、令牌或 localStorage。扩展 UI 只从当前文档 含 `[data-lanhu-overlays]` 阴影节点的 `lanhu-helper` 的 open ShadowRoot 读取（验证使用开发包；正式包为 closed，不能用同一查询），面板与 Toast 不在 Light DOM 搜索；蓝湖根节点、原图、iframe 和页面图片仍从 document 读取。宿主/root 缺失时报告面板不可用，不回退到页面同名元素。包含目标 image/project、实际 iframe version、原图 URL/自然尺寸、面板参数、根尺寸、图片失败数等。

DDS 检查最多等待 10 秒、每 500ms 取样，连续三次稳定才返回 `domReady:true`。这仅证明 DOM 稳定，不证明后台 imageData 完整，也不保证图像成功加载；lazy 面板缩略图不纳入等待。看见缺图/缺矢量警示必须披露。当前插件若未暴露相关 DOM 状态，`imageDataVerified:false`；无法取得的未改写引用数等字段应写“未知”，不能猜测为零。

详情页摘要必须在 iframe 已挂载后采集，其 `frameVersions` 与 DDS `versionId` 必须对应；尺寸相同不能替代身份核验。若新标签页后确需从详情页进入独立 DDS 页，同一标签导航以保留插件 tab 缓存，导航前先保存详情页摘要。

### 3. 参数与人工核验

按 [权威规则的倍率与环境约定](README.md#验收规则2026-10-20) 通过真实 UI 核验图片倍率/格式，记录参考像素尺寸、CSS 画布、DPR、原生缩放、自然尺寸及未改写引用。参数变化另建对照；不复制完整规则或沿用旧任务的环境猜测。

确认原图是当前版本的完整设计导出，不是导航截图或缩略图。宽/高导出倍率必须一致；最终尺寸由固定 `validation-pixels.js -Mode info` 核验，不用 API 尺寸 ×4 或整数取整推算。

### 4. 准备、真实点击、立即落盘

```powershell
$case = '<init 返回目录>'
# 返回 evidence/acquisition-<唯一ID>.json 路径；默认只记录复制前哈希，不改剪贴板
node scripts/validation/validation-acquire.js prepare $case "$case/evidence/detail.json" "$case/evidence/dds.json"
# 仅用户明确允许覆盖当前剪贴板时，才在 prepare 最后加 --allow-clipboard-overwrite
```

随后立即用最新快照 UID，MCP 真实点击插件根节点“复制本级及下级”。如按钮被遮挡，先通过正常 UI 打开面板/滚动，再刷新快照，不能沿用旧 UID。

**点击后下一步直接调用 capture，不插入截图、长文本报告或其他剪贴板操作**。可在一个 codemode 调用中顺序执行 `await MCP.click(...)` → `await tools.powershell({command: ...capture...})`，减少模型往返；不并行执行这两步。

```powershell
node scripts/validation/validation-acquire.js capture '<刚返回的 acquisition 文件>'
```

capture 最多轮询 10 秒；要求剪贴板哈希变化、合法插件节点树、根尺寸与 DDS 一致，成功才创建 plugin.json。保持原文（包含尾部空白）、UTF-8 字节数、字符数、SHA256，不 trim/重排 JSON，不接受原始 schema 或 targets 清单。失败不写正式输入，只记 blocked 日志。

采集工具本身无法证明点击发生，也无法排除恰好写入同尺寸节点 JSON 的外部程序，调用者仍须核验真实点击/来源。无哨兵时，若本轮复制与复制前字节完全相同，工具保守拒绝；请用户授权哨兵或协助导出，不放宽校验。

prepare 摘要和点击窗口有效期为 2 分钟；过期重新检查。一个案例最多 prepare 两次，达到上限停止请求配合。插件 JSON 一旦存在绝不覆盖；复测另行 init。

### 5. 下载原图（可在 prepare 后与 DDS 后续检查并行，但不能干扰复制窗口）

```powershell
node scripts/validation/validation-acquire.js reference '<acquisition 文件>'
node scripts/validation/validation-pixels.js -Mode info -A "$case/actual/01-reference.png"
```

只下载当前摘要提供的无鉴权参数 HTTPS 蓝湖资源，拒绝重定向和非 PNG，禁止改后缀或自动转换。其他有权来源需人工取得原图并记录来源；不收集/保存凭据。下载失败或来源类型不明时 blocked，不能把 DDS 截图当作原图。

### 6. 固定生成、file 访问与对比

- 优先完成 JSON→设计原图的主对比并保存报告；DDS像素基准默认按需（用户要求或主差异确需区分上游时），不作为主流程前置条件。身份核验所需DDS摘要仍必做。
- 固定 `validation-measure.js` 采集几何，成功返回后**立即独立落盘**，确认有效再发起单独的截图调用；禁止把测量、截图和后续步骤绑在一个可能超时的脚本中。官方配对必须明确对应表。`pnpm validate record-measure <案例> <输出文件>` 可从快照或MCP JSON包装中提取并校验，拒绝undefined、错误响应、不完整数据和覆盖；输出归 `actual/`，不生成重复包装证据。
- `node scripts/validation/validate-json.js render '<案例目录>'` 生成页面；底层和 workflow 均拒绝覆盖 HTML 或已有渲染摘要（包括残缺证据）。默认按 [execution.md](execution.md) 使用 `pnpm validate:screenshot` 通过 `file:///` 加载本地渲染页，先保存固定测量再截图；MCP 用于蓝湖采集和打开最终报告页（`results.html` / 批次 `index.html`），不再用于逐稿渲染截图。默认不运行 serve 或其他静态服务，不生成或使用 compare.html。只有用户明确要求 HTTP 环境对照时才可启动服务，file 失败不得自动回退 HTTP。
- 记录实际页面 URL/协议，检查 ready/errors/字体及 img/背景资源，取得 actual/02-actual.png。file 访问不等于资源必然加载成功。协议切换另建环境对照案例，不覆盖或混报已有截图、几何和指标。
- 使用固定 `validation-pixels.js` 完成actual主对比，T4<10% 且 MAE≤4 只作数值筛选，T0 留档、T8 仅诊断；只有取得可靠DDS基准才增加另外两组。JSON/几何差异继续使用 `validation-compare.js`。
- 必须目视参考图和实际图的全图及关键区域，结合差异/叠加图检查内容、布局、颜色、边框、阴影与裁剪，不以实际图单侧检查、低比例或 diffBounds 替代。局部数值达标不能豁免可见缺陷；未解决 P2 最高 reviewed，确认硬门槛失败为 failed，必要证据/检查不足 pending/blocked。同步当前轮 report/issues/case，issues 为待评估模板不判 passed；复核旧案独立追加记录，不自动改写旧状态。具体规则以 validation/README.md「验收规则」为准。
- DDS辅助截图优先通过正常官方UI完整展示纯画布，不使用深层iframe元素截图作为快速默认路径；不能中和transform、移动根节点或隐藏DOM。截图成功后必须检查内容与尺寸，混入面板/缩放污染的图只归diagnostics，不比较。
- 单次MCP超时后，已完成证据先落盘；最多一次list_pages核验。仍失败则停止浏览器操作，DDS标blocked，不拖延已完成的主结果。避免全量verbose快照和长输出留在内存；不使用Promise.race伪装取消仍运行的浏览器操作。
- 按 [人工复核模板](review-template.md) 记录 validationRuleVersion、case.review、双方检查范围及判级首个命中条件，状态按权威决策表执行。工具只对缺失版本/清单给只读警告，不解析 issue 文本自动判级，也不迁移旧案。报告只写真实指标；采集成功不等于验证通过。

## 输出与诊断预算

正常采集证据统一归 evidence/（plugin.json 保持案例根目录，原图归 actual/01-reference.png）：

- `evidence/detail.json` / `evidence/dds.json`：各一份成功的最终页面摘要（过期重采用新文件名，不覆盖已使用证据）。
- `evidence/acquisition-<ID>.json`：每次 prepare 的不可覆盖身份、参数、工具摘要及剪贴板前哈希。
- `evidence/acquisition-receipt.json`：输入原文摘要、时间和采集限制。
- `evidence/reference-source.json`：原图来源、下载摘要。
- `evidence/acquisition-log.jsonl`：追加阶段记录，区分 collected 与 validated。

init 只创建 case.json / report.md / issues.md；其余目录按需创建。默认不生成 compare.html、不预建 assets/diagnostics。全图归 actual/，局部归 actual-title/ 等区域组；每组按 01-reference.png、02-actual.png、03-t0.diff.png、03-t0.overlay.png 排序，指标同组保存。尺寸检查结果记录到 case/report 或现有指标，不单存重复 *-info.json；无错误的控制台只写报告，不保存空结果文件。采集/来源/环境/工具摘要归 evidence/。工具不自动写 passed，不编造创建时间或字体信息。

环境与耗时只记录实际取得的证据：未记录的时间写“未记录”，估算须注明依据，不能填入未来结束时间；DPR 与视口不能单独证明浏览器缩放为 100%。扩展名称/版本匹配不能证明磁盘加载路径，无法核验时保留限制或请求用户确认。缺少数据就绪信号属于可核验性限制，不能仅据 `imageDataVerified:false` 认定插件缺陷；单案例结论不得无依据推广到所有设计。报告以输入、基准、指标和阻塞摘要为主，详细证据用相对路径链接，不重复展开。

正常采集不落盘定位用快照或探索性截图。仅在失败时，将必要诊断证据保存到当前案例的 `diagnostics/`，并在日志中记录原因及路径。历史证据不自动删除或覆盖。本规则不影响规定的页面摘要、几何、画布截图和对比证据。
