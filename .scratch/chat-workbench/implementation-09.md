# 09：P0-A 计划闭环与原生恢复验收

日期：2026-11-03～2026-11-04。基点 `4497b5598570278d4cbe8c24ef26b0d5c4f8bdf0`，业务源码 `6dac019a01c1be39756130aa90dd6547f3f891de`，分支 `feat/extend-dev-10-workbench`。

## 范围与必要修复

复用 05/06/08 的 Tool、Middleware、领域事务、ProcessingJob/Worker 和工作台。未新增能力、依赖、编辑器或执行循环；Plate 正文仍属 P0-B。

真实模型验收发现批量工具未声明已有的 `daily_limit_minutes`，导致用户明确要求的每日硬上限漏传。提交 `6dac019` 补齐 1～1440 分钟的参数声明和说明，复用原执行与校验链；在原后台生成回归中核对实际模型装配后的 schema，原测试继续检查最终持久草稿。未增加 HTTP 字段、错误码或迁移，不需要改生成类型、工具标签和图标。没有改变授权范围、重新批准或正式采纳入口。

临时脚本、模型调用明细、数据库、截图及日志在 `.scratch/chat-workbench/.tmp/09/`，不纳入提交。运行器日志在根目录 `.pytest-tmp-runs/`，同样不提交。

## 固定数据与真实链路

- 隔离数据目录：`.scratch/chat-workbench/.tmp/09/data`；课程“09 事务学习验收”，目标“理解事务与重试”，每日投入及硬上限均为 30 分钟。
- 固定人工稿：A 理解事务、B 请求去重、C 重启恢复，三个 CUSTOM 项各 10 分钟。另有独立批量新建、未批准原稿修订和已批准 Run 延展链。
- 课程 `0a4c05dc-b912-4d62-b051-cb1ee61395f1`，目标 `e84cfdb8-80ec-4e27-8a37-24fc1cd1d982`，会话 `dfae14fc-ecaa-434a-8fa8-b496b7442e39`，人工计划稿 `a5ae635c-7f7c-4864-9172-71d427a13937`。
- 公开 ChatTurn POST → 实际 general 装配与受控 Tool → 领域事务/迁移 SQLite/生产 Worker → 提案/编辑稿/Run API → 真实 Tauri/WebView2。相关自动化只在模型或外部网络边界使用替身，不替换领域事务和生产 Worker。

## 分层结果

| 层级 | 结果 | 证据和范围 |
| --- | --- | --- |
| 相关后端自动化 | PASS | 首批 165 项；参数修复后 130 项，覆盖草稿、批量、预算、恢复及真实装配。下列运行记录可定位完整命令 |
| 相关前端自动化 | 有失败后单文件通过 | 九文件 113 过/1 失败；`chat.test.tsx` 的“排除此资料来源”定位失败，随后同入口单文件 24 项通过；保留原失败，不改写原批次 |
| API/迁移 SQLite/Worker | PASS | 受理可见、相同请求返回原轮次，直接生成与批量生成、持久草稿、三档修改、按修订批准、运行中重启、成功结果和终态拒绝 |
| 真实模型 | PASS（本节列明范围） | DeepSeek `deepseek-v4-flash` 实际调用读取、生成、局部修改、重写、批量新建/修订/延展、等待；六组修改均核对建议与回执，非仅看 COMPLETED |
| 真实 Tauri/WebView2 | PASS（本节列明组合） | 六主题、中英、S/M/L 字号、最大化/窄窗，外观生效/几何/Tab/Shift+Tab；另补逐张视觉复核、分栏调宽、目录、拖放、离线保存、键盘采纳及课程页消费 |
| Windows 125%/150%/200% | 用户验收 | 原截图环境记录为 scaleFactor/DPR 1.25，仅作既有环境事实；系统缩放由用户负责，本次未更改、未注销，不代勾任何档位 |
| 最终全量 | 前端失败，后端未完整结束 | 业务源码固定在 `6dac019`；前端 919 过/1 项图标重复失败；后端中断前日志为 1410 过/8 失败，结束状态和退出码未知，不能算完整全量 |

相关运行记录：

- `.pytest-tmp-runs/20261103T120656Z-c5b53da8/backend/`：165 passed。
- `.pytest-tmp-runs/20261103T121542Z-d7898038/frontend/`：113 passed / 1 failed；`.pytest-tmp-runs/20261103T121937Z-5d17f63d/frontend/`：24 passed。
- `.pytest-tmp-runs/20261103T122628Z-5573cda2/backend/`：130 passed；范围 Ruff/格式/Pyright 和 API 契约分别见 `.tmp/09/check-changed-final.log`、`contract.log`。
- 参数装配单例最初断言字段形状失败，修正本次测试后在 `20261103T122230Z-3095b2e3` 通过，后续 130 项批次再次覆盖。保留首轮 `20261103T122102Z-9a33d5dd`，不冒充一次全绿。

