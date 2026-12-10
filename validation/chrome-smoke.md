# 真实 Chrome 扩展冒烟清单

自动化测试使用模拟 DOM/Chrome API，不能以 `pnpm test` 或语法检查代替此清单。每次使用已授权测试设计，记录日期、OS/Chrome 版本、扩展版本/工作区摘要、设计 URL、操作步骤、预期/实际结果及证据路径。未执行项记为“未执行”，失败项按 [issue 模板](issue-template.md) 新建问题记录并关联证据，不能勾选通过。

## 前置条件

- 先运行 `pnpm build`（发布）或 `pnpm build:dev`（开发），在 `chrome://extensions/` 加载/重新加载对应的 `dist/chrome-extension-lanhu-helper/` 或 `dist/chrome-extension-lanhu-helper-dev/`；不得加载仓库根目录的 Manifest 模板。记录实际加载路径，刷新测试页并确认无扩展运行错误。
- 确认详情页 image/project、DDS iframe `version_id` 对应，面板根节点属于当前设计。尺寸相同不是身份凭证。
- 复制结果含私有设计数据，只保存至被忽略的验证目录，不把令牌、原始设计 JSON 或鉴权链接提交到 Git。
- 需要 JSON/截图比对时遵循 `validation/README.md`，新建案例，不覆盖历史证据。

## 必测链路

| 项目 | 操作与通过条件 | 本轮结果/证据 |
| --- | --- | --- |
| DDS iframe | 从详情页打开代码页；面板只显示正确稿件，图片数据迟到时不清除备注、折叠和选中 | 未执行 |
| 设计切换 | 同标签 A → B、B 加载失败、旧请求晚返回；均不显示/复制 A 作为 B；同设计重载仍可用。当前缓存未校验设计身份，须重点核验 | 未执行 |
| Worker 恢复 | 缓存当前设计后停止 Service Worker，再从面板触发补拉；恢复正确设计，不复活旧设计；关闭标签后缓存清理 | 未执行 |
| 复制 | 真实点击根/子节点复制，核对层级、零值文本、含 ID 开关及图片倍率/格式；剪贴板失败有提示 | 未执行 |
| 面板设置 | 正常重载保存倍率、格式和含 ID；受限存储下初始化使用默认值、改设置仍生效，不因读写异常中断 | 未执行 |
| 键盘/交互 | 检查展开、选择、备注、取消及焦点恢复；记录缺失的键盘支持 | 未执行 |

## 执行记录

此文件为通用清单，不表示已完成真实 Chrome 冒烟。每轮在独立记录中填写实际范围、结果及证据；未执行项不能视为通过。`pnpm check` 包含源码/TS 测试的类型检查、JS 语法/Biome 检查及 Node/Vitest 测试，不代替真实扩展验收。

扩展 UI 位于每文档 `#lanhu-helper-host[data-lanhu-owned="ui"]` 的 ShadowRoot（开发/验证包 open；正式包 closed）；面板、备注及 Toast 在该 root 内查询，蓝湖内容仍在 document 查询。检查宿主丢失恢复及旧回调归属，不把 Shadow 隔离误判为面板不存在。

## 自动化合成子集（非真实设计）

`pnpm build:dev` 后在专用 Chrome profile 中加载 `dist/chrome-extension-lanhu-helper-dev`，在合成路由 DDS 页上检查 Service Worker、content script、webRequest 捕获、`chrome.storage.session` 重载恢复、真实 `createImageBitmap`/`OffscreenCanvas` 位图像素证明、Shadow 面板和隔离世界标志。该合成子集不访问真实蓝湖，因此**不能**据此勾选上面的必测链路；真实设计冒烟仍需按本清单单独执行并记录。

`pnpm test:browser` 只运行合成页面上的异步 UI 行为测试，不加载安装扩展；通过不代表真实 Worker、安装扩展或真实设计验收。
