---
name: loop-validate-lanhu-json
description: 验证蓝湖助手 JSON 还原度并默认进入修复循环：发现问题后修改转换源码、新建案例复测，直到修复或触发停止条件。用户要求“修复循环 / loop / 发现问题就修并复测 / 修到通过”时使用；只验证或只读请求使用 validate-lanhu-json。
---

# 蓝湖 JSON 还原验证与修复循环

本 skill 复用 `validate-lanhu-json` 的完整验证流程，并在此基础上默认执行修复循环。先完整读取并遵守 [validate-lanhu-json SKILL](../validate-lanhu-json/SKILL.md)（范围、输入分支、固定命令、证据、独立复核、验收规则均不变），再读取 [validation/loop.md](../../../validation/loop.md) 的授权边界、轮次账本与停止条件。本文件只说明循环差异，不复制另一份验收规则。

## 默认行为

- 本 skill 被调用后默认进入循环：发现问题 → 确认归因为插件转换缺陷 → 修改转换源码/必要测试 → 新建案例复测 → 判定，直到修复或停止条件。
- 这是与 `validate-lanhu-json` 的唯一默认差异；后者保持只读，不修改转换代码。
- 用户明确说“只验证 / 只读 / 不要修复 / 不循环”时，改用 `validate-lanhu-json` 的只读流程，不启动循环。
- 用户点名 issue 或目标时只处理该范围；未点名时按本轮验证范围，不自动扩大。

WebMCP 故障单独记录，不据此修改转换规则。

## 排除

不能处理、不值得修复或不建议修复的 issue 可按 [loop.md](../../../validation/loop.md) §3.1 排除，不进入代码修改：

- **unfixable**：归因不是插件转换，或缺少可复现证据/环境、字体、资源、基准阻塞。
- **not-worth-fixing**：P3/纯外观、收益低于回归风险、只对单稿成立、实现成本明显超过收益。
- **not-recommended**：会引入大范围回归/过拟合/不可维护兼容分支；若需改公开契约/权限/验收规则/历史证据，按待决策处理。
- **accepted-risk**：用户已明确接受该残余风险；`duplicate` 为同根因已有 issue。

排除必须写账本类别、理由、证据、影响范围和是否接受风险；issue 按模板 `closed/not_planned`（`accepted` 标签需用户明确授权），或保留 `open/blocked` 等待条件。排除不是修复或通过，不计入 fixed；用户要求尝试时重新打开。P1/P2、跨契约/权限/安全/删除证据或用户偏好不明时先询问；不得用“不值得”静默压掉严重问题。

## 门禁命令

首次修改前把 issue 分类写入 `triage-spec.json`，用固定命令冻结；之后每次修改前/后把**本轮自己的**变更写入 `changed-files.json`，运行检查：

```powershell
pnpm validate:loop freeze '<loop目录>' '<triage-spec.json>'
pnpm validate:loop check '<loop目录>' '<changed-files.json>'
```

`freeze` 拒绝覆盖，校验 P1/P2、排除类别、`accepted-risk` 授权、`duplicate` 关联及证据字段；`check` 校验冻结哈希、允许路径（`src/core/conversion|style|source/**`、`tests/units|rules/**`，其余拒绝；`tests/fixtures|browser/**` 等夹具/浏览器目录明确拒绝）和至少一个 fixable issue。`ok:false` 或退出码非 0 立即停止，不继续改代码/复测。变更列表必须完整列出 loop 引入的 tracked/untracked 文件，不列已有用户改动和验证证据；工具只校验清单、不扫描 git，漏列不会被发现。

`triage-spec.json` 示例：

```json
{
  "scope": "本轮验证目标与 issue 范围",
  "issues": [
    { "id": "ISSUE-001", "title": "底部阴影缺失", "severity": "P1", "attribution": "conversion",
      "classification": "fixable", "evidence": ["validation/.../issues.md#ISSUE-001"] },
    { "id": "ISSUE-002", "title": "远程图片 403", "severity": "P3", "attribution": "resource",
      "classification": "excluded", "exclusionCategory": "unfixable",
      "reason": "远程资源不可控，转换器无法修复", "evidence": ["validation/.../issues.md#ISSUE-002"] },
    { "id": "ISSUE-003", "title": "公开 JSON 契约变化", "severity": "P2", "attribution": "conversion",
      "classification": "needs-decision", "decision": "是否允许改变公开契约",
      "evidence": ["validation/.../issues.md#ISSUE-003"] }
  ]
}
```

