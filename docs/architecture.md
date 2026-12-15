# 项目架构

本文描述当前代码的实际结构；转换条件以 [CONVERSION_RULES.md](../CONVERSION_RULES.md) 为准，复制输出契约见 [output-contract.md](output-contract.md)。

## 生产模块

| 模块 | 实际职责 |
| --- | --- |
| core/source/vector-url-keys.mts / vector-aliases.mts | 保留矢量 URL 键、首个自有槽、冲突和验证后的发布；不混用 DDS rank |
| core/assets/vector-equivalence.mts | 通过注入的绘制编译器仲裁 URL 复用，保留平涂/相对绘制/源几何与 JSON 的不同等价条件；Content 输出裁掉此模块 |
| core/assets/card-svg.mts | 静态卡片 SVG 子集、原文区间、圆角路径和颜色核对；IO 与生成由 Worker 平台验证器编排 |
| core/assets/bitmap-pixels.mts | 不依赖 Canvas 的精确 RGBA/全透明判定 |
| core/source/image-facts.mts | 纯色 RGBA 位图判定、单 M/L/C/Z path 简单 SVG 的精确 frame/data URI 包装（base64 由宿主 btoa 注入），以及规范序圆角矩形的描边/半透明填充 CSS 事实推导；不加载资源、不访问 Canvas |
| extension/platform/verify-vector-assets.mts / vector-asset-loader.mts | Worker 资源加载、并发验证、解码、像素证明后发布；Content 构建排除整条验证链 |
| core/conversion/rules/paint/vector-fill.mts | 矢量颜色/线性渐变填充与独立效果门禁 |
| core/conversion/rules/paint/vector-svg-paint.mts | 矩形层叠/圆角/inside 描边 SVG、多边形路径与圆角切点、分隔线轴线覆盖与裁剪重投影；只输出背景声明；points 数组在既有门禁后显式空值收窄，不读取索引 |
| core/conversion/rules/paint/vector-paint.mts | 绘制优先级与全部门禁的 strict 解析器，含 alpha 折叠、导出框/裁剪/描边/阴影、多填充层序、渐变描边双背景与装饰节点；URL 键由端口注入、递归仍走同一入口；`VectorPaintLayer` 继承 `RawLayer`，索引入口为 `VectorAliasIndex` |
| core/source/vector-groups.mts | 11 个“层替换”组合规则（矩形组/状态标签/光晕胶囊/侧栏/图标底板/图标背景/圆/渐变卡片/透明组/贴边线/简单组）；工厂只绑定共享绘制编译器；规则自有最小源视图与 `VectorAliasIndex` 入口，比 adapter `VectorLayer` 宽松（不要求 left/top/width/height） |
| core/source/vector-merge-groups.mts | 合并索引条目的源证明（响应式面板/合并组/蒙版兄弟/透明菜单/蒙版绘制/合并底板/图层绘制）及其内部绘制记录编译器；使用规则自有层视图、`RawLayerIndex['idCounts']` 与 `VectorAliasIndex` 入口，不读取前缀事实槽位 |
| core/conversion/merged-styles.mts | `merge:*` 索引的消费：底板颜色与已声明描边/圆角核对、图层绘制装饰节点、必需/排除子层归属；`merge:` 槽通过 `readVectorFact` 读取，wire 守门把该访问器识别为消费者 |
| core/source/build-vector-index.mts | 先经 `adaptVectorDocument` 归一化原始层文档与身份索引，再按原规则顺序发布混合索引；strict 分析端口显式传入，wire 槽位不变 |
| core/source/validate-conversion-source.mts | Worker 外部源边界的迭代数据图及 DDS/图片/混合索引容器验证；拒绝 accessor/非数据值/环，不克隆、不改写未知 JSON 元数据；规则内部保留原始门禁与异常 |
| core/source/group-opacity.mts | 从原始图层树取祖先组透明度乘积（排除画板/自身，自环有界），经同步构建上下文提供给样式阶段；不读填充/几何，不进序列化索引 |
| core/source/adapters/vector-document.mts | 原始矢量文档的结构视图与 raw identity/children/counts 索引适配；schema 按引用保留，不克隆、不校验 |
| core/source/adapters/dds-conversion.mts | 拥有共享原始`DdsNode`模型与递归 `SourceValue`/`SourceStyle`/`SourceRowDims` 源视图；`DdsConversionPayload.schema` 使用该源视图；DDS payload → 轻量`ConversionInput`与既有ranked `AssetIndex` reader；不枚举schema、不改写畸形载荷 |
| core/source/vector-index.mts | 混合索引当前 26 个事实槽位前缀（含 `textRotation:`、`coveredText:`、`plainColor:`、`svgSlice:`、`innerGlow:`、`omittedLine:`、`wrapperShadow:`）与生产端口推导的`VectorFactRecords`/`VectorFacts`/`VectorIndex`类型；另提供仅读取侧的 `VectorFactSlot`/`VectorFactValue`/`VectorAliasValue`/`readVectorFact`/`readVectorAlias`/`scanVectorFacts`（运行时仍为单一混合对象）；运行时常量仅供测试，不进入产物 |
| core/source/rectangle.mts / curve-shapes.mts | 矩形、标准椭圆与角序分类，保留路径控制点、直边冗余点和局部容差 |
| core/source/export-evidence.mts / export-groups.mts | 完整切图、蒙版组、插画导出和空绘制证明，保留引用、递归去重与各自拒绝门禁 |
| core/source/ps/text-and-stroke.mts / notch-card.mts | PS 点文本/硬换行、渐变描边和缺口卡片源事实 |
| core/source/dds/padded-image.mts | DDS 逻辑框/影响框/导出像素框关系的留白图片证明；PS shapeLayer 的 `_orgBounds`/`realFrame`/完整 HTTPS 导出同关系证明（排除蒙版/旋转/子层） |
| core/source/source-background.mts | Sketch 中性祖先完整导出和 PS 遗漏剪贴位图的背景源证明，显式 export/bitmap 事实联合类型 |
| core/source/page-band.mts | 顶部组的源导出/单字体文本/嵌套组绘制编译，保留 seen 预算及失败时的访问状态 |
| core/source/clipped-card-row.mts | 画板右侧裁剪卡片的横排源证据：原卡/可视口/间隔/标题/裁后条，保留严格等值与唯一身份；`ClippedCardLayer` 继承 `RawLayer` 身份视图 |
| core/source/omitted-dividers.mts | 白底卡片漏掉的细线：中性分组、同框底板、发丝线几何与完整归属；绘制经注入端口 |
| core/source/omitted-line.mts | 被 schema 省略的开放边线源证明：中性非导出分组、单条 1px 居中描边、横线几何、完整后代归属；不解析像素 |
| core/source/wrapper-shadow.mts | 同框分组外阴影证据：中性非导出容器、唯一满框 shape 底板、源阴影格式与颜色；不解析像素，保留分组/底板身份 |
| core/source/clipped-peer.mts | PS 剪贴蒙版的唯一被剪贴位图兄弟证据：同组一蒙版一位图、帧一致、身份唯一，记录蒙版 id 与位图 URL；不解析像素 |
| core/source/label-layer.mts | 外层描边按钮内的可见标签层：右对齐内层 shape 的填充/统一圆角与单个居中文本的字体/颜色；帧、字体与颜色须有限且唯一 |
| core/conversion/rules/layout/clipped-card-row.mts | 上述卡片的消费端：固定槽宽/可视口/标题/裁后条补丁，保留原声明读取与改写顺序；递归源泛型保留每条补丁节点的实际类型，组合不做双断言；局部 `CropIndex` 使用 `VectorFactIndex<'crop'>`，仍直接读 `crop:` 以保留 undefined id 语义 |
| core/conversion/rules/layout/omitted-dividers.mts | 仅向已验证空位插入绝对定位细线；亚像素高度用显式渐变保留真实绘制高度；`dividers:` 使用 `VectorFactIndex<'dividers'>` |
| core/conversion/passes/omitted-lines.mts | 将 `omittedLine:` 源线归属到覆盖源分组且代表其后代的最近 schema 祖先；仅在无背景冲突、无子层重叠时追加背景渐变线，不改变布局/子节点 |
| core/conversion/passes/wrapper-shadow.mts | 将 `wrapperShadow:` 同框分组阴影追加到唯一 terminal/底板节点；分组已表示、底板不唯一或帧不符时拒绝，不改变布局/子节点 |
| core/conversion/export-image.mts | 完整导出的 1x PNG 源位图直通；仅无既有处理参数且源非 jpg/webp/gif/svg 时生效，其它情况仍走倍率/格式处理 |
| core/conversion/rules/layout/image-consumption.mts | 留白图片装饰、图片→背景、分隔线的消费；退回本图查词/绘制编译均为注入端口，不自行加载资源 |
| core/conversion/rules/layout/bitmap-paint-frame.mts | `bitmapLeaf:` 消费：仅当绝对定位位图叶子的声明盒仍是源层框、且导出框为同一绘制的小修正（≤8px/边）时，把 `<img>` 几何与 bounds 对齐到验证过的导出帧；流内/缩放图片保持布局框 |
| core/conversion/rules/layout/progress-image.mts | 双矩形进度条图片→CSS：track 容器背景 + fill 绝对子装饰；按解析后 URL 查组证据，循环项不套用模板颜色 |
| core/conversion/rules/layout/plain-shape-image.mts | 纯色 1px 分隔线图片的 CSS 替代：仅非蒙版、零圆角且源导出/盒尺寸一致；不写 flex 约束，交由现有 overflow pass 统一加 flexShrink:0 |
| core/conversion/rules/layout/solid-background-image.mts | `plainColor:` 事实消费：满幅纯色背景图→backgroundColor；单背景/盒/覆盖与无独立绘制门禁 |
| core/conversion/rules/layout/inline-svg-slice.mts | `svgSlice:` 事实消费：简单 SVG 切片→内联 data URI 背景；有已验证 CSS 事实时改为 background-color + borderRadius + inset 环；PNG URL/盒/覆盖与无独立绘制门禁，不在消费端解析 SVG |
| core/conversion/rules/paint/export-consumption.mts | 按 direct → artwork → mask 消费完整导出；保留静态子树、原引用、绝对同行文字与范围冲突门禁；索引使用 `VectorFactIndex<'export'/'artwork'/'slice'>` 交集 |
| core/conversion/rules/paint/source-background.mts / slice-proof-resolvers.mts | 背景-only 消费及空绘制/圆角切片恢复；URL 键与矢量编译由端口注入，无资源 IO；`background:`/`shape:`/`unpainted:` 使用 `VectorFactIndex` 视图 |
| core/conversion/rules/paint/plain-mask-background.mts | 白色剪贴蒙版底板的 CSS 替代：单色/单一半径、无边框阴影、蒙版覆盖全盒；保留 overflow 裁剪 |
| core/conversion/rules/paint/merge-image-leaf.mts | 合并图卡片叠回源位图 leaf：无子层 merge_image、恰有一个包含于盒内的 `bitmapLeaf:`；按相对 frame 绝对叠加，保留卡片背景/边框 |
| core/conversion/rules/paint/clipped-peer-bitmap.mts | 被 schema 省略的剪贴蒙版位图恢复：仅当节点盒等于源帧、子树未绘制同一 URL、无既有背景图时，把唯一被剪贴兄弟位图设为节点背景；不改布局/子节点 |
| core/source/paint-normalization.mts / cropped-axis-paint.mts | 对称变换、同色内描边和直角路径归一化，裁剪渐变重投影与垂直裁剪轴的 inset-shadow 证明 |
| core/source/rounded-shape.mts | 圆角矩形/圆形纯色切片的源轮廓、图幅与拒绝门禁；另发布角色限定的蒙版/零半径纯色/双矩形进度条证据，现有圆角切片消费保持原约定 |
| core/source/progress-bar.mts | 双矩形进度条组证据：白色 track、左侧纯色 fill、组/导出/帧与子层门禁；不读资源 |
| core/conversion/rules/paint/slice-coverage.mts / border-equivalence.mts | 纯色覆盖原盒的证明，以及按编译后绘制而非字段顺序判定边框相等 |
| core/conversion/rules/paint/text-frame-effects.mts | 文字渐变/外描边与 inset 边框的静态门禁和源事实匹配编排，保留混合 wire 编译边界；索引参数直接使用 `EffectFactIndex | null | undefined` |
| core/conversion/rules/layout/match-source-box.mts / page-band.mts | 原/扩展源框的 outline/clip 匹配和已证明顶部绘制带的静态放置；`box:` 消费者使用 `VectorFactIndex<'box'>`，page-band 使用 `VectorFactIndex<'page'>`；无 CSS 圆角但背景图覆盖整盒、并已证明子层越界时，用源裁剪半径补齐裁剪形状 |
| core/source/inner-glow.mts | PS innerGlow 的静态事实：normal/softMatte/edgeGlow、无噪声、percent 不透明度、圆角矩形路径（按边缘锚点取统一半径）与源 frame；多种效果/形状不生成事实，不做 IO |
| core/conversion/rules/layout/inner-glow.mts | `innerGlow:` 事实消费：精确源 frame 的图片节点加 inset box-shadow 与源圆角；已有绘制/效果/循环/子层门禁 |
| core/source/shape-facts.mts / box-evidence.mts | 无源效果/源框基础读取与行内槽、外描边、裁剪证据（含四点统一 cornerRadius），`BoxLayer` 继承 `RawLayer` 身份视图，矩形判定注入同一 Core 路径分类器；`inline:` 事实以文本/绘制联合类型导出，供split-text、source-nowrap与行宽证明共用（type-only） |
| core/source/flipped-radius.mts / core/conversion/rules/paint/flipped-radius.mts | 源翻转角序证据与已有圆角声明核对；`radius:` 使用 `VectorFactIndex<'radius'>`；bounds 门禁后按原读取顺序逐键比较 |
| core/source/ps/layer-effects.mts / effect-match.mts | PS 渐变/阴影/发光/描边的源事实提取、文本/几何唯一匹配，不改变 JSON 去重；`EffectFactIndex` 为 `Pick<VectorFacts,'frameEffects'|'textEffects'>`；`NumericBounds` 门禁与 `parseJsonFact` 类型边界不新增校验 |
| core/source/ps/placed-image.mts | 智能对象原始画布/可见四边形的证明与裁切偏移；`placed:` 使用 `VectorFactIndex<'placed'>` |
| core/source/dds/overflow-offset.mts | 固定列布局下源子层溢出偏移的局部证明 |
| core/source/ps/canonical-board.mts | PS 嵌套画板的引用去重及独立身份计数，不混用 DDS 计数；递归 `CanonicalPsLayer`/泛型保留 adapter 源节点视图与引用，不新增 wire 校验 |
| core/source/layer-index.mts | 原始对象/环去重、身份计数与父子关系，missing/unique/ambiguous 查询，不含 URL/转换特征；生产者 concrete interface，无规则本地重复索引 |
| core/output/json.mts | 输出节点复制序列化、内部字段过滤及资源下载提示 |
| core/style/css-values.mts / declarations.mts / box-lengths.mts | CSS 原语、声明归一化、有符号像素和尊重声明序的盒边读取，各自保留语法边界 |
| core/assets/image-url.mts / image-references.mts | URL 键/OSS 参数编译及渲染引用改写；URL 构造器显式注入 |
| core/source/asset-index.mts / core/source/dds/image-assets.mts | rank 资源别名事实与 DDS 图片读取；运行时索引不越过消息边界；生产者 concrete interface，键类型保留 raw identity/URL alias 语义 |
| core/source/dds/node-fields.mts | DDS 类型、类名、文本/图像及 bounds 字段读取，保留各字段回退 |
| core/conversion/prepare-source-tree.mts | 静态源证据的前序收集，按原始对象引用保持布局修正、完整导出和省略节点 |
| core/conversion/ir.mts | 10 个装饰规则槽的 `CompiledDecorationStyles` 规则映射与实际消费的运行时批次 `CompiledDecorationIR`/`WireDecorationIR`（compiled 携带 rule，wire 不冒充已编译证据；标签只在包装器，不写入源样式/最终 JSON）；`CompiledDecoration`/`WireDecoration`/`DecorationValue` 命名编译装饰与 raw wire 视图；执行 IR：`ConversionInput`/`PreparedSourceTree` 原始引用与对象身份证据、`ConversionResult`/`SourceLayoutStyle`、显式拥有的 `ParseOptions`/`StyleOptions`/`StyleEvidenceIndex`（转换阶段读取视图：`VectorAliasIndex` + 23 个事实前缀的 `VectorFactIndex` 槽 + `textEffects`/`frameEffects` + inline 消费者交叉视图，`StageFactPrefix` 逐项注明读取规则）、parser 的 `NodeParseContext` 及 `NodeStyleResult`（`NodeStylePlain`/`NodeStyleEvidence` 判别联合）与 `NodeImageResult` 阶段结果；不是 wire 校验、克隆或完整源模型 |
| core/conversion/pipeline.mts | 显式有序转换管线：DDS adapter → 源证据准备 → 递归节点解析 → PageBand 插入 → 字体/文字行盒/Flex 后处理；阶段顺序由数据化 stages 固定 |
| core/conversion/parse-node.mts | 递归节点编排；通过 pipeline 注入源预处理、源证据与后处理边界 |
| core/conversion/converted-node.mts | 转换阶段共享的最小输出视图与 `ConversionProvenance` 来源元数据模型；保留未知字段/源值，不是序列化字段白名单 |
| core/conversion/convert-node-image.mts / finish-node-children.mts | 有序图片回退与子树完成后的局部修正 |
| extension/design-conversion.mts | 注入 URL 构造器与 Core 矢量绘制解析器（经 vector-composition 绑定），提供树转换、DDS 图片归一化与图片改写统计入口 |
| extension/vector-analyzers.mts | 43个索引分析端口的唯一接线表（接收urlKeys与绘制解析器）；由组合模块在每次构建内调用，测试复用同一工厂 |
| extension/vector-composition.mts | 纯组合接线：绑定URL键/绘制解析器，向索引构建器与分析器表注入端口并具名导出；不含转换算法 |
| core/conversion/resolve-node-style.mts | 有序节点样式编排，矢量绘制解析器通过函数边界注入；全透明实线边框 + 单层非 inset box-shadow 按描边宽度收窄 spread（阴影跟随填充形状），其余阴影原样 |
| core/conversion/rules/paint/source-decoration.mts | 已匹配的源渐变描边与缺口卡片样式补丁；事实类型直接引用PS生产者返回值（type-only，不加载源模块） |
| core/conversion/rules/layout/source-box-patch.mts | 源框证明后的轮廓、裁剪半径、边距和内容宽度修正 |
| core/conversion/rules/layout/wrapped-row-indent.mts | 换行 flex 行首缩进保留：固定尺寸/静态子项、源 rowDims 行首 x 与逐项位置互证、缩进后不换行；只改行首 marginLeft |
| core/conversion/rules/layout/fixed-flex-shrink.mts | 固定尺寸竖向小条防收缩：flex row、无子层、有自绘、宽≤4 且高>宽、源 rowDims 宽一致；只补 flexShrink:0 |
| core/conversion/rules/layout/label-layer.mts | 外层按钮→内层标签选择：`labelLayer:` 事实匹配外层帧、单个同文文本；重写标签宽高/填充/圆角/右对齐 margin 与文本字体颜色；只在该事实成立时 |
| core/conversion/assemble-style.mts | 生成样式、绑定覆盖和静态修正依序组合，保留源 z-index 回退条件 |
| core/conversion/rules/layout/inline-row-widths.mts | 文字槽和绘制槽构成的固定宽度证明，只输出局部宽度补丁；`inline:` 消费者使用 `VectorFactIndex<'inline'>`；泛型保留修正项的实际 child 源类型，直接接入源准备端口（无双重断言） |
| core/conversion/rules/layout/loop-inline-gap.mts | 循环实例的绑定图片按源导出框校正行内间距，并为带留白的循环图片保留逻辑盒、按源绘制框绘绝对装饰；`image:` 使用 `readVectorFact`，`inline:` 使用 `scanVectorFacts` 动态前缀扫描；frame/layer 经 `isRecord` 类型守卫 |
| core/assets/image-usage.mts | 渲染后的图片改写覆盖统计，不作为资源转换证据 |
| extension/background/entry.mts / schema-relay.mts | MV3 注册、按标签中继及会话存储；后台索引准备与整树转换；向 Content 只推送失效通知，不应答 GET_SCHEMA 拉取。会话条目以 JSON 文本存储，避免 Chrome 按字母排序的对象字典改变恢复后的源键序；对象形式的缓存条目仍可恢复；`SchemaPayload.data`/`layerDataIndex` 使用源/索引类型视图，raw `imageData` 保持 unknown。标注页不请求 schema.json 时，relay 从 `/api/project/image` 的 `versions[0].id`（缺失时 `latest_version`）取得图层数据版本，经注入的解析端口补取同一 code schema；代码页捕获仍是主路径，序号较旧的结果丢弃，同一版本并发请求合并，无版本且无图片版本时保持 pending |
| extension/background/schema-source.mts | 按 DDS `store_schema_revise` 响应用浏览器会话解析当前版本 code schema 地址；只接受 HTTPS 的 schema OSS 主机且路径以 `/schema.json` 结尾，超时/登录失效/缺失版本返回 null，不跟随其它主机 |
| extension/background/tree-conversion.mts | 后台整树转换；按 sender tab 选择 Worker 自有快照（不克隆），返回树、设计身份及逐节点图片计数；无快照返回 empty；`TreeConversionRequestView` 由请求 guard 校验；源快照在转换 try 内经 validateConversionSource 验证，非法源返回带 requestId 的 TypeError 响应，合法源按原引用转换；同一 tab 的另一匹配 frame 在 source 身份/设置不变时复用已转换树（无 frameId 请求保持逐次校验/重建，新 imageData/index/url 身份重新校验；每 snapshot 最多 3 个设置）；逐节点图片统计只读取 image/URL 背景节点 |
| core/conversion/loop-tree.mts | 作用域、子树展开路径、nth 位置与循环元数据；递归节点编排仍在 parser |
| core/conversion/rules/layout/flex-image-minimum.mts | 固定主尺寸下保留替换元素固有最小尺寸的门禁 |
| core/conversion/rules/paint/gradient-card-asset.mts | 已读取的卡片 SVG 证据核对与样式补丁，不读网络或改变发布状态 |
| core/conversion/bindings.mts | 自有安全路径、严格字面量条件和循环绑定；未知语法不执行 |
| core/conversion/rules/typography/source-nowrap.mts | 固定单行和 PS 硬换行的独立证据门禁，保留文本与高度 |
| core/conversion/rules/typography/date-time-break.mts | 无分隔日期时间恢复：`YYYY-MM-DDhh:mm:ss` 且盒高≥2 行高时插入 `<br/>`；单行/已分隔不变 |
| core/conversion/rules/typography/split-text-nowrap.mts | split-text 容器行内不折行：≥2 个 inline text 子项且各 width=父宽时父块 `whiteSpace:nowrap`；硬 `<br>` 保留 |
| core/conversion/rules/paint/reparented-bitmap.mts | 唯一源位图与静态子树证据：从布局容器分离绘制层；`bitmapLeaf:` 使用 `VectorFactIndex<'bitmapLeaf'>` |
| core/conversion/rules/typography/split-text.mts | 富文本拆行的源绘制身份核对、DDS 省略空白 run 的源文本恢复与零字号恢复，三个规则的门禁独立；`inline:` 使用 `VectorFactIndex<'inline'>`；childStyle 读取保留可选链门禁 |
| core/conversion/rules/paint/empty-paint-order.mts | 已证明无绘制时只撤销合成的绘制顺序，保留显式样式与隔离 |
| core/conversion/rules/typography/gradient-text.mts | 已匹配源证据的渐变文字角度、overlay 填充及后置阴影编译；Applied/Skipped/Rejected 与局部补丁 |
| core/conversion/rules/layout/loop-gutters.mts | 显式 nthConfig 重置与固定宽度证明的末项间距校正 |
| core/conversion/finalize-output.mts | PageBand 插入之后的字体 → 文字行盒 → Flex 有序后处理入口 |
| core/conversion/rules/layout/border-spacing.mts | bounds 证明的边框重复间距校正，保留 first-child 范围和 longhand 插入序，不另加全树 pass |
| core/conversion/rules/paint/frame-effects.mts | 不透明填充证明、外描边文字及 inset 渐变边框编译；源身份/几何查询在 Core 的 `ps/effect-match` 匹配器 |
| core/conversion/passes/font-families.mts | 固定字体映射和占位统计，保留原字重优先级 |
| core/conversion/passes/text-line-boxes.mts | 渐变文字/同排文字行盒、普通单行过大行距及堆叠 CJK 行距后处理 |
| core/conversion/passes/flex-sizing.mts | 固定主尺寸、全部在流尺寸/间距可证时的溢出收缩约束 |
| extension/content/entry.mts | strict Content 入口、宿主模式与挂载生命周期、树状态和事件组合接线；标注页禁用页面定位并提示切换代码页 |
| extension/content/tree-page-link.mts | 显式跨UI/页面integration：唯一目标定位与双向选择；页面查询只在document；标注页不查询页面，仅保留选中与提示 |
| extension/content/tree-view.mts | 后台树→可编辑状态→增量UI；同稿复用、滚动、错误回退；按存活节点汇总后台图片统计 |
| extension/content/webmcp/register.mts | 顶层页面按已应用结构树自动注册 WebMCP；路由检查与注销 |
| extension/content/webmcp/queries.mts | 五个只读工具的参数验证、临时引用、分页摘要与发布策略子树导出 |
| extension/content/copy-node.mts | 复制编排：未找到节点提示、debug id/bounds 开关、同步序列化失败与按挂载归属的剪贴板回调 |
| extension/content/ui/toast.mts | 提示节点的 overlay 归属、abort 门禁与10/2000/300定时链 |
| extension/content/ui/panel.mts / remarks.mts | 面板/开启按钮构造、面板展开时覆盖开启按钮的位置（优先共用内角，左右空间均不足时夹紧面板并保留图标锚点）并限制到可用高度、关闭时保留仍在视口内的原锚点，不因内容高度变化重新选角；拖放面板、首次定位或锚点越界时优先选择能还原面板的最近内角，拖放后固定所选角对应的顶边或底边、拖动边界（拖动及显示时按视口夹紧）、`hidePanel`/`showPanel`可见性与备注控件（Esc 关闭并回到行焦点），作用域限定在当前挂载 |
| extension/content/ui/events.mts | 当前挂载的panel控件委托（树行 roving tabindex、↑/↓/Home/End 移动、←/→ 折叠与进入子行、Enter/空格 选中）、参数/滚动及document/resize事件绑定；拖动后的开启按钮点击不再打开面板；resize 时先重新夹紧面板和开启按钮位置再定位备注弹窗；保留原分支传播策略，监听归属ui.signal |
| extension/content/platform/tree-response.mts | 完整树消息边界验证：JSON 数据图、状态、逐节点必需/可选字段、唯一 treeKey 及图片统计归属/计数；合法载荷原样通过，不导入转换或源分析运行时 |
| extension/content/platform/tree-feed.mts | 后台树异步订阅/请求；请求序号、revision、设置与挂载归属门禁；消息传输失败与转换失败分开处理（不丢已应用树），无本地转换回退 |
| extension/content/platform/schema-source.mts | 向后台发送 ENSURE_SCHEMA；DDS 帧带 hash 中的 version_id，标注页不带版本由后台按图片接口推断；只发版本身份，不传源数据，失效 runtime 静默 |
| extension/content/ui/tree-renderer.mts / tree-selection.mts | 面板树增量渲染、展开和选中；树/行/开关的 role、每个树的单个 roving tabIndex 与 aria-selected/aria-expanded 随状态同步（选中行或首个可见行持有 Tab 停靠点，开关不进 Tab 序列）；不查询原生 DDS 页面 |
| extension/content/page/selection.mts | DDS 祖先 ID 定位，不访问 Shadow UI |
| extension/content/page/host-mode.mts | 区分 dds/标注/其它宿主，识别详情页 `image_id` 路由、读取 DDS version 与 DDS iframe 状态（absent/hidden/visible；按 host 过滤不依赖元素 id，absent 不做布局测量）；只有详情页且无可见 DDS 帧时允许标注页面板 |
| extension/content/page/annotation-panel.mts | 标注页 SPA 面板生命周期：设计路由内按需创建，可见 DDS 帧时隐藏而非销毁（保留备注/滚动），离开设计路由时 dispose；不读取转换数据 |
| extension/content/platform/settings.mts | 同源同步设置读取，保留默认值及存储拒绝回退 |
| extension/content/platform/clipboard.mts | Clipboard API 与 execCommand 回退；回退临时 textarea 在 finally 移除 |
| extension/content/state/tree-state.ts | 面板身份索引、备注、展开/选中/滚动状态 |
| extension/content/ui/mount.mts | 每文档单 ShadowRoot（开发/测试 open，正式包 closed）、adoptedStyleSheets、Overlay、监听/定时器/Observer 释放 |

