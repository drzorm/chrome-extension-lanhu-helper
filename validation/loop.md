# 验证修复循环（loop）

本流程只由 `loop-validate-lanhu-json` 使用；`validate-lanhu-json` 保持只读，不修改转换代码。进入本流程后，发现问题先确认归因，再修改转换源码并用新案例复测，直到修复或触发停止条件；不能处理、不值得修复或不建议修复的 issue 先按 §3.1 排除，记录原因后继续处理其它 issue，不无限尝试。用户**明确不允许循环**（如“只验证 / 只读 / 不要修复 / 不改代码 / 仅记录”）时退回只读；未点名目标/issue 时按本轮验证范围，不自动扩大。

## 1. 授权边界

本技能授权覆盖本轮验证目标中归因为插件转换的缺陷修复；用户明确禁止循环时该授权不生效。循环内可以：

- 修改 `src/core/conversion/**`、`src/core/style/**` 等转换实现及对应测试；
- 增加正例/反例测试；实现与现有规则不一致时，同步更新转换规则文档（规则文本本身需要改变时另行请示）；
- 重建开发包/发布包，并在新案例中复测。

循环内不可以：

- 修改固定验证工具、渲染器、像素/几何算法、容差、验收规则或历史证据；
- 删除/放宽断言、排序输出、删除字段，或按特定设计 URL/名称/ID 白名单规避差异；
- 修改用户设计、蓝湖数据、私有缓存、日期归档，或旧案例的 `case/plugin/actual/evidence`；
- 提交、推送、发布、上传私有设计或调用外部 AI 服务；
- 用旧截图/旧指标冒充新轮次，或把数值达标直接写成 passed。

授权不明确、修复需要改变公开输出契约/权限，或需要删除历史证据时暂停请求确认。

## 2. 建立循环账本

在本机日期下新建 `validation/YYYY-MM-DD/loop-<UUID>/`（拒绝覆盖），至少写 `loop.md`。账本引用而不复制私有证据；不把设计原文、鉴权 URL 或截图内容贴进公开文件。

模板：

```markdown
# 修复循环 <UUID>

- 创建时间（UTC）：
- 用户授权原话与范围：
- 规则版本 / 显式覆盖：
- 基线批次 / 案例（绝对路径）：
- 代码起点（HEAD、工作区摘要；未知写未知）：
- 目标身份、URL、版本、视口/DPR/字体/色彩/图片参数：
- 来源模式：raw-cache-regression / real-extension

## Issue 台账

| Issue | 优先级 | 归因 | 基线证据 | 状态 | 轮次 | 结论/排除理由 |
| --- | --- | --- | --- | --- | --- | --- |

## 轮次

### Round 1

- 目标 issue 与已确认事实：
- 根因假设与规则依据：
- 改动文件、规则/短路顺序影响：
- 测试与影响面 diff：
- 新案例、复测指标/区域/探针：
- 双方目视与独立复核：
- 结论：fixed / open / blocked / regression / excluded；下一步：

## 停止与交付

- 停止原因、未解决项、证据路径、未验证风险：
```

### 2.1 Triage 冻结与文件门禁

首轮 issue 分类写入 `triage-spec.json`，用固定命令冻结：

```powershell
pnpm validate:loop freeze '<loop目录>' '<triage-spec.json>'
```

`freeze` 写入 `triage.json` 与 `triage.lock.json`，拒绝覆盖；校验 P1/P2、排除类别、`accepted-risk` 授权、`duplicate` 关联和证据字段。

修改后、复测前把本轮自己的变更写入 `changed-files.json`，运行：

```powershell
pnpm validate:loop check '<loop目录>' '<changed-files.json>'
```

`check` 验证冻结哈希、路径白名单（`src/core/conversion/**`、`src/core/style/**`、`src/core/source/**`、`tests/units/**`、`tests/rules/**`）和至少一个 fixable issue；`tests/fixtures/`、`tests/browser/` 等夹具/浏览器目录拒绝；`ok:false` 或退出码非 0 时停止，不继续改代码/复测。`changed-files.json` 必须完整列出 loop 引入的 tracked/untracked 文件，不列用户已有改动和验证证据。`check` 只校验清单，不扫描 git；漏列不会被工具发现，生成时用 `git status --porcelain` 对照。

`triage-spec.json` 最小格式：