`needs-decision` 用 `decision`；`accepted-risk` 必须有 `userAuthorization`；`duplicate` 必须有 `duplicateOf`。`changed-files.json` 格式为 `{ "files": ["src/core/...", "tests/units/..."] }`。分类变化（如用户决定继续修复）时新建 loop 子批次并重新 freeze，不覆盖旧 triage。

## 循环约束

- 只改 `src/core/conversion/**`、`src/core/style/**` 等转换实现及对应测试；规则文本变更需另行请示；不改固定验证工具、渲染器、容差、验收规则、私有证据、用户设计或历史案例。
- 每轮先记录基线 issue 与证据，再修改；运行 `pnpm check`，按授权运行相关特征/浏览器测试，并构建。
- 用固定 `validation-compare.js json` 对上一版 `plugin.json` 做逐节点影响面 diff；预期外变化未解释前不建新案例。
- 每轮从同一目标/版本/来源模式新建案例，保留相同视口/DPR/字体/色彩；不复用旧截图/指标，最终候选按 [execution.md](../../../validation/execution.md) 做独立只读复核。
- 新案例 issue 记 `closed/completed` 才算修复完成；未复测或未复核不得关闭。
- 默认每 issue 最多 3 轮；同一假设连续 2 轮无改善、出现新回归、需要改验收规则/公开契约/历史证据、证据丢失或授权不清时停止并报告。
- 不提交、推送、发布，不上传私有设计；修复失败或回归必须保留证据，不隐藏、不把数值达标当验收通过。

## 执行入口

1. 按 `validate-lanhu-json` 完成范围选择、输入准备和首轮验证，产出 issue。
2. 读取 `validation/loop.md`，建立 `validation/YYYY-MM-DD/loop-<UUID>/loop.md` 账本；将 issue 分类写入 `triage-spec.json`，运行 `pnpm validate:loop freeze`；冻结失败或已有 triage 时停止。
3. 每次修改前/后运行 `pnpm validate:loop check`；`ok:false` 或退出码非 0 时停止，不继续改代码/复测。
4. 按下文「单轮循环」执行；每轮结束判定 fixed / open / regression / blocked / excluded。
5. 停止后交付 issue 状态（含 excluded）、每轮新案例、代码改动、测试/回归/影响面 diff、独立复核与未验证风险。

## 单轮循环

1. **门禁**：issue 有本轮证据，归因为插件转换，可在规则层通用描述；否则按 §3.1 排除或待决策，不修代码。
2. **基线**：保存案例、`plugin.json`、指标/截图/区域/探针、代码版本/工作区摘要。
3. **修复**：定位规则与短路顺序，按 [CONVERSION_RULES.md](../../../CONVERSION_RULES.md) 最小通用修改；补正例/反例测试；`pnpm check` + 相关特征测试 + 构建。
4. **影响面**：对比上一版与新版 `plugin.json`，逐节点解释变化。
5. **复测**：新建案例（缓存回归走 `validate:prepare`，真实扩展按 [acquisition.md](../../../validation/acquisition.md) 重新复制），同参数截图/比较，补目标区域证据。
6. **判定**：fixed（证据 + 数值 + 硬门槛 + 无新 P1/P2 + 检查/回归 + 独立复核）→ 新案例 issue `closed/completed`；否则 open / regression / blocked / excluded，记录下一轮假设、排除理由或停止原因。

## 与批次

活动中批次追加 `validate:batch event` 的 `replacesCaseDirectory` + reason，保留 plan/outcomes 和全部目标；已完成批次不重写，另建复测批次或独立案例。单稿每轮新建案例，旧案不改；需要复核时用 `validate:handoff` 等价冻结清单。

## 停止与交付

停止条件、账本模板、环境/上游/字体等不可修归因的处理，以 [loop.md](../../../validation/loop.md) 为准。最终按 [validation/README.md](../../../validation/README.md) 的权威规则判级；excluded 单列，不计入 fixed 或通过数；循环本身不是验收通过，不能把“已改代码”“T4 达标”“reviewer 无新增”单独写成通过。