上表路径均位于 src/。Core 模块不依赖 Chrome、DOM、页面/扩展全局或第三方运行时。Core 的单独 tsconfig.core.json 只加载 ES2022，types 为空；UI 项目可用 DOM，但 Core 仍独立检查，避免工具类型悄悄扩展其可用平台 API。测试单独配置 DOM/Node/Disposable 声明，不等于 Core 获得这些依赖。

模块只读取声明的事实/节点视图；没有把最小视图假称完整 IR。序列化不以字段白名单丢失未知内容。矩形归一化仍保持 straight → symmetric → cropped-axis → uniform-border 顺序；返回克隆保留未知字段及原引用关系。enabledSourceEffects 的类型重载保留已知数组的具体记录类型，运行时只排除 isEnabled===false，保留 null/undefined 项。

文字效果编排直接使用生产者/匹配器的事实类型：渐变文字、外描边、内渐变框共享源事实中的 nullable 颜色/stop 模型。编译器在原生索引/.some 等操作点保留局部断言，保留 null 触发的异常和 null 位置的算术 coercion，不新增校验或回退。`textEffects`/`frameEffects` 的生产容器与两个匹配器共享同一事实记录视图（bounds + 事实，bounds 保留源对象引用），JSON.stringify 去重与 JSON.parse 读取顺序不变；JSON.parse 后的记录断言仍只是 wire 读取。本链路保留畸形 color/stop 与变化 getter 的原生异常。裁剪渐变在既有填充编译成功后才收窄 endpoint 类型，保留后续 getter 重读及变化时的原生失败。

