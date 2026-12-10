# 固定批次、复核交接与性能记录

批次/交接管理只处理明确输入的本批计划和本地证据，不选择设计、不自行采集或联网、不启动 reviewer、不自动判级。measure 仅显式调用原固定工具；截图工具仍可能加载输入中的远程资源，不能称为资源离线化。仅优化流程时不得执行真实设计验证。旧批次仍按原格式读取，不自动迁移、接管或覆盖历史文件。

## 1. 冻结已经选定的目标

先按 skill 确定范围、随机证据（若适用）、缓存团队/版本及倍率适用性。将本轮已选目标写入一个新的私有 spec JSON；spec 不得放入 Git。下面是格式说明，不是可执行目标：

```json
{
  "selection": { "method": "explicit", "reason": "用户指定的目标" },
  "targets": [
    {
      "name": "实际设计名",
      "url": "实际 HTTPS 蓝湖设计详情 URL",
      "teamId": "已确认团队ID或省略",
      "versionId": "已确认版本ID或省略"
    }
  ]
}
```

`selection.method` 为 explicit / default / manifest-all / random。random 还须记录实际 `seed`（安全整数）与 `powershellVersion`；工具只冻结已抽中的顺序，**不执行随机选择，也不证明选择方法正确**。其它选择说明、候选数、targets 清单哈希等放 selection 中保留。省略可选身份字段而不是填占位符；版本未指定会在交接中显示 PLAN_VERSION_UNSPECIFIED，不声称完成计划版本核验。

```powershell
# $batch 为新的 validation/YYYY-MM-DD/targets-<UUID> 路径；父目录必须已经存在。
pnpm validate:batch init $batch $spec
```

拒绝已有目录（即便空目录）、重复 project/image、URL 与显式身份冲突、非法详情路由、团队冲突。init 还会按设计/版本预检本地缓存团队：若只有 `no-team`/`team-unconfirmed` 快照而 spec 写了 `teamId`，立即拒绝 `SPEC_TEAM_UNCONFIRMED_CACHE`（省略计划 teamId，团队在 prepare 用 `--confirm-team` 显式确认并记录在案例）；缓存团队与计划 teamId 不一致时拒绝 `SPEC_TEAM_CONFLICT_CACHE`；无缓存不视为冲突，由采集/prepare 核验。成功创建：

- `plan.json`：固定顺序、URL/身份、选择说明、spec 路径/SHA256、创建时间及规则版本。
- `outcomes.jsonl`：初始为空，后续只追加阶段事件。
- `batch-state.json`：plan/outcomes 摘要以及工具生成文件的所有权/摘要账本。

部分初始化失败保留现场，不删除重建；不从其它日期寻找“可用批次”。spec 后续变化不重新选择目标，原 spec 哈希仍保存在 plan。该哈希不是对选择依据的语义审计。

## 2. 追加进度与显式换案

事件文件格式：

```json
{
  "projectId": "实际项目ID",
  "imageId": "实际设计ID",
  "stage": "prepared",
  "caseDirectory": "实际案例绝对路径",
  "blocked": false
}
```

```powershell
pnpm validate:batch event $batch $eventJson
```

- stage 是小写开头、只含小写字母/数字/连字符的阶段名；事件不是验收状态，不覆盖 case.status。
- 尚未建案的阻塞可省略 caseDirectory，但 `blocked:true` 必须有非空 `reason`；目标仍留在分母。
- 已绑定案例后，后续事件可省略路径以沿用当前案例。工具验证 case 与计划的 project/image，以及已指定的 team/version；源缓存/采集身份也必须与 case 一致。
- 新尝试必须显式写新 caseDirectory、`replacesCaseDirectory`（上一案例绝对路径）及 reason；旧事件保留，不把重试统计成新设计。
- 发现计划/进度被改写、不可变归档消失/变更就阻塞，不搜索、不重建。状态账本是误写防护，不是防恶意篡改的签名认证。

## 3. 结构化阶段与固定命令计时

`pnpm validate run $case --summary` 和 `summary` 返回：

- `stage`：acquire / render / reference / screenshot / compare / review / blocked。
- `blocked`、`reasonCodes`、`allowedActions`：工具推进条件；不是验收决定。
- `next`：给人看的说明，不应由编排解析中文字符串。

