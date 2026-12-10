# 当前复制 JSON 契约

这里描述已实现的输出与序列化，不是未来 IR 设计。转换门禁/优先级/数值容差以 [CONVERSION_RULES.md](../CONVERSION_RULES.md) 为准；基本使用约定保留在 [README](../README.md#复制-json-约定)。

## 边界与实现

Worker 自有 DDS/raw source → `extension/design-conversion.mts` / Core pipeline 转换树 → CONVERT_TREE 响应 → Content 的备注状态 → `src/core/output/json.mts` 的 `stringifyNodeForCopy` → JSON 字符串。Content 不读取源 schema 或执行转换；架构见 [当前架构](architecture.md)。

解析树是转换器输出的轻量模型；`CopyNode` 是序列化器读取字段的最小结构视图，不是可丢弃未知字段的白名单，不负责校验/投影全部节点模型。

## 节点字段

- `type`：page/block/text/image。有序 `children` 由转换器生成，包括无 ID 的合成装饰；复制时保留原序。
- `text`、`textFormat`：文本内容与 html 标记；不在序列化时转义、清洗、换行重排或纠正内容。text 的 0/false/空字符串保留。
- `src`、`style`：图片引用与已生成 CSS map。未知样式、显式零值、单位和 SVG 字符串原样序列化，不重算尺寸/布局/精度。
- `bounds`：完整有限的 rowDims 所表达的绝对画布框；不是重新定位布局的授权。复制按钮只在开发构建且开启“含ID”调试开关时保留它，发布构建不输出；验证回放显式 `includeBounds: true` 也不改变渲染。
- `convertedFrom`：既有转换器生成的来源证据，可能含 sourceImage/sourceBackgroundSize/sourceStyle/exportLayerId/rasterizedText。sourceStyle 是归一化样式，不保证为上游原文。手动复制按钮通过 `omitConvertedFrom: true` 在所有递归层级删除该字段；内部转换树、树消息与验证回放仍保留。
- `loopExpandedFrom`、`loopItemCount`、`loopTemplate`：现有循环展开或未展开模板标记。副本可能共享原始 ID，bounds 也不代表实际副本位置。
- `description`：面板备注，不因序列化改变内容；空值过滤规则见下节。
- `id`/`layerId`：可选调试标识；生产发布构建固定不输出，开发构建按用户开关。合成节点不伪造官方 ID。
- 未列出的已有字段不按白名单删除；只执行下述已存在的 replacer 规则。

## 精确序列化规则

1. 不排序键或孩子，不移除数值误差，不做结构归一化。采用原生 JSON.stringify；undefined/函数/非有限数值/toJSON/循环引用/BigInt 等遵循原生行为，错误不在 Core 中吞掉或改写成空 JSON。
2. 在**所有递归层级**删除 treeKey、className、prompt；手动复制还删除 convertedFrom（`omitConvertedFrom: true`，不改变内部转换树）；includeBounds 关闭时同样递归删除 bounds（复制按钮只在开发构建且“含ID”开启时保留，发布构建不保留）；includeNodeIds 关闭时同样递归删除 id、layerId。这也作用于嵌套元数据，不能改为只过滤节点本身。未显式传入 includeBounds 的调用方取编译常量：发布构建关闭、开发构建与 Node 测试开启。
3. 名为 value 的属性：非字符串保留；空字符串删除；去除首尾空白后以 `this.item.` 或 `this.item[` 开始的占位字符串删除。其它字符串原样保留，不删除 `item.name`、空白字符串或 `this.items.name`。
4. 名为 children 的属性：按既有 `.length` 真值决定是否保留。正常空数组被省略；其它层级的同名字段、字符串/array-like 的行为也保留，不在这里擅自纠正异常数据。
5. 名为 description 的属性：真值保留、假值省略，不在序列化阶段 trim。是否显示备注圆点是 UI 的另一项判断。
6. 内部树引用不改变。对象展开仅用于复制根，并非深克隆；不得在序列化器上添加节点编辑副作用。

## 远程资源提示

仅当根或有序后代满足下列任一条件时，在复制根 `_meta.instructions` 写入固定英文下载提示：

- type 为 image，且 src 或 value 是可识别的 http/https/协议相对 URL；识别时允许首尾空白、忽略协议大小写。
- style.background、style.backgroundImage 或 style['background-image'] 包含相应远程 url(...)。

提示原文：

> Download all remote images (including backgrounds) into the project and use local paths, not remote URLs.

保留其它根 `_meta` 字段，但覆盖已有根 instructions。未检测到远程图时保留已有 `_meta` 原值；不删除既有 instructions。后代 `_meta` 不自动新增或覆盖提示。不把文本中的 URL、data/blob URL、本地路径或动态占位当远程图片。

## 验证

`content_copy_formatter.test.js` 断言手动复制递归删除 convertedFrom、不修改输入树，并覆盖元数据/提示保留；`copy_bounds_debug.test.js` 按发布/开发两种编译常量核对 bounds 的保留与剔除。验证回放（validation-cache.js）显式传入 `includeBounds: true`，保持既有复制快照可复现；该字段不参与渲染。

浏览器 UI 夹具的剪贴板为 mock；真实安装扩展、真实设计复制链路仍需单独验收，不以合成夹具替代。