## 数据流

```text
Background entry → relay（按标签页缓存 schema / imageData / 索引）
                 → vector-composition → build-vector-index
                    → 源适配/身份索引 → 矢量分析端口 → 平台 SVG/位图验证

CONVERT_TREE(requestId / imageScale / imageFormat)
  → 按 sender.tab.id 读取 Worker 自有快照
  → extension/design-conversion
     → DDS 图片读取 / AssetIndex / URL 改写
     → core/source/adapters/dds-conversion → ConversionInput
        → core/conversion/pipeline
           ├→ prepareSourceTree
           ├→ parse-node → resolveNodeStyle → assembleStyle / 布局与绘制规则
           ├→ PageBand 插入
           └→ finishOutputTree（字体 → 文字行盒 → Flex）
  → 树 / designKey / imageStatsByKey

Background → SCHEMA_CHANGED（失效通知）→ Content tree-feed → 请求新树
Content tree-feed → revision / 图片设置 / 挂载归属过滤 → 完整树消息验证
                  → tree-view / tree-state → Shadow mount / tree renderer
                  → 备注 / 折叠 / 选中 / 滚动
                  → page selection
                  → core/output/json → clipboard
```

源 schema、图片数据和索引留在 Worker；Content 不导入转换、源分析或资源验证链，也没有本地转换回退。成功响应只携带树、设计身份和逐节点图片计数；Content 的 tree-response 迭代验证 JSON 数据图、每个节点、唯一 treeKey 与统计归属/计数，合法回复原样传入，未知 JSON 元数据不投影。无效回复保留当前树与编辑且不递增 revision；详见 [树消息契约](tree-message-contract.md)。

