## 人工复核清单

以下为人工记录，不是自动验收。规则版本及本轮显式覆盖约定见 case.json / 本报告；未检查填“未完成”，不能凭低 T4、diffBounds 或 loaded 代填通过。

| 检查项 / case.review 字段 | 结果 | 证据与范围 |
| --- | --- | --- |
| 参考图已目视 referenceViewed | 未完成 | 参考图路径、全图及实际查看的关键区域 |
| 实际图已目视 actualViewed | 未完成 | 实际图路径，与参考图同坐标对应 |
| 检查区域 regions | 待填写 | 至少列全图与关键区域；局部记录 x/y/width/height，不能替代全图 |
| 必要环境 environmentVerified | 未完成 | 来源/身份、协议、视口、DPR、browserZoom、字体检查及资源加载证据；visualScale=1 不单独证明浏览器缩放100% |
| 硬门槛 hardGatesVerified | 未完成 | 尺寸/区域/底色、内容/换行/裁剪/布局；关键块≤1 CSS px 的依据和无法测量项 |
| issue 记录已完成 issuesReviewed | 未完成 | issues.md 非待评估模板；列未解决 P1/P2、accepted 的接受依据与精确范围 |

- 默认 headless 的 browserZoom 子项引用 `evidence/headless-capture.json`：记录 `browserZoomVerified`、`zoomVerification.method` 及 before/after 的 `cssVisualViewport.zoom/scale`，核对视口与坐标门禁；成功取证无需再次人工测同一进程的原生缩放。此项不替代其它环境核验，旧回执不补写证据。
- 同时复核文字、按钮、Logo、二维码、照片、颜色、边框、阴影、圆角、遮罩与层叠覆盖；记录差异，不根据设计图修复输入。
- 已接受纯字体差异须引用一次有界检查的证据；glyph 未知不等于文字内容/换行/尺寸可以不检查，也不泛化豁免其它颜色或绘制问题。
- 明显色偏记录固定工具同坐标采样、JSON 字面颜色和环境对照；未隔离原因写未知，不擅自认定插件缺陷或 accepted。
- case.review 的布尔值：true=人工已确认该项完成（hardGatesVerified 还表示全部硬门槛满足），false=已确认不满足/未完成，null=未记录；regions 为非空字符串数组。只在实际核验后填写，不为了消除工具警告补 true。
- issuesReviewed 仅表示 issue 文档已评估，不表示无 P1/P2。工具只检查清单形态，不解析 issue 正文自动判级；人工必须按权威规则的有序决策表判级。

### 本轮判级记录

- 规则版本 / 适用范围及显式覆盖约定（无覆盖则填仓库默认）：
- 全图 T4 / MAE 数值条件：未完成。
- 硬门槛、必要证据、未解决 P1/P2：待核验。
- accepted 项及用户接受依据/范围（不能替代数值门槛）：待核验。
- 按有序决策表命中的首个条件、人工结论及证据：待核验。
- 核验人及实际完成时间：未记录。

### 本轮 subagent 独立复核

- reviewer / 实际模型与run ID（不能核验则写未知）：
- 冻结交接的案例/证据范围、输出归档路径：
- visualReviewCompleted、实际读取的双方图片与区域（图像不可读须明确false）：
- 证据审计缺项、主要发现、分歧及主agent处理依据：
- 实际进度：未执行 / 运行中 / 已复核 / blocked；未执行或连接失败不写已完成，不用主agent自查冒充独立复核。执行边界见 validation/execution.md。

### Reviewer 统一输出结构

这是 reviewer 输出字段的唯一定义。每稿必须返回以下七组，空组写无或未检查，不省略，不把主检报告完整复制到回复。默认 visual+evidence；显式单模式任务由主 agent 汇合覆盖，未分配部分不得代填完成。

| 字段 | 必须说明 |
| --- | --- |
| coverage | 任务模式、project/image/version、案例绝对路径、已读文件/双方图像及区域；分别记录 visual、evidence、背景图优化审查（CSS / SVG）为已完成/部分完成/未检查/blocked 及未检查范围。visualReviewCompleted 仅在双方全图及必要关键区域目视完成时为 true，不代表整个复核完成；图像不可读须 false |
| confirmedIssueIds | 已独立确认的主检 issue ID；正文不重复。未验证不能列为已确认，无新增不代表已确认；空列表不代表原问题不存在 |
| disputedIssues | 原 issue ID、分歧事实、证据路径及置信度；不直接改原记录 |
| newFindings | 新事实、节点/区域、影响、证据、归因置信度与 issue 草案；严重发现不得省略 |
| cssCandidates | 背景图优化审查（CSS / SVG）的已查节点/区域、未覆盖范围及原因、候选和证据等级；先筛查再核验，仅对明确候选读取已提供源证明。未提供证明记待确认；无候选仅指实查范围，不表示全稿穷尽 |
| gaps | 缺失证据、阻塞和需要主 agent 用固定工具补充的具体检查 |
| suggestedStatus | 建议状态与权威有序决策表首命中条件及证据；已确认硬失败优先建议 failed，即使其它证据缺失。仅在未命中硬失败且必要证据不足时建议 pending/blocked；主 agent 最终判级 |

新多稿批次交接/校验/归档命令见 [batch.md](batch.md)，每稿只链接批次内同一份原始输出和归档回执。无批次的新单稿无需创建批次、plan 或 manifest，使用 [execution.md「无批次单稿交接与归档」](execution.md#无批次单稿交接与归档) 的等价冻结清单，唯一原始输出及回执放案例 evidence；无 manifest 的旧案放新建复核目录，不改旧案。均记录采纳/否定依据；宿主 artifact 不作为永久链接保证，不自动迁移或覆盖已有归档。

### 独立复核旧案时

保留原 case/report/issue、输入、截图和指标；另建复核记录，列原路径、原记录状态、当前建议状态及依据。代码修复后仍需新案例真实重采，不用复核建议冒充重新验收。