## 模型、输入、约束及恢复

`direct-generation.json` 证明真实模型先读目标及资料，调用 `generate_learning_plan`，保留 QUEUED/RUNNING/COMPLETED 观察及重复提交身份。`real-changes.json` 中六组均为 PASS：REQUEST_APPROVAL 局部/重写均待批准，AUTO_APPROVE 局部自动应用、重写待批准，FULL_ACCESS 两类自动应用；应用后形成新修订，仍需另行确认才成为正式计划。

`model-input-consumption.json` 从实际 SQLite 的 `chat_model_requests`、工具消费及 LLM 日志读取：六组实际输入都包含冻结目标身份及硬上限，冻结修订与提交目标一致；共 26 个聊天模型请求，供应商记录聊天消费 771525 tokens。工具账本实际包含 `get_goal`、`search_library`、`generate_learning_plan`、各三次 `update_plan_draft`/`rewrite_plan_draft`、`get_batch_plan`、`get_run`、`wait_for_task`。批量写操作沿用原操作账本，不以只读工具计量行数推算业务执行数。`constraints-result.json` 核对五份生成稿及一份人工编辑稿的 30 分钟硬上限和逐日实际分钟合计，均通过。该证据不代表模型对任意表达都能正确理解，也不代表未触发的大输入压缩路径。

`batch-new.json`、`batch-revise.json`、`first-batch-completed.json` 证明真实模型新建及原卡修订，旧修订批准被拒绝，键盘批准后两份候选稿生成完成。运行中重启前 `before-running-restart.json` 记录 Run `333ad2ac-3e20-414b-9ab9-750371503ac4` 为 WAITING_JOB，Job `767dcee5-3faa-4d27-97a2-2c0088cebe87` 为 RUNNING；原会话在该状态执行专用壳重启。接续会话再次启动原隔离目录并以 `check_recovery.py` 核对相同 Run/Job 身份、三份唯一生成结果和 30 分钟约束，结果见 `recovery-result.json`。

`batch-extend.json` 和 `wait-result.json` 中模型实际调用 `get_run`、`plan_batch_operations`、`wait_for_task`，延展草案绑定原 Run 和基础版本 1，批准前没有创建新增课程。待原 Run 完成后批准该卡被拒绝：HTTP 422 `PROPOSAL_APPLY_FAILED`，`params.errorCode=AGENT_RUN_ALREADY_FINISHED`。临时脚本最初误期待 HTTP 409/顶层业务错误码；核对生产提案包装契约后修正脚本，再次通过，没有为适应脚本改生产接口。

接续补齐受理后立即重启：独立课程“09 排队恢复专用课程”，请求 `a584dc19-92c7-4182-abfc-30251316dbd0` / 轮次 `2200c854-4ebb-4010-97ae-b6ebbd0631f6` 在返回 202 后立即结束本票壳；只读数据库确认仍为 QUEUED、attempt=0。原目录重启后同轮次 COMPLETED，同请求重发仍返回原编号，只产出一份持久提案 `7dd16a61-4b20-4466-953f-9c0357c39c9f`，保持 PENDING 和每日上限 30 分钟；原生工作台实际打开该草稿。见 `accepted-restart-material-before.json`、`accepted-restart-result.json`、`native-accepted-restart-draft.png`。此前空资料分支也沿用原排队请求完成，明确没有创建草稿，见 `accepted-restart-empty-result.json`，不拿空资料结果代替有资料生成。

保留一次真实异常：首次补验误选已正式采纳的旧目标，工具返回预期的 `PLAN_ACTIVE_EXISTS`，随后回答产生 `CHAT_STREAM_FAILED`（未有第三次请求的供应商用量，底层原因未能从现有日志确定）。该轮记 FAIL，不用后续成功覆盖；新建同课目标又被正常的 `GOAL_ACTIVE_EXISTS` 拒绝，改用独立课程后两条排队恢复分别通过。没有放宽业务守卫或修改生产源码来规避失败。补验三轮明细见 `accepted-model-consumption.json`；截至补验结束，聊天请求已知总消费 1009760 tokens，另有 1 次失败请求用量未知，不能宣称这是完整总消费。

## 原生操作与复核