```json
{
  "scope": "本轮范围",
  "issues": [
    { "id": "ISSUE-001", "title": "问题", "severity": "P1", "attribution": "conversion",
      "classification": "fixable", "evidence": ["case/issues.md#ISSUE-001"] },
    { "id": "ISSUE-002", "title": "不可修资源", "severity": "P3", "attribution": "resource",
      "classification": "excluded", "exclusionCategory": "unfixable",
      "reason": "远程资源不可控", "evidence": ["case/issues.md#ISSUE-002"] },
    { "id": "ISSUE-003", "title": "契约变化", "severity": "P2", "attribution": "conversion",
      "classification": "needs-decision", "decision": "是否允许改变公开契约",
      "evidence": ["case/issues.md#ISSUE-003"] }
  ]
}
```

`changed-files.json` 格式为 `{ "files": ["src/core/...", "tests/units/..."] }`。`needs-decision` 必须用 `decision`；`accepted-risk` 必须有 `userAuthorization`；`duplicate` 必须有 `duplicateOf`。分类变化（如用户决定继续修复）时新建 loop 子批次并重新 freeze，不覆盖旧 triage。

旧案例、旧批次和冻结交接清单保持不变；需要关联时在账本和**新案例**中引用路径/issue ID。活动中批次的新案例用 `validate:batch event` 的 `replacesCaseDirectory` + reason 记录，不重写 plan/outcomes。

## 3. 入口门禁：修复、排除或待决策

进入修复前逐项确认：

1. 目标 issue 有本轮证据（双方图、节点路径、T4/区域/探针或几何），不是仅凭历史报告或全图比例；
2. 归因是**插件转换**，不是渲染器、字体环境、远程资源、基准、截图环境或未知；
3. 去掉该设计特有名称/ID/URL 后，能在规则层描述通用条件；
4. 修复不依赖放宽阈值、改输入或改固定工具；
5. 用户未明确禁止修改转换代码；若明确禁止，停在只读验证并给出修复建议。

归因为渲染器/字体/资源/基准/环境时，不用源码“修复”冒充解决；按下方 §3.1 排除，循环可继续处理其它 issue。

### 3.1 排除与待决策

先给每个 issue 分类，再决定是否进入修复：

- **fixable**：满足上述 1–5，进入本轮修复。
- **excluded**：记录 `excluded`，不修改代码；常见类别：
  - `unfixable`：归因不是插件转换（渲染器/字体环境/远程资源/基准/截图环境/未知），或缺少可复现证据；
  - `not-worth-fixing`：P3/纯外观、收益低于回归风险、只对单稿成立、实现成本明显超过收益；
  - `not-recommended`：会引入大范围回归、过拟合、不可维护的兼容分支；若需要改变公开输出契约/权限/验收规则/历史证据，按 `needs-decision` 先确认；
  - `duplicate`：同根因已有 issue；`accepted-risk`：用户已明确接受该残余风险或限制。
- **needs-decision**：P1/P2、公开契约/权限/安全/删除证据，或用户偏好不明；暂停请求确认，不擅自排除。`not-worth-fixing`/`not-recommended` 若影响用户可见优先级或残余风险，也先确认（用户已明确授权本轮自行排除时除外）。分类冲突时 `needs-decision` 优先；P1/P2 不得因 `unfixable`/`not-worth-fixing` 静默排除。

排除不是修复，也不是通过：账本记录类别、理由、证据、影响范围、是否用户接受；issue 按模板 `closed/not_planned`（`accepted` 标签仅在用户明确授权时添加），或保留 `open/blocked` 等待外部条件。排除项保留在最终统计和风险披露中，不计入 fixed；用户随后要求尝试时，重新打开并进入修复。

## 4. 单轮流程

### 4.1 冻结基线

保存本轮基线：案例绝对路径、`plugin.json`、`actual/` 指标与截图、相关区域/探针/几何、issue ID、代码版本/工作区摘要。后续不覆盖这些证据；每轮新建案例。

### 4.2 修复候选

- 先定位规则与短路顺序，按 [CONVERSION_RULES.md](../CONVERSION_RULES.md) 和现有架构做最小通用改动；不顺带重构、不改变无关输出、不新增投机抽象。
- 保持访问器读取次序、条件门禁、绑定/循环语义和数值精度；不得为类型收窄提前缓存几何。
- 增加能证明该条件的正例与反例测试；修复若只对某个设计成立，视为过拟合，退回重新分析。
- 修改前/后运行 `pnpm validate:loop check`；`ok:false` 或退出码非 0 时停止，不继续修改。
- 运行 `pnpm check`（typecheck + lint + test），并按需运行相关浏览器/特征测试；构建通过后才能进入复测。
- 行为/转换规则类改动必须保留并补充特征测试；不得用循环绕过既有断言。