无快照的 `empty` 与传输失败均保留当前树；Worker 显式转换错误才进入错误占位。等待期不阻断当前树交互。同稿编辑在新树应用时重放，不同设计清空。

## 源配对与会话恢复

图片接口提供版本时，relay 把版本与已准备的图片/索引一起暂存为 pending；只有版本解析端口确认该版本对应当前 schema URL 后，才整体应用。请求期间发生更晚 schema 捕获的带版本图片不丢弃，同样暂存为 pending 等该版本解析；无版本图片仍按原门禁丢弃。schema 已绑定版本时，不同版本不能仅靠复用的根 ID 配对；schema 没有版本证据时沿用原有根匹配（图片显式带画板根且不匹配仍拒绝配对）。缺失版本的响应不沿用上一次图片版本。无版本捕获仍可使用原有根匹配；图片无根、无版本且当前 schema 也无版本身份时保留旧捕获路径，不把该路径升级成版本证据。

代码页直接捕获的 schema 不从最新图片响应猜版本。URL 身份查询只确认当前捕获 URL，不因较旧图片的版本解析到另一 URL 就替换捕获；标注页已请求补源时，图片接口驱动完整 schema 补取。相同 URL 经解析确认用于另一版本时，重新配对该版本的图片/索引，不能保留前一版本资源。未带版本的面板补源请求只在图片证据新于已应用 schema 捕获时沿用图片版本；更晚的未绑定 schema 捕获不会被更旧的图片版本替换，改为保持 pending，DDS hash 的显式版本不受此约束。