- `native-edit.json`：手改、保存、刷新后恢复、稳定条目身份通过；该轮 `drag_changed=false`，只代表当时拖动没有触发，不记拖放通过。
- `native-drag.json`：接续时用实际鼠标从手柄拖至下一条卡片内，修订 14 → 15，前两个条目顺序交换，三条身份完整保留；原生拖放通过。
- `native-matrix.json`：LIGHT_DEFAULT/zh/M、LIGHT_SAGE/en/L、LIGHT_RETRO_WARM/zh/S、DARK_DEFAULT/zh/L、DARK_INK/en/M、DARK_TOKYO_NIGHT/zh/M。真实壳窗口切换最大化/窄窗；外观保存值与 DOM 生效一致，按钮逐一检查几何边界，实际 Tab/Shift+Tab 焦点路径通过。原矩阵的 `visual=NOT_RUN` 保留；接续逐张复核另记 `visual-review.json`，不篡改原始历史结果。
- `native-supplement.json`：实际指针调整对话宽度，刷新后保留；对象目录收起/展开；WebView2 断网时编辑仍可见、原库修订未变、批准禁用，恢复连接后自动保存并刷新保留。断网由 CDP 网络状态模拟，未断开 Windows 网络或替换领域处理。
- 键盘从卡片内最后一个文本框经 Tab 到“确认学习计划”，Enter 实际采纳恢复链第三份草稿；正式计划 `853c96d9-4c58-418e-8b27-6c4a6fce92f9`，第 1 版/14 项/每日上限 30 分钟，在课程“计划”页完成加载后显示，见 `native-confirmed-plan.png`、`native-course-plan.png`。
- 临时补验脚本曾因预期“断网立即失败”、目录按钮的连写名称、全页 Tab 起点和课程 Tab 名称不准确而失败；根据实际状态改为核验离线暂停/联网保存、按对象身份定位、卡片内起点和“计划”入口。保留 `native-supplement-first.json`、失败截图与当前会话输出。生产源码未改动。

## Standards

基点到 `6dac019` 的规范轴独立审查无发现：参数范围、单次边界校验、原结构和现有测试复用符合仓库规范；未新增抽象或扩大接口。

## Spec

需求轴独立审查无发现：硬上限从模型参数贯通到后台生成与持久草稿，保留授权分流和延展重新批准。审查不代替真实验证；取消/迟到/范围/预算等确定性边界以相关自动化及最终全量结果为准。

## 最终全量与基点对照

原入口 `uv run --frozen --directory backend python -m scripts.run_tests all`，输出 `.pytest-tmp-runs/20261103T125528Z-901bf6c3/`。前端 919 passed / 1 failed，唯一失败为工具图标唯一性（51 ≠ 52）。后端日志在约 86% 中断，已观察 1410 passed / 8 failed；接续检查时测试 PID 6864 及运行器均不存在，原 `result.json` 仍为 RUNNING，未取得正常结束或退出码。原记录原样保留；`.tmp/09/full-interrupted-analysis.json` 保存日志哈希、已观察数量和失败节点，不把事后分析伪装成运行器结束记录。

2026-11-04 从 `test_server_process.py` 起补跑后续 17 个文件，显式文件清单见 `.tmp/09/remaining-tests.txt`，统一入口输出 `.pytest-tmp-runs/20261103T161357Z-8e536339/backend/`；234 passed，496.81 秒。包含部分重叠进程测试，不与原批次相加冒充一次全量。

独立 detached 基点 `4497b55`，目录 `E:\workspace\project\my\KnowRealm-AI-baseline-09-901bf6c3`，分别执行 `pnpm install --frozen-lockfile` 和 `uv sync --frozen --directory backend`，pnpm 11.2.2、Python 3.13.12。未共用 node_modules/.venv，不复制当前业务源码。前端运行后生成的 `routeTree.gen.ts` 只有换行差异，归一化内容哈希与 HEAD 相同，见 `.tmp/09/baseline-source-check.json`；后端实际源码未改动。

基点前端 `src/features/chat/toolIcons.test.ts` 为 1 failed / 1 passed，重复图标同样 51 ≠ 52。基点后端同一 8 节点为 8 failed；当前再跑同一组为 7 failed / 1 passed。两套均经统一入口顺序执行，完整节点、命令与错误形态见各 `result.json`、`tests.log`：

- 基点前端 `20261103T162415Z-edabbb29/frontend`，后端 `20261103T162511Z-1774d37c/backend`，日志和诊断已复制到 `.tmp/09/baseline-results/`。
- 当前后端 `.pytest-tmp-runs/20261103T162815Z-49d976d4/backend/`，7 failed / 1 passed，运行器 79.69 秒。

