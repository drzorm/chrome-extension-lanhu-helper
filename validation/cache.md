# 原始数据缓存与离线回归

定稿设计默认优先复用 `validation/.cache/` 中**已确认版本**的原始输入，不必每轮打开蓝湖、复制 JSON、下载原图或重截官方 DDS。此目录被 Git 忽略；不要上传私有设计、凭据或带鉴权参数的链接。

这是一条独立的 **raw-cache-regression（转换器回归）** 路径，不冒充 `real-plugin-copy`（扩展端到端验收）。现有机械渲染、截图、测量、像素算法及人工验收规则不变。只在首次建缓存、设计版本更新、修改扩展数据链路或需要发布冒烟时访问真实蓝湖。

## 缓存未命中的默认闭环（用户约定）

每稿先运行 `pnpm validate:cache list '<设计URL>'`，确认目标身份与版本；命中后 `inspect` 核验并复用，不为普通回归重复打开蓝湖。查询统一扫描新旧正式目录，不再按团队目录过滤：`exact` 为团队一致，`team-unconfirmed` 为至少一侧缺团队，`team-conflict` 为已知团队冲突。待确认候选不能当作缓存不存在；核验来源后显式传 `--confirm-team <teamId>` 才能生成，确认会记入案例回执但不改旧清单。团队冲突始终拒绝，不能用确认参数覆盖。

目标版本无可用快照（缺失、损坏或缺必要原始文件）时，默认执行：

1. 通过已授权 Chrome DevTools MCP 打开目标详情及代码/DDS，按下节取得真实原始 schema、当前版本图层 JSON 和设计导出 PNG，保留身份/版本与来源证据。
2. 创建来源清单，执行 `pnpm validate:cache store '<来源清单>'`；对返回的精确目录执行 `pnpm validate:cache inspect '<缓存目录>'`。只有两步成功，才算完成正式入库。
3. 记录缓存目录、快照 ID、实际采集时间和来源证据引用；本轮普通回归继续用 `validate:prepare`，后续相同版本直接复用。仅有日期案例、插件 JSON、截图或暂存文件不算缓存完成。

真实扩展验收仍须真实复制；若缺原始缓存，在同次浏览器采集中一并补建，不用离线生成替代真实复制。未知版本先核实，不默选其它版本或覆盖历史快照。连接、权限、采集或入库失败时保留进度并记录阻塞，不声称缓存就绪、不绕过授权或反复重采；本地工具/渲染失败也不能直接当作缓存失效。此为 agent 执行流程，不表示 `list`、`prepare` 或 `generate` CLI 会自动启动浏览器。

## 1. 首次取得输入

通过已授权 MCP 正常打开设计详情及代码/DDS，核验团队、项目、image ID、DDS version 和原始画板身份。仅查看当前设计正常 UI 请求对应的响应，不猜 API、不扫描全量网络、不读取 Cookie/令牌、不读取扩展内部对象。

只需保存：

- DDS 当前版本的原始 `schema.json`。
- 详情页 `/api/project/image?...` 响应中当前版本 `json_url` 指向的**原始图层 JSON**（含 `info`、画板身份、切图和布局信息）。不是 API 响应外壳，也不是归一化后的图片映射；只缓存 schema 会丢失图片倍率和矢量还原输入。
- 当前版本设计导出 PNG；不是项目缩略图。
- 可选：已经核验的官方纯画布 DDS PNG 及其真实采集环境。DDS 只作次级基准，不替代原图。
- 可选：矢量核验使用的原始 SVG 等资源，列入 `assets`。Node 可复用现有 SVG 核验逻辑；遗漏项生成时记录在 `verification.missingAssets`，不偷偷联网补齐。

**降低 token 的关键**：优先将网络响应直接保存到文件，或只提取当前版本的无鉴权资源 URL 交给下载脚本；不要将完整 schema、图层 JSON、Base64 图片送进模型上下文，也不要让模型手写插件 JSON。MCP 只输出身份/路径/尺寸/计数等短摘要。需要登录鉴权的响应通过已授权浏览器取得；下载 CLI 不接受凭据。首次身份采集证据保留在对应日期案例，缓存的 observedAt 和版本须来自真实核验。

在本地创建来源清单，例如 `validation/.cache/sources/design.json`（清单及相对文件路径均可含中文）：

```json
{
  "schemaVersion": 1,
  "designUrl": "https://lanhuapp.com/web/#/item/project/detailDetach?tid=TEAM&pid=PROJECT&image_id=IMAGE",
  "versionId": "实际DDS版本ID",
  "observedAt": "实际采集时间ISO8601",
  "schema": { "file": "schema.json" },
  "imageData": { "file": "image-data.json" },
  "reference": { "file": "reference.png" }
}
```