代码页对修订接口的依赖是可选的：捕获的 schema 没有版本时，图片先按画板根配对，解析端口只用于补充版本/URL 绑定；只有图片无画板根、根冲突或换稿时序缺少版本证据时才暂存 pending。解析失败不阻塞结构树，带版本图片保持 pending 等待后续图片/结构捕获或面板请求重试，不退回根猜测；该降级是预期行为，不作为缺陷回改。

会话 JSON 同时保存 pending 图片、已准备索引及解析得到的版本/URL 绑定；Worker 恢复后可由匹配的 schema 捕获完成配对，无需重建索引。过期图片请求、较旧 schema 请求与已移除标签仍受序号和归属门禁约束。额度不足时仍退回 schema-only，但保留版本/URL 及补取状态，不把丢失图片误报成已有图片。这些内部身份字段不进入树消息或公开复制 JSON。

## 矢量索引

矢量索引是一个 null-prototype 的混合对象，同时承载事实槽位和 URL 别名：

- 当前 24 个事实槽位：`crop:`、`box:`、`inline:`、`bitmapLeaf:`、`image:`、`radius:`、`dividers:`、`gradientStroke:`、`notch:`、`placed:`、`export:`、`unpainted:`、`shape:`、`slice:`、`artwork:`、`merge:`、`pointText:`、`background:`、`page:`、`textRotation:`、`coveredText:`、`innerGlow:`、`plainColor:`、`svgSlice:`。
- URL 别名 4 种键形式：原 URL、去参数 URL、pathname、basename。
- `textEffects`、`frameEffects` 两个效果数组；值保留原始证据对象或层引用。
- 冲突槽 `VECTOR_CONFLICTS`（Symbol → Map）只在 Worker 验证阶段存在，不经消息、不入库，验证后由 `stripRuntimeIndexSlots` 删除，使存储/发送的索引保持 JSON-pure。