### 4.3 影响面 diff

用固定 `validation-compare.js json` 比较**上一版 `plugin.json` 与本轮生成结果**，逐节点列出新增/删除/修改及原因；预期外变化、规则顺序变化或无关设计变化未解释前，不建新案例、不宣布修复。影响面 diff 与 `validate:loop check` 都通过后才建新案例。

### 4.4 新建案例复测

- 每轮从同一目标/版本/来源模式新建案例（缓存回归走 `validate:prepare`；真实扩展按 [acquisition.md](acquisition.md) 重新复制）；不复用上一轮截图、指标或 render。
- 冻结相同视口、DPR、字体、色彩、图片倍率/格式；参数变化另建对照，不算修复收益。
- 按固定链路 `run --summary → screenshot → run --summary`，检查退出码、stage、blocked、reasonCodes；再核验双方全图与关键区域、资源/字体/色彩/缩放。
- 对目标 issue 使用同坐标区域/探针/文字片段/图像审计等固定补证；引用新案例证据，不引用旧案例。
- 复测至少覆盖：原 issue 区域、原批次中受影响的目标，以及授权范围内的回归样本；不得只挑改善稿。
- 最终候选按 [execution.md](execution.md) 做独立只读复核；中间轮可只做机器与人工主检，但未复核轮不得判 passed 或关闭 issue。独立复核不可用时记录缺项，issue 不得以 completed 关闭。

### 4.5 判定

- **fixed**：目标 issue 的视觉/几何/内容证据确认消失或达到本轮约定；T4/MAE 与硬门槛完成；无新增 P1/P2；`pnpm check`、回归、构建通过；最终候选独立复核完成。新案例 issue 记 `closed / completed` 并链接旧 issue；旧案例不自动改写，用户要求同步时只追加复测链接/关闭状态，不改其证据。
- **open**：修复未生效或证据不足；保留 `open`（可标 investigating），记录负结果与下一轮假设。
- **regression**：引入新缺陷或预期外输出；登记新 issue，优先修复或回退本轮候选后再判定；不得隐藏或把回归算作原 issue 的收益。
- **blocked / not_planned**：环境、上游、资源、字体或无法安全修复；按 issue 模板记录理由与所需配合；accepted 仅在用户明确授权时使用。
- **excluded**：按 §3.1 记录类别与理由，不进入修复/复测，不占用后续轮次；不得写成 fixed/passed，最终报告单列。

## 5. 循环停止与交付

默认每个 issue 最多 **3 轮**；用户可显式指定更少/更多。还须在以下条件停止并交付：

- 同一假设连续 2 轮无改善，或修复只对单稿有效（过拟合）；
- 新回归未能在本轮修复，或修复需要改变验收规则/公开契约/历史证据；
- `validate:loop check` 失败，或改动超出白名单；
- 证据丢失、疑似并发写入、环境共性失败或授权不清；
- 所有可修 issue 已 fixed，其余已明确 excluded/blocked，无其它可验证假设；
- 达到目标/预算，无更多可验证假设。

交付内容：原 issue 状态、fixed/open/blocked/regression/excluded 统计、每轮新案例与指标链接、代码改动与测试/回归结果、影响面 diff、独立复核归档、未验证风险。排除项必须列类别/理由/证据/是否接受风险，不得把 excluded 混入 fixed 或通过数。不得把“启动成功”“T4 达标”“已改代码”或“reviewer 无新增”单独写成验收通过；最终判级仍按 [README 验收规则](README.md#验收规则2026-10-20)。

## 6. 与批次/单稿

- 活动中批次：保留 plan/outcomes 与全部目标；新案例按 [batch.md](batch.md) 追加替换事件，阻塞/未尝试仍在分母。
- 已完成批次：不重写旧批次；为复测新建批次或独立案例，最终汇总引用新证据。
- 单稿：每轮新建案例，旧案不改；需要复核时用 `validate:handoff` 的等价冻结清单。
- 历史批次：不自动迁移、不接管旧循环、不删除 loop 账本；复测失败重新 `open`，历史记录保留。