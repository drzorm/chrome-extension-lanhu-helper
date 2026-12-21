# 蓝湖设计结构助手（非官方）

Chrome Manifest V3 扩展，用于查看蓝湖设计稿结构并复制节点 JSON，供用户交给 AI 辅助生成前端代码。需要 Chrome 102+。

扩展本身不调用 AI 服务、不自动上传设计数据，也不直接生成代码。向外部 AI 提交 JSON 前，请确认设计数据允许外传；生成结果仍需人工检查。

本项目是独立开发的第三方辅助工具，非蓝湖官方产品，与蓝湖不存在官方隶属或背书关系。仅处理你有权访问的设计，请遵守蓝湖服务条款及所在组织的数据保密要求。

## 文档导航

- [安装与使用](#安装与使用)
- [隐私政策](PRIVACY.md) · [Chrome Web Store 发布指南](STORE_LISTING.md)
- [复制 JSON 约定](#复制-json-约定) · [转换细则](CONVERSION_RULES.md)
- [状态与限制](#状态与限制) · [故障排除](#故障排除)
- [代码结构](#代码结构) · [开发与验证](#开发与验证)
- [开源协议](#开源协议)

## 功能

- 自动获取 schema，在可拖动面板中展示结构树，支持折叠、选中和页面双向定位。标注页和代码页都可使用；标注页不再要求先切换到“代码”，但页面定位仅代码页可用。
- 面板位置按页面来源记住；收起后左下角蓝湖助手图标单击重新打开，双击复制根节点及其子树（含当前备注）；图标可拖动，关闭后回到原位，空间足够时与面板共用一个角。
- 复制节点及子树，支持备注。发布包固定不输出节点 ID；源码开发版保留“含ID”调试开关。
- 支持图片倍率（1/2/3 倍）和 PNG、JPG、WebP、SVG 格式选择。
- 优先使用可确认的完整导出切图；没有完整切图时，将可验证的简单背景、边框、渐变、阴影及组合装饰转换为 CSS 或内联 SVG。无法确认外观一致时保留图片，缩略图仍显示原图。

## 安装与使用

1. 下载发布 ZIP 并解压；源码开发先运行 `pnpm install` 和 `pnpm build`。在 `chrome://extensions/` 开启“开发者模式”。
2. 点击“加载已解压的扩展程序”，选择解压目录，或源码构建的 `dist/chrome-extension-lanhu-helper/`。仓库根 Manifest 是构建模板，不能直接加载源码目录。开发时需保留“含ID”调试控件，可运行 `pnpm build:dev` 并加载 `dist/chrome-extension-lanhu-helper-dev/`；改为 `pnpm dev` 后由脚本创建专用 Chrome 并自动重载扩展（见[开发与验证](#开发与验证)）。
3. 从蓝湖设计详情页（`https://lanhuapp.com/web/#/item/project/detailDetach?...`）打开“标注”或“代码”，等待左下角结构面板加载；标注页在详情页直接显示面板，代码页进入对应 DDS iframe（`https://dds.lanhuapp.com/...`）；不以直接 DDS 链接代替详情页完整数据链路。标注页自身不请求 schema.json；扩展会按当前图层数据的设计版本补取同一份 code schema，因此无需先点“代码”。
4. 点击节点左侧箭头折叠/展开，点击节点名称定位页面元素；点击页面元素可定位树节点。树只保留一个 Tab 停靠点：Tab 进入树后用 ↑/↓ 在行间移动，→ 展开（已展开时进入第一个子节点）、← 折叠（叶子节点上回父节点），Enter/空格 选中；折叠开关不进 Tab 序列。标注页不提供该定位（点击节点会提示切换到“代码”），结构树与复制/备注仍可用。
5. 悬停节点使用复制或备注按钮；备注弹窗按 Esc 关闭并将焦点回到该行。标题栏可调整图片参数和“含ID”调试开关（开发构建同时输出源坐标 bounds）。
6. 拖动标题栏移动面板；点击 × 关闭，左下角蓝湖助手图标单击重新打开、双击复制根节点及其子树。图标可拖动并作为位置锚点：面板展开时覆盖图标的位置，与图标共用一个角（默认向右下展开，空间不足时换向），高度限制在可用空间内并滚动，不会夹出大块空白；左右两侧都放不下面板时，面板贴边显示，动画以图标所在位置为中心，反复开合不移动图标。拖放面板后，图标落在面板最近的角；面板和图标都会被夹在当前视口内，位置按页面来源记住，下次打开或刷新沿用。
7. 核对并按需脱敏复制的 JSON，再手动粘贴至你选择的 AI 编程工具，说明目标技术栈、组件边界和布局要求，辅助生成前端代码。AI 服务的数据处理受其自身政策约束，本扩展不会自动发送数据。

## WebMCP 只读共享（实验性）

支持 `document.modelContext.registerTool` 的浏览器会在顶层标注页和独立 DDS 页加载结构树后自动注册工具。独立 DDS 页须先核实当前 `version_id` 与后台设计版本一致。嵌入的 DDS 代码页不注册，请切回标注页。

**同页脚本也能读取文案、备注和可能带访问参数的资源链接。** 收起面板不会停止共享。不允许共享时，请在打开设计前禁用扩展或 WebMCP。

测试配置：Chromium `--enable-features=WebMCP`，Chrome DevTools MCP `--categoryExperimentalWebmcp`。用 `list_webmcp_tools` 发现工具，例如调用 `execute_webmcp_tool({ pageId: 1, toolName: "lanhu_get_nodes", input: '{"target":"root"}' })`（替换实际 `pageId`）。`content[0].text` 是 JSON 字符串。

| 工具 | 参数与结果 |
| --- | --- |
| `lanhu_get_design_info` | 无参数。当前页面模式、图片设置、节点数、根和选中节点摘要。 |
| `lanhu_get_nodes` | `target` 为 `root`（默认）或 `selection`，返回单个完整子树；或传互不重复的 `nodeKeys`（1–20 个），按输入顺序返回数组。始终按发布版复制规则过滤。 |
| `lanhu_get_outline` | 从 `nodeKey`（默认根）按原序返回分层摘要；`depth` 默认 2，0 仅自身。 |
| `lanhu_search_nodes` | 可组合 `query`（文案或备注子串，不区分大小写）、`type`、`hasDescription`，用 `nodeKey` 限定子树。 |
| `lanhu_get_context` | `nodeKey` 默认当前选择，返回自身、由近到远的祖先（`depth` 默认 2）及同级其他节点摘要。 |

`nodeKey` 是临时引用，刷新结构树后须重新查询。文字和备注预览各限 160 个 UTF-16 单元。后三项支持 `offset`（默认 0）、`limit`（默认 50，最多 100），按 `nextOffset` 翻页，直至 null；上下文仅分页同级节点。深度范围 0–16。无选中节点返回 `NO_SELECTION`，无效引用返回 `UNKNOWN_NODE`，请重新查询。

## 复制 JSON 约定

本节为消费方的基本输出契约；逐字段序列化规则见 [输出契约](docs/output-contract.md)。插件的源数据证明、布局恢复及绘制转换条件集中在 [JSON 转换规则](CONVERSION_RULES.md)，验证时不得据此再次修补布局。

### 节点与标识

- 输出类型为 `page`、`block`、`text`、`image`；DDS 的 `button`、自定义或缺失类型按布局容器映射为 `block`，保留样式及有序子节点，不引入原生控件默认样式，不根据 bounds 补宽高或根据 value 猜测文本/图片。
- 默认不输出 `id`、`layerId`；开启“含ID”后递归保留已有标识。始终剔除内部 `treeKey`、`className` 和 `prompt`；手动复制按钮还递归剔除 `convertedFrom` 来源证据（内部转换树、树消息与验证回放仍保留）。
- 循环副本可能共享原始标识，消费方需结合树路径和循环上下文区分。
- 生成的无 id 装饰节点不可寻址，不参与页面与面板树的双向联动，但仍保留在节点树和复制结果中；插件不会为其伪造可与官方 DOM 对应的 id。
- 完整数值 `rowDims` 只在开发构建且开启“含ID”调试开关时输出为 `bounds: {left, top, width, height}`，是画布绝对坐标，不能直接覆盖相对布局 CSS；发布构建不输出该字段。循环副本沿用模板 bounds，不代表实际位置；不完整坐标不补齐。
- 远程图片下载建议位于复制根节点的 `_meta.instructions`；`_meta` 不应作为 DOM 属性或 CSS 渲染。

### 文本与样式

- 文本节点使用行内 `<span>`，显式输出 `display: "inline"`；保留的宽高不改变行内布局语义。文本字段按 `data.value` → `props.text` → `value` 的空值优先级选取，仅 `null`/缺失触发回退；`0`、`false` 和显式空字符串保留在 JSON 中，显示时转为字符串。
- `textFormat: "html"` 表示 `text` 已是 HTML 片段，保留 `&nbsp;`、`<br/>`，不要重复转义。不可信来源须先安全净化，插件不保证片段安全。
- 长度属性的裸数值字符串转为 Number。渲染时数值长度补 `px`（含数值 `lineHeight`），`fontWeight`、`opacity` 等无单位属性不补；已有单位、百分比和 CSS 表达式保持原样。
- **`fontSize: 0` 的 JSON/CSS 语义仍为零字号**：忠实消费及机械验证必须输出 `font-size: 0px`，不把零值视为缺失。省略零字号以继承父级是可选的下游外观适配，不是 JSON 契约；它可能改变行内间隙及多行行盒，不得将该结果作为原样还原的验证证据。示例：`{ style: { fontSize: 0 } }` → `font-size: 0px`；`{ style: {} }` → 不声明字号。
- `boxSizing` 默认为 `border-box`，不覆盖已有值。
- `convertedFrom.sourceStyle` 是归一化后的样式快照，不是上游原始样式。

## 状态与限制

- **JSON 不含画板底色，需消费方自行设定**；节点明确输出的背景样式仍须保留。透明设计导出应按相同底色进行 alpha 合成后比较，不能仅凭原始 RGB 判定背景缺失；不要据此给所有页面注入黑底。
- 后台按标签页通过 `chrome.storage.session` 缓存最近一次 schema、图片数据及矢量索引，支持 Worker 重启后补拉；关闭标签页清理缓存。浏览器重启或扩展重新加载后不保证保留。标注页切换 `image_id` 时清空旧树和复制数据，等待图片接口的 ID 与当前路由、版本与 schema 均匹配。DDS 仍按标签页取缓存，同标签切稿仍有取得旧数据的风险；复制前须人工核对当前设计，不把恢复缓存视为身份验证。
- 存储超限时降级为仅缓存 schema，仍失败则清除旧快照；不阻断当前页面推送。schema/API JSON 补拉超时为 15 秒。
- 标注页缺少 schema 时，扩展从项目图片接口取得当前图层数据对应的设计版本，并向 DDS 查询同一份 code schema 地址（与“代码”页读取的数据一致）；同一版本的并发查询合并、已取得的 schema 复用，版本或修订不存在、登录失效或网络失败时保持原行为，可切到“代码”继续。
- 标注页以项目图片接口返回的当前版本为准；查看历史版本等切换场景仍以“代码”页为准。
- 代码页不把修订接口当作硬依赖：捕获的 schema 没有版本时仍按画板根配对图片，版本查询只补充版本佐证和解析 URL。图片没有画板根、根与 schema 冲突或换稿时序缺少版本证据时，带版本的图片会暂存待配对；此时若查询失败，面板仍展示 schema（图片参数可能未生效），下一次图片/结构捕获或面板请求会重试，不会退回根猜测。
- 标注页没有与 DDS 图层对应的 DOM id，因此只在代码页提供双向定位；标注页面板只保证结构树、复制和备注。
- 面板设置（图片倍率、格式、图标位置）按页面来源使用 localStorage（标注页 `lanhuapp.com`、代码页 `dds.lanhuapp.com` 各自保存）；记住的是图标位置，面板展开时优先与图标共用一个内角，高度不超过该侧可用空间；图标拖动、面板拖放、恢复和窗口缩放都会夹紧在当前视口内（面板按自身尺寸、图标按图标尺寸）；读取失败使用默认值，写入失败只保留本页设置，不阻断初始化和参数应用。
- 同设计内切换图片参数或接收新数据会保留备注、折叠、选中和滚动状态；切换设计或刷新页面不保留。结构重排后不保证备注跟随业务对象，重绘会关闭未提交的备注弹窗。
- 重复 ID、循环共享 ID 或无原始 ID 的节点可在面板内操作，但不猜测官方 DOM 实例，不执行页面联动。
- 复杂曲线、照片、截图、无法验证的裁剪/旋转/效果继续使用图片。真实 JSON 还原验证见 [验证目录](validation/README.md)。
- 文字排版依赖本机字体；跨平台缺少原字体会改变换行位置、度量和对齐。输出将 `PingFangSC-Regular` 转换为 `PingFangSC-Medium`，并把蓝湖导出的 PostScript 风格名字改写为浏览器可匹配的家族名：`MicrosoftYaHei*` → `Microsoft Ya Hei`、`AlibabaPuHuiTi-Bold` → `Alibaba PuHuiTi`、`AlibabaPuHuiTi_2_95_ExtraBold` → `"Alibaba PuHuiTi 3.0"`、`DIN-Bold` → `DIN`、`DINPro-Medium` → `DINPro`、`FZFW-QingYinTiS-E--GB1-0` → `FZFW Qing Yin TiS E`、`AdobeHeitiStd-Regular` → `Adobe Heiti Std`。显式 `fontWeight` 始终优先：`MicrosoftYaHeiSemibold` 在源字重为 `normal` 时补 `600`，`AlibabaPuHuiTi_2_95_ExtraBold` 在源字重未声明/`normal` 时补 `800`（目标为已安装 `Alibaba PuHuiTi 3.0` ExtraBold；仅有 v2 而无 v3 的环境由平台回退）；其余原始 `fontFamily` 保留，`FontName` 等源稿占位符文名不改写并可由 `getFontRewriteStats` 统计；插件无法提供字体文件。请合法安装或加载原字体；使用回退字体后需重新检查排版。

## 故障排除

- **面板不显示或无数据**：确认页面为 `lanhuapp.com/web` 的设计详情页或 `dds.lanhuapp.com`、扩展已加载，并检查网络中的 schema.json 请求及扩展 Service Worker 日志。标注页补取失败时切到“代码”仍可用。
- **高DPR图片模糊**：DPR2/3页面优先选择@2x/@3x，保持CSS宽高不变；倍率不能提高原始低分辨率素材的真实细节，也不保证覆盖所有引用。
- **图片参数仅部分生效**：面板统计无法改写的远程图片引用数，倍率/格式不保证覆盖全部图片。若提示缺少图片倍率/矢量还原数据，请从蓝湖项目详情页打开设计并等待请求完成；直接访问 DDS 链接可能仅取得 schema。
- **复制失败**：检查剪贴板访问限制，使用 HTTPS 页面。
- **联动失败**：确认 schema 已加载且页面存在唯一对应 ID；重复 ID 和无 ID 节点不参与联动。

## 代码结构

| 文件 | 职责 |
| --- | --- |
| `manifest.json` | 扩展权限与脚本配置 |
| `src/extension/background/entry.mts` / `schema-relay.mts` / `schema-source.mts` | 请求监听、数据补拉、标注页 code schema 解析与会话缓存；矢量索引由入口注入 |
| `src/extension/content/entry.mts` / `page/host-mode.mts` / `page/annotation-panel.mts` | Content 入口、宿主/路由判定与标注页 SPA 面板生命周期；构建输出为 `content.js` |
| `src/extension/content/ui/mount.mts` / `styles/content.css` | 每文档单 ShadowRoot（开发/测试 open，正式包 closed）、构建时 CSS bundling、adoptedStyleSheets 与 UI 生命周期 |
| `src/extension/design-conversion.mts` / `src/core/conversion/` | 组合矢量匹配器、DDS 递归转换、循环展开和有序输出后处理 |
| `src/extension/vector-composition.mts` | 组合接线：绑定宿主 URL/绘制解析器与转换 resolver，按构建创建索引分析端口；索引构建只由 Background 入口导入，Content 不含转换代码 |
| `src/core/style/` | strict TS / ESM CSS 原语及 DDS 声明归一化 |
| `src/core/assets/` / `src/core/source/asset-index.mts` / `dds/image-assets.mts` | 图片 URL 参数、引用改写、分级歧义资源索引与 DDS 图片读取 |
| `src/core/conversion/bindings.mts` | 自有安全路径、严格条件与循环绑定 |
| `src/core/source/vector-groups.mts` / `vector-merge-groups.mts` | 组合绘制组与合并索引条目的源证明，保留各自门禁与短路顺序 |
| `src/core/conversion/rules/typography/gradient-text.mts` | 证据驱动的文字渐变/阴影编译与规则结果 |
| `src/core/conversion/rules/layout/border-spacing.mts` | bounds 可证的边框间距校正，保留循环范围/声明顺序 |
| `src/core/conversion/rules/paint/frame-effects.mts` | 已匹配证据的外描边文字/inset 渐变边框编译 |
| `src/core/conversion/passes/` | 字体、文字行盒、Flex 尺寸有序后处理 |
| `src/core/source/layer-index.mts` | 原始层事实、父子关系与明确的身份匹配结果 |
| `src/core/source/export-evidence.mts` / `export-groups.mts` | 完整切图、蒙版组、插画导出与空绘制的保守源证明 |
| `src/core/source/ps/text-and-stroke.mts` / `notch-card.mts` | PS 点文本、渐变描边与缺口卡片源事实 |
| `src/core/source/dds/padded-image.mts` / `curve-shapes.mts` | 留白图片框与椭圆/圆角/直角路径分类 |
| `src/core/source/paint-normalization.mts` / `cropped-axis-paint.mts` / `rounded-shape.mts` | 矩形对称/绘制归一化、裁剪渐变重投影及圆角/圆形源证明 |
| `src/core/source/source-background.mts` / `page-band.mts` | 遗漏背景和顶部绘制带的源证明，不以空隙/颜色猜布局 |
| `src/core/source/clipped-card-row.mts` / `omitted-dividers.mts` | 画板右侧裁剪卡片的横排源证据，及白底卡片遗漏细线的归属/几何证据 |
| `src/core/conversion/rules/layout/image-consumption.mts` | 图片→背景、留白图片与分隔线消费；只读已验证证据，查找/绘制编译由端口注入 |
| `src/core/conversion/rules/layout/clipped-card-row.mts` / `omitted-dividers.mts` | 上述源证据的消费端：固定槽宽/可视口与空位细线装饰，不重排布局 |
| `src/core/conversion/rules/paint/export-consumption.mts` / `source-background.mts` / `slice-proof-resolvers.mts` | 完整切图/插画/蒙版消费、背景恢复和显式端口绑定的切片证明 |
| `src/core/conversion/rules/paint/` / `rules/layout/` | 绘制/布局证明，包含切片覆盖、边框等价、文字效果、源框及顶部绘制带匹配 |
| `src/extension/content/state/tree-state.ts` | strict TS / ESM 树状态，保留同稿编辑和索引语义 |
| `src/extension/content/ui/tree-renderer.mts` / `tree-selection.mts` | 树面板增量渲染与选中 |
| `src/core/source/vector-url-keys.mts` / `vector-aliases.mts` / `src/core/assets/vector-equivalence.mts` | 矢量 URL 别名、真实绘制等价仲裁、冲突及验证后发布，不与 DDS rank 混用 |
| `src/core/output/json.mts` / `src/extension/content/platform/clipboard.mts` | JSON 序列化与独立剪贴板平台操作 |
| `src/extension/content/page/selection.mts` | 蓝湖页面选择与祖先 ID 定位 |
| `scripts/validation/` | 设计验证工具；入口及职责见 [工具目录说明](scripts/README.md) |
| `tests/helpers/` / `tests/fixtures/` / `tests/units/` | 测试辅助、公开样本与实时特征测试；实时测试存放于 `tests/units/` |

## 开发与验证

架构与数据流见 [当前架构](docs/architecture.md)，转换条件以 [CONVERSION_RULES.md](CONVERSION_RULES.md) 为准，复制输出契约见 [输出契约](docs/output-contract.md)。

在仓库根目录执行（Node.js 22.18+、pnpm；Node CLI 直接加载原生可擦除类型的 ESM `.mts`；PNG 像素验证使用跨平台纯 JS 工具）：

```powershell
pnpm check       # 生产/Core/测试 TS 检查 + Biome 与 JS/CJS 语法检查 + Node/Vitest 测试
pnpm format      # 格式化源码、TS 规则测试及相关配置
pnpm build       # 发布包，不显示 ID 调试按钮
pnpm build:dev   # 开发包，含 sourcemap 和 ID 调试按钮
pnpm dev         # 开发循环：重建开发包，自动重载扩展并刷新蓝湖标签页
```

`pnpm dev` 用**独立 profile**（默认 `%LOCALAPPDATA%\lanhu-helper-dev-profile`）启动一个带调试端口的 Chrome，并通过 CDP `Extensions.loadUnpacked` 加载 `dist/chrome-extension-lanhu-helper-dev`；修改 `src/` 后自动重建、重载扩展并刷新已打开的蓝湖标签页，无需在 `chrome://extensions` 点重载。Chrome 136+ 需要在非默认 profile 上开调试端口；品牌版 Chrome 已不再把 `--load-extension` 加载的扩展纳入扩展页管理（本机 Chrome 158 实测：代码仍会加载，但扩展页不可见、无法重载），所以这里不改动你日常使用的 Chrome 和已装的扩展。首次运行需在该专用 Chrome 中登录蓝湖（登录状态保存在该 profile）；可用 `LANHU_DEV_CHROME` / `LANHU_DEV_PROFILE` / `LANHU_DEV_PORT` 覆盖。搬动仓库目录会改变 unpacked 扩展 id，旧副本可能同时生效，此时请换一个新的 `LANHU_DEV_PROFILE`。它是开发工具，不进发布包，也不改变 `pnpm build` 的输出。

`pnpm test:browser` 运行独立异步 UI 浏览器行为测试；它不读取截图基准，也不需要预先构建 dist。该测试使用真实 Chromium DOM，可在内存中按发布参数打包 Content 入口；通过只证明合成页面行为，不代表真实设计或安装扩展的最终验收。

生产 `src/**/*.ts` / `src/**/*.mts`（含组合接线）均进入 strict 检查；根工具 JS 与测试 JS/CJS 不在此范围。

`lint` 对根目录、`scripts/`、`tests/` 的 JS/CJS 只检查语法，同时使用 Biome 检查 src、原生 TS 规则测试及相关配置；工具脚本与测试 JS/CJS 不获得语义类型检查。集成测试使用模拟 DOM/Chrome API，不能替代真实 Chrome 验收；发布前执行 [真实 Chrome 冒烟清单](validation/chrome-smoke.md)。

JSON 还原验证通过 [`validate-lanhu-json`](.agents/skills/validate-lanhu-json/SKILL.md)（只读）或 [`loop-validate-lanhu-json`](.agents/skills/loop-validate-lanhu-json/SKILL.md)（修复循环）执行，默认从 [targets.json](validation/targets.json) 挑选3个不同项目/页面类型的目标，也支持清单全量、指定目标或详情 URL。只读技能记录问题；需要发现问题后修复并复测时使用 loop 技能。清单全量不代表蓝湖项目全量；多稿冻结计划、保留阻塞目标并生成批次汇总。

```text
/skill:validate-lanhu-json
/skill:validate-lanhu-json 验证 targets.json 全部目标
/skill:validate-lanhu-json <设计详情URL>
/skill:loop-validate-lanhu-json
/skill:loop-validate-lanhu-json 修复并复测 <目标/issue>
```

- [验证入口与权威规则](validation/README.md)：固定工具机械渲染、截图、比较及人工判级；validate-lanhu-json 只读记录，loop-validate-lanhu-json 默认进入修复循环；不能处理/不值得修复/不建议修复的 issue 可排除并单列。triage 与改动文件门禁使用 `pnpm validate:loop freeze/check`。见 [loop.md](validation/loop.md)。
- [原始缓存回归](validation/cache.md)：定稿优先复用已确认版本的原始数据，每轮重新转换、渲染和比较；不替代真实扩展端到端验收。
- [截图与独立复核](validation/execution.md)：本地渲染截图默认使用 `pnpm validate:screenshot` 隔离 headless 入口；MCP 用于蓝湖采集和打开最终报告页，具体参数与约束见执行约定。

原始设计、缓存和日期归档可能含私有数据，默认不提交 Git；不要因文档整理删除或改判仍在使用或交接中的案例。loop 技能只改转换源码/必要测试，每轮新建案例复测，不改固定工具、门槛或当前证据；validate-lanhu-json 保持只读。

## 开源协议

本项目原创代码及文档采用 [MIT License](LICENSE)，允许商用、修改和再分发，使用或分发时须保留版权及许可声明；软件按原样提供，不作任何担保。

第三方依赖及素材遵循各自的许可证。蓝湖的名称、商标、平台内容，以及用户设计稿、图片、字体、验证缓存和导出的设计数据，其权利仍归各自权利人所有，不因使用本项目而获得 MIT 授权；使用和分享这些内容前须自行取得相应许可。本项目不授予蓝湖商标使用权，也不代表蓝湖官方背书。