| 后端失败节点 | 对照结果 |
| --- | --- |
| `agent_time::test_time_tools_share_call_budget` | 基点、当前均失败，预期成功但返回失败 |
| `chat_streaming::test_scope_mounting_matrix_tool_visibility` | 基点、当前均失败，工具集合与旧测试预期不一致 |
| `context_retrieval::test_source_scope_shared_ref_version_archive_and_material_budget` | 基点、当前均轮次 FAILED，与期望 COMPLETED 不符 |
| `context_retrieval::test_compacted_source_is_read_through_real_framework_tool` | 基点、当前均未达终态 |
| `context_retrieval::test_large_output_projection_preserves_snapshot_and_is_readable` | 基点、当前均 FAILED，与期望 COMPLETED 不符 |
| `conversation_compaction::test_invalid_summary_never_activates_and_only_safe_input_falls_back[150-COMPLETED]` | 基点夹具输入 45304 已超过预算 44723，当前为 45466；两边均违反“输入可容纳”的场景前提。未放宽生产预算或修改无关夹具 |
| `parallel_delegations::test_long_reports_remain_readable_after_budget_projection` | 基点、当前均 FAILED，与期望 COMPLETED 不符 |
| `server_process::test_second_sidecar_cannot_open_locked_data_directory` | 原批次和基点超过 10 秒，当前补跑及同节点复测通过。保留间歇风险，不认定修复，不扩大超时 |

以上是已复现的基点失败与间歇风险，不宣称测试全绿；本票没有新增已确认回归。真实模型旧目标异常仍保留独立 FAIL，不被自动化对照覆盖。

全量及补跑期间只改验收文档及未跟踪临时脚本，业务源码保持 `6dac019`。

## 环境恢复和人工剩余项

可复现步骤（新一轮使用新的隔离数据目录和对象编号，勿对已批准旧卡反复演示）：

1. 在独立数据目录新建上述测试课程、目标和 A/B/C 文本资料，建立课程范围聊天；开启测试数据的模型外发同意。
2. 请求“读取当前目标和资料，生成待确认计划，每天最多30分钟”；受理后立即查看轮次，再用同一请求身份重发，核对仍为同一轮次。打开生成稿，保存 A/B/C 人工编辑并刷新。
3. 逐档请求局部修改和整稿重写；按上文六组核对是否等待批准，以及应用后新修订与正式采纳的区别。核对模型过程确有对应工具调用。
4. 请求独立新建含生成步骤的批量计划，再要求向未批准稿追加课程；核对原卡身份和修订。批准旧修订必须失败，批准当前稿后查看原 Run 的生成进度。
5. 分别在请求仍 QUEUED 和生成 Job 为 RUNNING 时强制结束本票专用原生壳，再用同一隔离目录启动；以原请求/Run/Job 编号核对恢复、不重复生成及已有成功项。向非终态 Run 延展时指定当前版本，批准前不得执行；已结束后批准旧延展卡必须失败。
6. 在原生窗口逐项切换上文六组外观，实际 Tab/Shift+Tab，拖动分栏及任务，刷新后核对。WebView2 离线时编辑，核对内容保留且批准禁用，联网后核对保存；最后键盘确认一份独立稿并进入课程“计划”页，等待条目加载后核对正式版本。
7. 关闭本轮专用壳与 sidecar，恢复数据目录配置和窗口状态并核对；保留证据。Windows 三档缩放由用户另行验收。

`environment-restored-initial.json`、`environment-restored.json`：首次原生 PID 35512 及受理恢复补验的最终 PID 11320 和各自专用 sidecar 均已关闭；核对桌面数据目录配置与启动前备份哈希一致，恢复窗口状态并核对哈希，未残留使用本票数据目录的 Python 进程。中途误启动的重复专用壳亦已关闭。用户原有进程和数据目录未停止或清理；保留隔离数据库、日志及截图供复查，临时启动令牌/供应商配置不纳入提交。

基点清理前未发现该目录的 Python/Node 进程，已复制日志和脱敏诊断。验证绝对路径后执行 `git worktree remove --force E:\workspace\project\my\KnowRealm-AI-baseline-09-901bf6c3` 返回 255，目录未完全移除；见 `.tmp/09/baseline-cleanup.json`。保留该路径残留，不换删除方式继续清理，也不将残留或依赖加入提交。

用户后续在 Windows 125%/150%/200% 分别打开相同流程，检查草稿编辑、保存/应用/批准区别、窄窗按钮、分栏及键盘路径，每档独立记录。当前请求明确系统缩放由用户完成，接续会话不执行之前会话提及的修改缩放或注销操作。