**退出码为0仅表示这次命令成功执行；返回 blocked 仍不可推进。** 自动完整性门禁不代替首稿环境/色彩控制点、逐稿资源和双方目视。人工门禁未完成时，即便 allowedActions 包含 compare，也不表示环境验收完成；像素比较可作诊断，不得据此扩量或判 passed。

正常链路仍为 prepare/capture → run → screenshot → run。需要记录固定命令耗时时，用 measure 包装当前步骤，而不是把包装器与原命令各执行一次。请求格式：

```json
{
  "projectId": "实际项目ID",
  "imageId": "实际设计ID",
  "caseDirectory": "实际案例绝对路径",
  "tool": "workflow",
  "action": "run",
  "args": ["--summary"]
}
```

```powershell
pnpm validate:batch measure $batch $commandJson
# 检查 $LASTEXITCODE、返回 blocked，以及存在时的 state.stage / state.allowedActions。
```

- tool=workflow 仅支持 run/summary/status/render/compare/results，不开放任意脚本、shell 或 serve。args 仅允许 --summary 和 compare 的合法组名；参数组合仍由原 CLI 校验。
- tool=screenshot 时省略 action，args 为既有 --chrome/--width/--height/--dpr/--timeout 参数；仅当阶段允许 screenshot 才调用原截图工具。倍率、Chrome 与环境适用性须已确认。
- 包装器用当前 Node 启动固定脚本，单次最长180秒、输出上限1MiB，无重试或 CLI 回退；异常/失败保留原工具证据与批次输出。子命令非0退出会传播失败；子命令0但 state.blocked 时也记录阻塞；需要结构化状态却解析不到时同样阻塞，不能继续。
- 启动/结束 UTC 时间及单调时钟 durationMs 标记 fixed-command；原始 stdout/stderr/退出码仅存一份 `evidence/tool-output-<UUID>.json`，终端返回阶段与有限尾部。事件和产物均关联本批目标。
- 包装器不自动执行下一阶段、不负责 prepare/真实 MCP 采集计时，也不绕过首稿预检。

Reviewer 或其它阶段可在 event 中提供宿主实际区间与计数：

```json
{
  "projectId": "实际项目ID",
  "imageId": "实际设计ID",
  "stage": "review",
  "timing": {
    "startedAt": "2026-01-01T00:00:00.000Z",
    "finishedAt": "2026-01-01T00:00:02.000Z",
    "toolCalls": 4,
    "retries": 0
  }
}
```

以上时间仅说明 UTC 格式，不得复制成实际结果。同一次批量 reviewer 运行只在一条事件中记录计时/调用数，并用 reason 关联 handoffId/runId；其它目标的完成事件不重复计数。手工提交的计时一律标 caller-recorded；工具重新计算时间差，不接受伪造 fixed-command 来源。未知调用数/重试数省略，不补0。记录区间可并行重叠，耗时之和不等于墙钟耗时。

## 4. 创建不可变复核交接清单

主检完成后，将指定目标写入交接请求：

```json
{
  "targets": [
    {
      "projectId": "实际项目ID",
      "imageId": "实际设计ID",
      "regions": ["全图", "已补证的关键区域"],
      "acceptedLimits": ["本案已确认的接受范围及依据；没有则省略"],
      "sourceFiles": ["与背景图转CSS候选直接关联的已有源文件绝对路径；没有则省略"]
    }
  ]
}
```

```powershell
pnpm validate:review handoff $batch $handoffJson
pnpm validate:review verify $batch $handoffId
```

返回新的 handoffId 与 `review-manifest-<handoffId>.json`。工具只从本批事件绑定的当前案例生成清单，记录实际身份/版本、双方图像、范围、摘要、已提供源文件及逐文件 SHA256。

- 同时生成 `evidence/review-digest-<handoffId>.md`（机器事实摘要：身份、指标、区域/探针表、源文件、gaps；不内嵌原始大文件），并冻结其哈希与案例 `evidence/probes-*.json` / `regions-*.json` 摘要；verify/archive 会拒绝被变更的摘要或 digest。

