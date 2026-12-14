# 真实 Chrome 扩展冒烟清单

自动化测试使用模拟 DOM/Chrome API，不能以 `pnpm test` 或语法检查代替此清单。每次使用已授权测试设计，记录日期、OS/Chrome 版本、扩展版本/工作区摘要、设计 URL、操作步骤、预期/实际结果及证据路径。未执行项记为“未执行”，依赖尚未在真实页面确认的假设、需人工冒烟核验的项记为“未验证”；失败项按 [issue 模板](issue-template.md) 新建问题记录并关联证据。以上均不能勾选通过。

## 前置条件

- 先运行 `pnpm build`（发布）或 `pnpm build:dev`（开发），在 `chrome://extensions/` 加载/重新加载对应的 `dist/chrome-extension-lanhu-helper/` 或 `dist/chrome-extension-lanhu-helper-dev/`；不得加载仓库根目录的 Manifest 模板。记录实际加载路径，刷新测试页并确认无扩展运行错误。
- 确认详情页 image/project、DDS iframe `version_id` 对应，面板根节点属于当前设计。尺寸相同不是身份凭证。
- 复制结果含私有设计数据，只保存至被忽略的验证目录，不把令牌、原始设计 JSON 或鉴权链接提交到 Git。
- 需要 JSON/截图比对时遵循 `validation/README.md`，新建案例，不覆盖历史证据。

## 必测链路

| 项目 | 操作与通过条件 | 本轮结果/证据 |
| --- | --- | --- |
| 标注页 | 从详情页停留在标注（不点代码）：面板出现且树与复制可用；点击节点提示定位需切到代码页；切到代码后标注页面板隐藏、DDS 面板出现；返回标注不出现双面板 | 未验证 |
| DDS iframe | 从详情页打开代码页；面板只显示正确稿件，图片数据迟到时不清除备注、折叠和选中 | 未执行 |
| 设计切换 | 同标签 A → B、B 加载失败、旧请求晚返回；均不显示/复制 A 作为 B；同设计重载仍可用。当前缓存未校验设计身份，须重点核验 | 未执行 |
| Worker 恢复 | 缓存当前设计后停止 Service Worker，再从面板触发补拉；恢复正确设计，不复活旧设计；关闭标签后缓存清理 | 未执行 |
| 复制 | 真实点击根/子节点复制，核对层级、零值文本、含 ID 开关及图片倍率/格式；剪贴板失败有提示 | 未执行 |
| 面板设置 | 正常重载保存倍率、格式和含 ID；核对关闭后图标贴在面板的四个角之一、反复打开/关闭图标不动、空间足够时面板打开与图标共用一个内角，窄窗口下检查面板贴边后图标不漂移、收起状态重建后首次展开仍有动画且高度受可用空间限制，拖动图标/标题栏后图标仍回到面板的角；重载及缩小窗口后两者仍在视口内；受限存储下初始化使用默认值、改设置仍生效，不因读写异常中断 | 未执行 |
| 键盘/交互 | 检查树只保留一个 Tab 停靠点、↑/↓/Home/End 在行间移动、←/→ 折叠与进入子行、Enter/空格选中、开关不进 Tab 序列；备注弹窗的取消/Esc 关闭与焦点回到节点；重开按钮的键盘激活；记录仍缺失的键盘支持 | 未执行 |

检查标注页与代码页切换时，按 `dds.lanhuapp.com` 主机名和 iframe 实际可见性判断面板归属，不依赖元素 ID。

## WebMCP 只读冒烟

1. 使用[测试配置](../README.md#webmcp-只读共享实验性)，在顶层标注页和对应独立 DDS 页分别核对设计身份与图片设置，等待结构树加载。
2. 用 Chrome DevTools MCP `evaluate_script` 指定 `pageId`、`sourcePath`（`scripts/validation/validation-webmcp-page.js` 的绝对路径）和 `format: "function"`，不传元素。两页均须返回 `ok: true`，检查工具间的节点数、分页、搜索过滤、父子与同级关系、子树导出一致性。用真实文案（无文案时用备注）验证搜索命中，并在另一分支排除该节点。脚本从完整树按前序选取首个多子节点的分支，不受大纲深度限制。无分支时将兄弟关系等缺少样本的检查列入 `skipped`，未覆盖的检查不算通过。只记录摘要，不保存设计内容、资源链接或临时引用。
3. 选中节点，核对默认上下文，并比较 `target: "selection"` 与按对应 `nodeKeys` 导出的首项。同一设计仅改变缩放等无关参数时引用保持有效；换稿后旧引用应失效，独立 DDS 版本未确认时不可读取旧稿。
4. 脚本检查页面原生 WebMCP，不替代客户端专用命令、剪贴板或还原验收。需验证客户端时，另测 `list_webmcp_tools` 和 `execute_webmcp_tool`。

## 执行记录

此文件为通用清单，不表示已完成真实 Chrome 冒烟。每轮在独立记录中填写实际范围、结果及证据；未执行项不能视为通过。`pnpm check` 包含源码/TS 测试的类型检查、JS 语法/Biome 检查及 Node/Vitest 测试，不代替真实扩展验收。

扩展 UI 位于每文档 含 `[data-lanhu-overlays]` 阴影节点的 `lanhu-helper` 的 ShadowRoot（开发/验证包 open；正式包 closed）；面板、备注及 Toast 在该 root 内查询，蓝湖内容仍在 document 查询。检查宿主丢失恢复及旧回调归属，不把 Shadow 隔离误判为面板不存在。

## 自动化合成子集（非真实设计）

`pnpm build:dev` 后在专用 Chrome profile 中加载 `dist/chrome-extension-lanhu-helper-dev`，在合成路由 DDS 页上检查 Service Worker、content script、webRequest 捕获、`chrome.storage.session` 重载恢复、真实 `createImageBitmap`/`OffscreenCanvas` 位图像素证明、Shadow 面板和隔离世界标志。该合成子集不访问真实蓝湖，因此**不能**据此勾选上面的必测链路；真实设计冒烟仍需按本清单单独执行并记录。

`pnpm test:browser` 在合成页面测试异步 UI 和 WebMCP，不加载安装扩展。
