# 后台树消息边界

`CONVERT_TREE` 请求由 Worker 的 `isTreeConversionRequest` 校验；Chrome 回复由 Content 的 `isTreeConversionResponse` 校验后才进入树状态。这是扩展消息契约，不是公开复制 JSON 的字段白名单，也不验证原始 DDS/矢量 wire。

## 请求

- `type === 'CONVERT_TREE'`。
- `requestId`：非负安全整数。
- `imageScale`：数字 1/2/3；`imageFormat`：png/jpg/webp/svg。
- 选择源快照只使用 Chrome 的 sender.tab.id，不使用调用者传入的 tab/index。标注页另传 `annotationImageId`（当前路由的 `image_id`）用于限制该标签的快照：须与项目图片接口的 ID 一致且该接口版本与 schema 已绑定版本一致，否则返回 `empty`。DDS 不传该字段。

## 回复公共条件

允许普通对象/null-prototype 对象、稠密数组、null、string、boolean、有限 number 组成的无环 JSON 数据图。拒绝 accessor（不调用 getter）、Symbol、function、BigInt、undefined、非有限数、稀疏/自定义属性数组和 Map/Date 等非普通对象。实际 Chrome JSON 传输已移除/转换的值按收到的 JSON 校验，不对 Worker 源对象增加校验或 JSON 克隆。

未知 **JSON** 字段保留；不投影、克隆、排序、修补或删除任何字段，合法回复及树对象原引用传给消费方。遍历迭代进行，不为协议设置猜测的节点数/深度配额；全图共享元数据允许，但环拒绝。畸形测试 proxy 抛错时校验返回 false。

| status | 必需字段 | 可选字段 |
| --- | --- | --- |
| ok | requestId 为非负安全整数；designKey 为字符串；tree 为节点数组；imageStatsByKey 为对象 | `schemaVersion` 若存在为非空字符串；未知 JSON 元数据 |
| empty / error | requestId 为非负安全整数或 null | error 若存在须为对象且 name/message 均为字符串；未知 JSON 元数据 |

`schemaVersion` 是后台已绑定到当前 schema 的版本，未绑定时省略。命中转换缓存也从本次快照取值，不写入节点或复制 JSON。独立 DDS 页换稿时先清空旧树。回复版本与路由非空 `version_id` 明确冲突时不应用该树；缺少版本证据时仍可显示面板，但仅版本匹配时才注册 WebMCP。标注页沿用 `annotationImageId` 的后台归属校验。

同一 schema URL 已绑定其他版本或来自未绑定版本的会话恢复时，不能直接给旧内容换版本号。后台重新获取并核实请求仍有效后才更新绑定；未绑定的当次页面捕获仍可通过版本接口的 URL 匹配完成首次绑定。

## 完整节点与统计

协议必需字段必须是自有数据属性；可选字段也不接受从原型继承的值。原型污染不能伪造字段或让校验调用其 getter。这不改变源规则中刻意保留的继承读取行为。

- 每个节点必需：非空且全树唯一的 string treeKey、string id（可空）、type 为 page/block/text/image、对象 style、数组 children。树的每个节点都校验，不能仅校验根。
- 可选：bounds 四项 left/top/width/height 均为有限 number；layerId/description 为 string；loopItemCount 为非负安全整数；loopTemplate 仅 true；textFormat 仅 html。
- convertedFrom 若存在须为对象；其 sourceStyle 若存在为对象，rasterizedText 若存在为数组。其余原始源值/扩展元数据仍可为任意 JSON。
- className/text/src/loopExpandedFrom 仍为 unknown JSON，style 值也不擅自限制为 CSS string。此边界不是 CSS/HTML 净化器，不猜源模型。
- 图片统计的每个自有键必须对应收到的 treeKey；total/rewritten 为非负安全整数且 rewritten ≤ total。无引用的节点可没有统计槽。
- 不额外猜测路径格式、几何正值、层 ID 唯一性、标签层次或设计身份内容，不改变合法转换输出。

## 应用与失败政策

1. 回调先消费 callback-scoped lastError，过期挂载/revision/request/settings 的回复随后直接忽略，不遍历其载荷。
2. 当前回复必须无传输错误、通过完整载荷校验且 requestId 与请求严格相等。
3. 无效回复走已有 reportTransportError：解除 busy、保留当前树/备注/选择/统计，不递增 schemaRevision，不伪造成成功空树或 Worker 转换错误。
4. 仅当前合法 ok 刷新回复递增 revision；合法 empty 保持原 no-op，合法 error 保持原显式转换错误处理。

完整验证是明确的边界行为：不满足条件的回复会被拒绝，不进入树状态。它不改变转换规则、公开输出或权限。

证据：tree_response（结构/JSON/统计/深宽树）、tree_feed（状态/版本与失败政策）、background_tree_conversion（公开样本全部序列化回复）。独立异步浏览器套件补充四类畸形载荷后保留编辑并可继续刷新；它只证明合成页面行为，不代表真实 Worker、安装扩展或真实设计验收。