示例中的中文身份/时间是说明，必须替换为真实值。来源清单的 `designUrl` 仅保留工具允许的设计身份参数；完整实际页面 URL（含 DDS 跳转等参数）另存采集证据，不直接用于缓存清单。每个来源只指定 `file` 或 `url`；`file` 可加 `originUrl` 记录原始地址，仅作来源证据，不会触发下载。

缓存可用性以本机 `list` / `inspect` 的实际结果为准；被忽略的本地归档不随仓库分发，不承诺固定数量或覆盖全部 targets。新快照统一按 `snapshots/project/image/version` 分层，团队仅作为清单中的身份元数据（缺失仍记 `no-team`，不猜测）；旧团队目录仍可读取，每版可有多个不可覆盖快照。缓存记录的是**采集时观察到的版本**；复现历史结果须核对原案例版本，不能假设本机缓存等同旧版本。DDS 基准为可选输入，是否存在也须实际检查。`file` 相对清单目录解析；`url` 只允许无查询/鉴权参数的 HTTPS 蓝湖子域资源及已知 schema OSS 主机，不跟随重定向，不传凭据。其它有权来源先保存为本地文件。schema 必须提供 `layerId`；imageData 提供画板 ID 时须与其一致，未提供时记录 `identityProof` 缺项，不当作已完成身份验证。画板 ID 一致也不证明 project/image/version 绑定，首次仍须人工核验。

可选字段：

```json
{
  "ddsReference": {
    "file": "dds-reference.png",
    "environment": {
      "capturedAt": "实际时间",
      "browser": "实际浏览器版本",
      "os": "实际OS",
      "viewport": { "width": 1440, "height": 900 },
      "dpr": 1,
      "zoom": 1,
      "colorProfile": "实际核验的色彩空间",
      "crop": { "x": 0, "y": 0, "width": 1440, "height": 900 }
    }
  },
  "assets": [
    { "url": "https://实际蓝湖子域/实际SVG路径", "file": "original.svg" }
  ]
}
```

环境未知就写未知，不复制示例数字冒充实测；存储工具仅保留元数据，不能证明截图环境合格。assets 中的 URL 是核验查找键；指定 file 时从本地导入，否则直接下载该 URL。

```powershell
pnpm validate:cache store 'validation/.cache/sources/design.json'
```

输出仅含缓存目录、快照 ID 和复用标志，不输出原始数据。落盘结构：

```text
validation/.cache/snapshots/<projectId>/<imageId>/<versionId>/<snapshotSha256>/
  manifest.json       真实采集时间、声明身份、原始文件来源/字节数/SHA256
  schema.json         保留原始字节
  image-data.json     保留原始字节
  reference.png       原始设计导出
  dds-reference.png   可选，原环境基准
  assets/             可选，原始矢量核验资源
```

同一输入复用同一快照；文件/版本/元数据变化创建新快照，不覆盖旧缓存。缓存不会按时间自动刷新；快照不证明蓝湖当前版本未变。store 会读取/下载清单中的输入，日常回归不要重复 store，只运行 generate。

PNG 存储仅检查签名，不解码、转换或推算尺寸。首次仍运行固定 `validation-pixels.js -Mode info`，确认实际尺寸、导出倍率与色彩标记，记录在首次采集证据中。

## 目录统一与历史迁移

- `snapshots/`：新正式快照的唯一写入位置；`sources/<采集批次>/`：原始响应、来源清单与采集报告。新采集不再写 `.raw/`；`_cache-scan.json` 是无工具依赖的历史摘要，不再维护，可在用户授权清理时删除，无需同步更新。命中依据为固定 `list` / `inspect`。
- `list` 同时支持旧 `<teamId或no-team>/...` 和新 `snapshots/...`；`sources/`、隐藏暂存目录不参与查询。同一清单/快照的多个副本只列一项，优先返回新目录，旧路径保存在 `aliases`。不同快照不合并、不按时间自动选择。返回 `integrityChecked:false`，使用前仍必须 `inspect`。
- 查询 URL 可用 `version_id` 限定版本；未指定则列出该设计全部版本候选，不自动选最新。来源清单或案例 URL 显式版本与所选缓存冲突时拒绝；`pid/project_id`、团队别名或重复参数冲突也拒绝。
- 不直接修改旧清单或补造团队。迁移只复制正式快照中的已列文件与原清单，保留原字节、哈希和旧路径；不迁移/删除来源证据或历史案例，不重算验证结果。可逐个对已确认缓存执行：

