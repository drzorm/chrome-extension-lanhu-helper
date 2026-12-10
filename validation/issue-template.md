# 验证 issue 模板

每次验证在案例目录的 `issues.md` 中按此格式逐项记录；不在本文件填写实际问题。编号在案例内唯一，跨案例引用应带案例路径。

## 状态约定（与 GitHub Issues 一致）

- 状态仅使用 `open / closed`；`investigating / duplicate / accepted` 为可选标签，不是状态。
- 调查中、修复中或等待复测时保持 `open`，可加 `investigating` 标签；仅提交代码不能关闭为已完成。
- 修复及适用复测通过后记 `closed`，关闭原因为 `completed`。
- 明确决定不再处理时记 `closed`，关闭原因为 `not_planned`，须记录理由；重复问题加 `duplicate` 标签并关联原 issue，接受的特定残余风险或限制（不限字体）加 `accepted` 标签并记录用户授权。两者均不表示修复或案例自动通过。
- 复测失败时重新打开为 `open`。历史记录不自动迁移；本约定不授权向 GitHub 发布或同步问题。

## ISSUE-001：<标题>

- 类型：缺陷 / 优化建议
- 状态：open / closed
- 关闭原因（仅 closed 时填写）：completed / not_planned
- 标签（可选）：investigating / duplicate / accepted
- 优先级：P1 / P2 / P3
- 确认程度：已复现 / 待确认
- 归因：插件 / 渲染器 / 字体环境 / 资源 / 基准 / 未知
- 关联：历史案例 issue（没有则填无）
- accepted 依据（仅适用时填写）：用户授权来源/日期、案例/区域、环境参数、精确范围与不豁免项；不得放宽数值门槛、扩展到新缺陷或自动改历史 case。无明确授权不加 accepted 标签，判级仍按 [权威规则](README.md#验收规则2026-10-20)。

### 环境与复现

- 案例路径、设计稿 URL（不含鉴权信息）、代码版本及未提交改动：
- plugin.json / evidence/render-info.json、视口 / DPR / 字体 / 图片参数：
- 最小复现步骤：
- 节点树路径与相关 JSON 字段（不依赖可选 ID）：

### 预期、实际与证据

- 预期及依据（设计原图或其他明确约定）：
- 实际表现、影响范围和截图区域：
- 对比组目录（actual/ 或 actual-<区域名>/）、全图 T4/MAE、双方同坐标区域及 01-reference / 02-actual / 03-t0 / 05-t4 指标、差异/叠加证据路径（按实际取得填写，局部不代替全图）：
- 已确认事实：
- 原因假设与待排查项：

### 优化建议与验收

- 建议方向、可能收益与兼容风险（不在验证中实现）：
- 验收方法及所需回归测试：
- 修复循环记录（loop-validate-lanhu-json 专用；只读验证不适用）：候选文件/规则、影响面 diff、测试与回归、新案例与独立复核路径；未复测或未复核不得以 completed 关闭。
- 排除记录（仅 loop）：类别（unfixable / not-worth-fixing / not-recommended / accepted-risk / duplicate）、理由、证据、影响范围、用户是否接受；排除不等于修复或通过。
- 复测记录：新案例路径、结果与证据；未经适用复测不得以 completed 关闭；以 not_planned 关闭须另记决定及依据，不冒充修复完成。