读取侧由 `build-vector-index` 返回 `VectorIndex`。`VectorFactIndex<P>` 提供生产者拥有的指定前缀视图，别名查询共用 `VectorAliasIndex`；各规则只声明自身读取的最小槽位视图。访问器按普通属性读取保留继承槽，不增加 hasOwn 门禁；外部载荷仍是 unknown，生产模型不充当消息验证器，也不白名单化未知字段。

已生效的可校验不变量：

- 槽位前缀集合与源代码字面量一致，且每个前缀至少有生产者与消费者；生产模块不得导入仅供测试的前缀清单（`vector_index_wire.test.js`）。
- 验证后的索引无 Symbol 槽、JSON 字节不变、null-prototype 保留（`vector_index_payload.test.js`）。
- 组合表必须提供全部 43 个端口，缺失时立即抛 `TypeError`（含键名）；`VECTOR_ANALYZER_KEYS` 与接口双向 `Exclude` 断言，`vector_index_contract.test.js` 守门。
- 别名按首自有槽、冲突列表和验证后发布仲裁；不与 DDS 资源 rank 混用。

## 运行与构建

生产源使用 TypeScript/ESM。Node 工具直接 require 原生 `.mts`，浏览器由 esbuild 显式依赖图打包；`src/extension/vector-composition.mts` 只做 strict 组合接线（URL/绘制解析器绑定、索引分析端口表与具名导出），不含转换算法。生产 `src/` 使用显式模块依赖，不通过业务全局接线。