```powershell
# 默认只读预览（同时核验源完整性），不会创建目标目录
pnpm validate:cache migrate '<旧缓存目录>'
# 确认预览后显式执行；目标冲突/损坏拒绝覆盖
pnpm validate:cache migrate '<旧缓存目录>' --apply
```

执行回执保存在 `sources/migrations/<UUID>.json`，记录旧→新路径、清单哈希与实际时间。已有相同完整副本复用；重复迁移不覆盖快照，但新增本次回执。暂不自动迁移或清理历史目录，旧报告链接继续有效。

## 首次采集的省 token 做法

1. 用已授权 MCP 打开详情页和“代码”页，`list_network_requests` 只筛 `xhr/fetch/other`，从文本里取 `schema.json` 与 `SketchJSONURL...` 的 reqid；不要打印完整请求列表或响应体。
2. `get_network_request` 传 `responseFilePath` 把响应体直接写盘，原始 schema 和图层 JSON 不进入模型上下文；模型只读 reqid、尺寸、计数。
3. 版本 ID 取详情页 DDS iframe 的 `version_id`（`scripts/validation/validation-acquire-page.js` 摘要），原图地址取同一摘要的 `reference.url`；没有 `SketchJSONURL` 请求时才回退 `/api/project/image` 响应中的 `json_url`（公开 OSS，可直接下载）。
4. 原图地址对裸下载返回 403 时（部分 `assets.lanhuapp.com/ps...` 有防盗链），用浏览器等价 `Referer: https://lanhuapp.com/web/` 请求可直接得到原始 PNG，再以 `file` + `originUrl` 导入；不要用页面里的 WebP 版本冒充原图，也不自动转换。
5. 少数设计（如大屏稿）原始数据没有画板 ID，`identityProof` 记为 `no artboard ID`；这是缺证明而非冲突，只有 ID 不一致才拒绝。
6. 每稿保存实际版本、请求定位信息、快照 ID 及来源证据引用；暂存目录不是正式快照，不依赖其存在，也不自动清理已引用证据。

## 2. 每轮从缓存重新生成 JSON

### 倍率适用性门禁