- 致命交接错误：目标错配、重复目标、案例/双方图/输入/报告/issues 缺失、现有核心证据已阻塞。禁止启动注定缺图或错稿的复核。
- 可带入复核的缺项：未指定计划版本、实际版本未知、无 headless 回执、色彩待核验、主比较尚未完成、未提供 CSS 源证据；逐项列 gaps，不替这些项目补 true，不因此授权 passed。
- sourceFiles 必须存在且为明确绝对路径；不扫描仓库或下载资源。背景图转 CSS 先做候选筛查，仅对候选读已提供来源；深层证明进入独立修复/优化任务，证据不足记候选待确认，不阻塞其它已完成检查。
- 复核期间冻结清单涉及的 case/report/issues、图片、指标、回执、源文件；另一目标仍可继续。verify 检查清单、文件和当前案例绑定，证据变化/新增关键回执需新的交接，不原地改清单。
- hash 一致不证明已目视或来源真实。Reviewer 只读清单和精确文件，不能执行 verify/重算哈希；由主 agent 在交接前和收取结果时调用固定工具。

输出按 [execution.md](execution.md) 的统一格式：coverage、confirmedIssueIds、disputedIssues、newFindings、cssCandidates、gaps、suggestedStatus。已确认发现引用 issue ID；不重复整份报告，也不把“无新增发现”当作完成全部检查。图片不可读必须 visualReviewCompleted=false。

## 5. 单份持久归档与人工处理

收到原生完成通知后，先核验冻结证据未变，再提供 archive 请求：

```json
{
  "handoffId": "上述交接ID",
  "runId": "宿主真实run-ID",
  "outputFile": "宿主原始回复文件的绝对路径"
}
```

能核验实际模型时可增加 model，否则省略；不填主 agent 模型或默认值冒充 reviewer。

```powershell
pnpm validate:review archive $batch $archiveJson
```

工具复核冻结文件后，将原始输出**逐字节复制一次**到本批 `evidence/independent-review-<runId>.md`，另写 `review-archive-<handoffId>.json` 保存 SHA256、模型、run ID 与案例关联。空输出、重复归档、缺失源文件或变更证据均拒绝；不写任何案例，不解析回复自动验收。宿主 artifact 保留为宿主管理的运行产物，本批副本才是报告的持久引用，不能只依赖宿主临时路径。

归档完成后，主 agent 才更新 case/report/issues，逐项记录确认/分歧处理与首命中条件；每稿仅链接批次内同一原始输出，不再复制全文。归档后的人工报告变化不要求改历史 manifest；旧 manifest 记录交接时快照，不是最终报告快照。

## 6. 固定模板刷新与性能边界

```powershell
# 人工处理完成后，每个变化案例用既有 validate results 刷新一次。
pnpm validate:batch refresh $batch
```

工具只生成本批 report.md/index.html，不刷新或修改案例；按冻结顺序保留全部目标，分开统计记录状态、当前主比较、数值筛选、缓存来源及未尝试。缺失案例保留 blocked 和原因，失效指标不计数值达标，不扫描其它批次选最好结果。原记录 passed 也不被自动背书或改写；警告保留在 report/返回值中。

采用 `batch-index.template.html`，转义名称/属性、编码相对路径，预览只引用已有实际截图，入口仅在文件存在时输出，并检查预览及全部生成链接。自动生成的 report/index 若被人工修改会拒绝覆盖；额外批次说明另存 notes.md，存在时自动添加顶部导航，不混入自动快照。

report 和返回值的 performance 含性能数据：已计时/未计时事件数、已记录区间跨度 observedSpanMs、区间耗时之和 sumDurationMs、固定命令数量 fixedCommandCount、调用方报告的调用数/重试数、成功 report/index 刷新次数 reportRefreshCount 及阶段明细 stages。未知不推断；这不是整个模型会话的完整工具调用/墙钟统计，也不自动宣称任何提速倍数。真实性能结论留待下一次获授权批次测量。

## 并发、恢复与保护

批次写入用独占 `.batch.lock`；已有锁立即失败，不轮询。正常只释放本次创建的锁。崩溃遗留锁、部分输出、状态账本不一致均保留现场，请求人工确认后恢复，不自动删锁、重建或接管旧文件。源输入、历史缓存/截图/指标永不覆盖。目录和 SHA256 保护用于防误用，并非跨进程事务或防恶意篡改保证。