Background 和 Content 分别 bundle 为 Chrome102 支持的 classic IIFE 文件，Manifest 只引用这些产物。入口以显式依赖调用 parser、relay、矢量组合与 UI 模块。

UI 样式先通过 CSS bundle 展开 `@import`，再以编译期 CSS 文本常量注入唯一的 adopted sheet。每文档单 ShadowRoot：开发/测试/验证构建使用 open，正式包使用 closed。原生页面节点仍在 Light DOM。UI 原生事件由 mount 的 AbortSignal 管理，Chrome 订阅显式注销，Overlay/Toast 定时器同域销毁。BFCache 暂存时保留 UI，真实 pagehide 销毁；宿主被页面移除后会在同一 document 中重新挂载并保留状态/位置/滚动，挂载实例标识阻止过期异步任务更新新 UI。

后台整树转换在 Worker 内完成，Content 只保留 UI、平台、状态和复制序列化。构建裁剪以实际 `bytesInOutput` 和两端共有输出模块门禁为准，而不是只看输入文件名。

## 检查范围

- `pnpm typecheck`：生产 TS（含独立 Core 项目）与类型化测试项目。
- `pnpm lint`：根目录/scripts/tests 的 JS/CJS 语法检查（含 manifest/package JSON 解析），加上 src、规则 TS 测试及相关配置的 Biome check。
- `pnpm test`：Node 特征/工具测试（`tests/units`）+ Vitest 原生 TS 规则测试（`tests/rules`）。
- `pnpm test:browser`：独立异步 UI 浏览器行为测试，不读写截图基准。
- `pnpm build` / `pnpm build:dev`：发布/开发构建，均从 `src/` 的 esbuild 依赖图生成。
- `production_surface` 检查生产显式函数/变量及具名转发导出的跨文件名称引用（src/tests），类型导出不纳入；这是文本引用检查，不是完整的符号或运行时可达性分析。
- `architecture_ledger` 守门本文模块表：`src/` 每个 TS/MTS 文件必须被表覆盖且不被两行重复拥有，表中路径必须存在。这是文件级职责一致性，不是函数级语义审查。