调用 prepare 前，先用固定 `validation-pixels.js -Mode info` 核验缓存原图像素尺寸，并读取 schema 根 props.style 的逻辑尺寸，核对页面类型及本轮已确认的目标 DPR/图片倍率。prepare 只按原图倍率生成输入并返回 viewport，不判断页面类型、不代表用户授权高 DPR；适用参数仍以 [权威规则](README.md#验收规则2026-10-20) 为准。

- Web 默认 @1x、DPR 1；2x/3x 缓存不得自动作为默认 Web 验收。已有明确高 DPR 对照约定时，另建关联案例并记录参数及授权来源；否则先暂停确认。
- 手机按已确认的设计逻辑尺寸、参考尺寸与目标 DPR 核验倍率；页面类型、目标 DPR 或图片倍率依据不明时先询问，不从缓存倍率自动授权高 DPR。
- 不符时不调用 prepare、不缩放原图、不修改缓存、不仅把截图 DPR 改为1配平。需要默认1x基准时取得同身份/版本的真实1x导出并按固定流程新建快照，保留旧缓存；或者经明确约定另做高 DPR 对照，不混报为默认验收。
- 已通过门禁才运行下列命令；返回的 viewport/imageScale 仍须与已确认参数一致，否则保留案例并停止。此门禁由 agent 执行，不是 CLI 新增参数或自动校验能力。

```powershell
# 查找目标设计的已缓存版本，只输出摘要；不要未经确认自动选择“最新”版本
pnpm validate:cache list '<设计详情URL>'
$cache = '<store/list 输出的精确缓存目录>'
pnpm validate:cache inspect $cache
# 若 list 标记 team-unconfirmed，先核验来源，再在下方 prepare 命令加 --confirm-team <已核验teamId>
# 先完成上文倍率适用性门禁；默认固定入口再检查尺寸/倍率并 init → generate
$prepared = node scripts/validation/validation-prepare.js $cache '<同一设计详情URL>' | ConvertFrom-Json
if ($LASTEXITCODE) { throw 'prepare failed；检查错误中的案例路径，不重新 init' }
$case = $prepared.caseDirectory
# 核对返回的 viewport/imageScale 与已确认参数一致，再截图；不自动接受高 DPR
pnpm validate run $case
```

`pnpm validate:prepare <已确认缓存目录> <设计URL> [--confirm-team <teamId>]` 复用固定像素工具 info 检查参考图；为避免 Windows 长缓存路径解码失败，先按原字节复制到短临时路径，检查后清理。读取 schema 根 props.style 的逻辑宽高，要求宽高倍率一致且为 1/2/3，显式以该倍率生成 PNG 输入；不缩放图片、不补布局，也不证明真实 UI 参数或色彩环境。身份、完整性、尺寸或工具检查失败时不创建案例。新案例内不预建 evidence/actual，也不把 generate 的标准输出重定向到尚未生成的证据目录；准备回执在生成成功后写入 evidence/prepare.json。该入口只准备输入，不自动截图、比较或判级。

失败后先对错误中保留的路径运行 `pnpm validate status '<案例目录>'`，核验原始失败原因及文件。只有仍符合 generate 全新 pending 契约的案例才可显式 `pnpm validate:prepare <缓存目录> <URL> --case '<案例目录>'` 续试；工具不会扫描旧案或失败后再次 init。已有输入/证据时保留原案；确需新环境、新参数或独立复测时再 init 新案并在批次进度关联原因。`-2` 是防覆盖序号，不是普通失败重试的默认方式；不删除历史证据来迎合入口。

有明确实验参数（倍率与原图不同、其它格式或含 ID）时仍可手动 init 后执行 `pnpm validate:cache generate <缓存目录> <全新案例目录> --scale 1|2|3 [--format png|jpg|webp|svg] [--include-node-ids] [--confirm-team <teamId>]`；先确认并记录参数，不依赖默认倍率。需要外部日志时先接入变量、检查退出码，成功后再保存到已生成的 evidence/，不要预建目录或使用生成前的文件重定向。

generate 不联网、不读剪贴板、不读取扩展对象：

1. 检查原始文件哈希、画板身份及案例团队/项目/image 绑定。
2. 使用**当前工作区代码** `buildLayerDataIndex` → `verifySolidShapeGroups`（仅缓存资源）→ `normalizeImageData` → `buildTreeData` → `stringifyNodeForCopy`，不复用旧转换结果或旧派生索引。复制选项固定 `includeBounds: true`，使既有离线复制快照与本轮生成的字节可比；它不改变渲染，渲染器仍不得应用 bounds。
3. 将当前转换输出写为案例 `plugin.json`（名称兼容既有固定渲染器，**来源不是插件本轮复制**）。记录转换器/脚本 SHA256、Node 环境、图片参数、输入清单哈希及限制。
4. 复制缓存原图为 `actual/01-reference.png`；不用硬链接，避免相互修改。可选 DDS 保存为 `evidence/cached-dds-reference.png`，附原环境，不冒充本轮截图或自动加入比较。
5. 标记 `case.sourceKind: raw-cache-regression`，状态保持 pending；workflow/status/results 显示离线来源警告。只接受全新 pending 案例，拒绝覆盖输入、参考图或渲染证据。

后续仍通过固定渲染器生成 HTML，在已授权浏览器中检查资源/字体/环境并重新截图实际结果，再用现有 T0/T4 工具比较。**省掉的是重复输入采集，不是本轮实际渲染与验收。** 批次应分开统计离线生成数、真实复制数和主比较数，不能把缓存生成计为真实复制。

## 边界与失效策略

- 原始 schema + 图层数据可长期固定，转换器代码每轮重新运行；旧 plugin.json、旧实际截图和旧指标不能复用来证明新代码正确。修复前后使用同一缓存快照、图片参数和渲染环境比较。
- Node 没有浏览器 `createImageBitmap` / `OffscreenCanvas` 位图核验能力，相关转换保守回退；SVG 核验只读取 assets。回执固定披露这一差异，不把离线输出无条件称为与面板复制字节一致，也不缓存旧的 verified 派生索引遮蔽转换器更新。
- 生成 JSON 完全离线，但 JSON 中的远程图片 URL 原样保留，**当前并非整页资源全离线化**。渲染仍须检查图片加载；需要完全断网渲染时另行实现有映射、有证据的资源本地化，不改原始输入。
- DDS 版本不变不保证官方运行时代码、字体、截图环境不变。缓存 DDS 只证明当时官方效果；官方环境变化、色彩/DPR/字体/裁切不一致或用户要求验证当前 DDS 时，重新采集次级基准。工具不自动判定旧 DDS 与当前环境可比。
- 设计已更新、身份/版本未确认、缓存损坏或缺少必要原始数据时，停止该稿离线回归，正常采集新快照；不猜测、不用尺寸相同替代身份，不覆盖旧证据。
- 修改后台监听/身份切换、面板设置、扩展加载或剪贴板逻辑，以及发布验收，仍按原真实复制链路做代表性冒烟；离线回归不能覆盖这些链路，也不能单独将端到端 issue 标 resolved。
