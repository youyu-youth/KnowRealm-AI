# 06 实施与验证

日期：2026-10-27。开工基点：`9c9c19691daf17c1570417081ff903c10b8e912a`。分支：`feat/extend-dev-10-workbench`。

## 实现

- 复用 03 的持久编辑稿、稳定条目身份、保存修订、保留项和每日上限。新生成创建独立候选稿，同稿修改仍走 05，不覆盖手改、放弃或替代的旧稿。
- 直接对话沿原 `generate_learning_plan` → ChatTurn 效果 → 原提案/草稿入口；后台沿 Run/Operation → PLAN_DRAFT/JobRunner → 同一草稿入口。结果固定关联 proposal/draft/revision，生成完成不代表正式采纳，即使 FULL_ACCESS 也不在生成时采纳。
- 请求固定目标更新时间和起始日期，变化的目标返回原失效错误。每日上限贯通直接请求、批量步骤、后台输入、排期、编辑稿和批准显示。
- `StructuredGenerationCheckpoint` 将已校验模型输出与消费日志同事务保存。直接路径保存在原效果行，后台保存在原 Job 结果；记账后、建稿前中断也重用结果，不重新调用模型或记账。最终草稿与效果/Job 成功结果同事务提交。
- 重试使用原生成根身份。原工具新增可选 `retry_generation_id`，执行端从当前会话持久请求恢复目标和每日上限，拒绝改参数；多次失败仍沿用原根，成功后再点祖先失败卡复用结果。后台失败仍走原 Run 重试入口。
- 兼容同轮旧调用再次 `confirm_plan` 时返回已存提案，避免重复创建或误采纳。工作台移除按“同目标最新稿”猜测的入口。无 proposal 的直执行 Run 和无 message_id 的异步提案继续可定位；事件只刷新，查询读取真实事实。
- 关闭工作台不取消任务。后台取消沿原任务归属：已提交的领域 Job 不因取消 Run 被撤销。直接轮次的提交及独立记账分别检查取消和执行身份。
- 工具名称、权限挂载和图结构不变，无新工具/调度器/依赖/迁移。提示版本为 `chat-library-scope-v45` / `chat-research-scope-v46`；可选参数向后兼容，保留 `chat-graph-v20` 的检查点形状。旧成功效果没有稿件关联时仍展示原只读结果，不后台重建或按目标猜配。
- 沿用 React/TypeScript/shadcn Shell 和 Pragmatic，本票没有新增正文编辑需求，Plate 仍属正文工单。元数据复用既有 SQLite JSON 字段和整库备份链。

## 验证

API 用例执行生产迁移、真实 SQLite、生产 lifespan/Worker 和领域事务，通过公开 HTTP 路由观察，传输为 ASGITransport。模型只替换外部供应商边界；中断注入在实际消费日志提交之后挂起或模拟退出，不替换生产领域、记账或恢复。

| 范围 | 结果与证据 |
| --- | --- |
| 首条 RED：直接生成无编辑稿关联 | 预期失败，`.pytest-tmp-runs/20261027T023827Z-76b7cdf4/backend` |
| 直接生成保存/重启 GREEN | PASS，`.pytest-tmp-runs/20261027T024035Z-a952a26d/backend` |
| 两路已记账未建稿恢复、固定上限重试 | 3 PASS，`.pytest-tmp-runs/20261027T031422Z-f02a2bc8/backend` |
| 连续失败、祖先重复点击、参数冲突 | PASS，`.pytest-tmp-runs/20261027T032501Z-22368b1c/backend` |
| 工作台/两路生成/计划编辑/学习计划/轮次恢复/工具预算/完整输入预算/错误码 | 141 PASS，`.pytest-tmp-runs/20261027T032710Z-b76505f1/backend` |
| 工作台/持久稿/确认卡/批量批准参数/绑定输入/双语 | 95 PASS，`.pytest-tmp-runs/20261027T033251Z-7710d0fc/frontend` |
| 范围 lint/格式/Pyright/双 TypeScript/Vite build | PASS，`.tmp/06/check-changed-final.log` |
| OpenAPI 导出一致性、git diff 空白检查 | PASS |
| 六主题 CSS、中英、窄面板、字号、按钮几何和 Tab/Enter | PASS，组件浏览器模拟，`.tmp/06/browser-result.json` 和六张截图 |
| Standards / Spec 两路评审 | PASS，记账缓存、上限恢复、成功复用前校验、多级重试根身份已修复并回归 |
| 最终前后端全量 | FAIL，前端 917 PASS / 1 FAIL，后端 1569 PASS / 7 FAIL；对应实现提交 `3d359385cc543d8bcfd60505ee0f867828f68133`，期间工作区干净、业务源码未修改 |
| 真实模型/Tauri/WebView2/Windows 125%/150%/200% | NOT_RUN，不以模型替身、视口或字号模拟代勾 |

扩展回归采用 `uv run --frozen --directory backend python -m scripts.run_tests backend`，筛选 `test_chat_workbench.py`、`test_agent_multi_source_run.py`、`test_plan_editing.py`、`test_learning_plans.py`、`test_chat_turns_recovery.py`、`test_tool_budget.py`、`test_context_budget.py`、`test_error_code_guard.py`；前端同入口 `frontend` 筛选工作台、持久稿、确认卡、批量卡、绑定输入及双语。范围检查为 `pwsh -NoProfile -File scripts/check-changed.ps1`；准确命令见对应 result.json。

覆盖受理后可见/运行/成功、三档不采纳、重复提交、无提案 Run、无消息提案、生成中手改并放弃旧稿、取消后不写稿或日志、目标变化拒绝、供应商失败重试、手改后重启、成功后聊天未结束的重启、两路记账后未建稿中断、模型调用/日志各一条、连续失败/原上限恢复/成功重试复用。

测试驱动曾在后台挂闸后等待正常停止，而正常 Worker 停止会等待在途任务；已中断测试并核对进程退出。`.pytest-tmp-runs/20261027T030908Z-9a025a58/backend` 缺结束证据，不计 PASS/FAIL；后续改用模拟进程中断保留 RUNNING Job，再用生产恢复验证，未修改生产停止逻辑。

浏览器使用独立 Vite 1447 和组件夹具，不连接用户数据/模型。六张截图已复核，关联原稿、重试原身份及双语错误文案可用。静态 slop 扫描提示两个组件未就地声明 hover/focus；实际复用 shadcn Button 的共享状态，Tab 焦点与截图已验，不重复写样式。临时页面已移到本票 `.tmp/06`，1447 已停止；临时脚本、截图、日志、数据库不纳入提交。

## 人工复验

1. 对带资料的目标要求“每天最多 20 分钟”生成；受理后关闭工作台、切换再返回，查看原生成对象和编辑稿。手改保存、重启核对同一稿件。
2. 批量生成，观察 Run/Job；完成后打开实际无消息提案，核对每日上限，再确认。生成完成时正式计划仍应不存在。
3. 生成中修改并放弃旧候选稿，完成后旧稿保持拒绝及手改内容，新稿独立。
4. 断网失败，恢复后重试并核对上限；连续失败后成功，再点旧失败卡应复用结果，不增加稿件或消费。
5. 真实模型必须实际调用目标能力；原生桌面分别验证六主题、中英、字号、窄窗、键盘及 Windows 125%/150%/200%，各层独立保存证据。

## 最终全量及基点复核

- 全量仅执行一次：`uv run --frozen --directory backend python -m scripts.run_tests all`。记录为 `.pytest-tmp-runs/20261027T034228Z-59c387b9/{frontend,backend}`，两套均为 FAILED；前端 917 通过/1 失败，后端 1569 通过/7 失败。相关通过不能替代该红灯。
- 基点 `9c9c19691daf17c1570417081ff903c10b8e912a` 使用仓库外独立 worktree，分别 `pnpm install --frozen-lockfile` 和 `uv sync --frozen --directory backend` 安装独立依赖，没有借用当前源码或 node_modules/.venv。安装日志在 `.tmp/06/baseline-*-install.log`。
- 基点前端只复测 `src/features/chat/toolIcons.test.ts`：1 失败/1 通过，重复图标导致 49 != 50，与当前全量一致。记录已复制到 `.tmp/06/baseline-runs/20261027T045026Z-b26d00d6/frontend`。
- 基点后端按全量的 7 个失败 node ID 复测：6 失败/1 通过，记录 `.tmp/06/baseline-runs/20261027T045101Z-3be8f964/backend`。当前相同筛选复测 5 失败/2 通过，记录 `.pytest-tmp-runs/20261027T045321Z-cde21d48/backend`；node 清单为 `.tmp/06/failed-backend-nodes.json`，准确命令见 result.json。

| 失败用例 | 基点及当前定向结果 | 结论 |
| --- | --- | --- |
| `test_time_tools_share_call_budget` | 两边均 False != True | 与基点同形态，保留失败 |
| `test_source_scope_shared_ref_version_archive_and_material_budget` | 两边均 FAILED != COMPLETED | 与基点同形态，保留失败 |
| `test_compacted_source_is_read_through_real_framework_tool` | 两边均轮次未达终态 | 与基点同形态，保留失败 |
| `test_provider_overflow_retries_model_once_without_replaying_business_tool` 的 error_body0/1 两例 | 两边均 FAILED != COMPLETED | 与基点同形态，保留失败 |
| `test_restart_reconciles_persistence_windows_without_repeating_child[provider_wait]` | 全量 CANCELLED != PENDING；基点 RUNNING != QUEUED；当前定向通过 | 基点亦有恢复时序失败，但断言阶段不同，不能宣称同形态或已修复 |
| `test_knowledge_keeps_local_url_quotes[LIBRARY_ITEM-library]` | 全量 SQLite database is locked；基点、当前定向均通过 | 未稳定复现，不宣称根因或已修复 |

这些失败不通过扩大超时、跳过或修改无关业务消除。全量后未更改业务源码；收尾只更新工单、实施记录及交接状态。五项后端失败和图标失败有基点同形态证据，其他两项按上述实际边界保留。

本票基点 Git worktree 登记已移除，但 Git 删除目录时报告 Directory not empty。残留路径为 `E:/workspace/project/my/KnowRealm-AI-baseline-workbench06-9c9c196`，含部分 node_modules、packages 等文件；后续经核对绝对目标的 PowerShell 递归清理被自动审批拒绝，返回 `blocked by policy`，未执行，也未更换方式绕过。不能宣称基点目录已清理。测试自动生成的 routeTree 仅存在该专用基点。两套基点结果和安装日志已保存，没有移除用户原有 worktree；Vite 1447 及本轮测试进程已结束，临时数据库/日志/截图不提交。


## 兼容确认保护补修（2026-10-27）

- 用户评审指出：同轮生成稿已有每日上限，旧调用省略上限时，完整载荷比较失败并回退 `submit_operation`；FULL_ACCESS 可直接采纳且丢失上限。公开 ChatTurn/API、生产 Worker 和迁移 SQLite 已复现产生 ACTIVE 正式计划，RED 证据 `.pytest-tmp-runs/20261027T091312Z-34f9cf76/backend`。
- 修复限定在 `confirm_plan` 的兼容入口：同轮、同目标已有生成稿时，只复用原提案；工具参数归一化会把省略上限补为 None，兼容入口对此只沿用原上限。明确不同上限、内容变化或无效内容返回既有 `PLAN_DRAFT_REVISION_CONFLICT`，不会回退到新建/直接采纳。没有对应生成稿的原入口保持原授权行为，无新工具、接口或依赖。
- 原有回归的确认参数曾关联一份生成结果没有引用的资料，且两个工具调用共用默认调用身份，未有效覆盖兼容匹配失败后的真实写入。本次改为实际相同计划内容和不同工具调用身份；验证六类输入（省略、相同、空上限、不同上限、不同内容、无效内容）与三档权限共 18 例，全部检查零正式计划、仅一提案、原上限及保存/重启。
- 18 例定向通过：`.pytest-tmp-runs/20261027T092111Z-67389b1f/backend`。最终工作台/学习计划/计划编辑 84 项通过：`.pytest-tmp-runs/20261027T092336Z-e9cfb2b7/backend`；命令 `uv run --frozen --directory backend python -m scripts.run_tests backend tests/test_chat_workbench.py tests/test_learning_plans.py tests/test_plan_editing.py`。范围 Ruff、格式、Pyright 通过，0 类型错误；临时诊断输出已删除。
- 本补修未重新运行全量、真实模型或原生桌面。前文全量结果对应 `3d35938`，不覆盖本次业务源码；既有全量红灯保留。本次验证只替换模型供应商边界，领域、受控入口和事务均为生产实现。


## 恢复结果保存异常补修（2026-10-27）

- 用户评审问题已复现：`_call_structured_model` 的恢复保存回调借用 `write_llm_call_log` 事务，原日志入口吞掉保存回调及事务提交异常。缓存未保存时生成服务仍返回 DRAFT/SUGGESTIONS，不符合恢复要求。RED 为 `.pytest-tmp-runs/20261027T093227Z-123d0e32/backend`：缓存抛错、提交失败各覆盖草稿/无资料建议，共 4 例均未抛出预期错误；普通日志失败对照通过。
- 最小修复仅调整统一日志入口的异常策略：默认沿用普通日志失败不阻塞；存在已校验输出且需要保存恢复结果时，显式传递保存/提交异常。缓存与消费日志仍使用同一事务，失败整体回滚，不改事务边界、普通聊天日志或模型调用方式，不新增接口、工具、依赖或错误码。
- 通过生产迁移 SQLite 和公开 `PlanGenerationService.generate` 接口验收；外部模型用既有 Fake 模型。缓存回调先实际写数据库再抛错，或通过 SQLite 触发器拒绝日志提交，确认异常向上传递且写入和日志均回滚；无恢复缓存时，同样的日志提交失败仍可返回生成内容。
- 定向 5 项 GREEN：`.pytest-tmp-runs/20261027T093402Z-2ca55e67/backend`。最终学习计划、工作台、批量生成及用量设置回归 80 项通过：`.pytest-tmp-runs/20261027T093516Z-ab388931/backend`；命令 `uv run --frozen --directory backend python -m scripts.run_tests backend tests/test_learning_plans.py tests/test_chat_workbench.py tests/test_agent_multi_source_run.py tests/test_llm_usage_settings.py`。范围 Ruff、格式和 Pyright 通过，0 类型错误。
- 本次未重新运行全量、真实模型或原生桌面；此前全量仍对应 `3d35938` 并保持失败记录。修复防止保存失败被报告为成功；数据库未成功提交的外部模型结果无法凭空恢复，不将本次修复描述为数据库故障时也能保证外部调用绝不重复。


## 重试保留原目标与起始日期补修（2026-10-27）

- 用户评审问题已复现：首次执行登记了目标更新时间和起始日期，但最终成功/失败结果的 request 只保留工具参数，失败后跨消息重试再次读取最新目标和当天日期。公开 API、生产 Worker、迁移 SQLite 及应用重启回归中，修改每日投入/目标期限后旧请求仍返回成功；仅推进新请求起始日期时，原排期起点也被改变。RED 证据 `.pytest-tmp-runs/20261027T095053Z-2b7636ea/backend`，3 例失败。
- 最小修复在直接生成工具中保存完整请求依据：最终成功、生成失败和建稿校验失败的 request 均保留原 goal_updated_at/start_date。新一次重试从原请求继承这两项，继续复用原目标状态检查和写回校验，不重新固化新条件；上限、稳定重试根身份和已成功结果复用保持。
- 原目标已变化时返回原 `OPERATION_SNAPSHOT_STALE`，不调用生成模型或建稿。用户明确发起不带重试身份的新请求时，才按当前目标和日期建立新请求依据。历史失败结果缺少原依据时同样拒绝重试，要求新请求；不根据当前对象补造过去条件。原日期若已不满足领域校验，继续返回既有校验错误，不静默改成当天。
- 新回归覆盖每日投入变化、期限变化、起始日期变化和缺少依据的旧失败记录。先失败、关闭应用并重新启动，再重试/明确新生成，通过实际模型调用次数、生成结果日期、失败原因、零提案与最终保存的请求依据验证。日期用例只推进工具登记新请求的日期读取，不把它描述为整机跨日验收；模型仅在外部供应商边界替身。
- 定向生成依据与多级重试 4 项通过：`.pytest-tmp-runs/20261027T095232Z-2c9a8d65/backend`。最终工作台、学习计划、批量生成相关 82 项通过：`.pytest-tmp-runs/20261027T095404Z-536b366c/backend`；命令 `uv run --frozen --directory backend python -m scripts.run_tests backend tests/test_chat_workbench.py tests/test_learning_plans.py tests/test_agent_multi_source_run.py`。范围 Ruff、格式、Pyright 通过，0 类型错误，无接口、工具参数、依赖或数据库结构变化。
- 本次未重新运行全量、真实模型或原生桌面；前述全量仍只对应 `3d35938`，既有失败记录保留，不能作为本次源码的全量结果。

## 后台结果历史定位补修（2026-10-27）

- 用户评审问题已复现：后台生成及其提案已有来源轮次，但工作台未从该轮次读取最终回答编号，历史入口仅按消息编号筛选，结果落在聊天顶部。公开 API/SQLite/生产 Worker 回归先失败于展示消息编号为空，RED 证据 `.pytest-tmp-runs/20261027T100622Z-72a05d67/backend`。
- 修复仅补工作台只读投影：后台生成通过既有来源轮次取得 final_message_id，草稿提案复用已有展示关联逻辑。未写回 AgentProposal.message_id，未新增接口、字段、依赖或前端业务逻辑；异步提案原始消息编号仍为空，不补造消息归属事实。
- 扩展现有后台生成回归：同一会话生成两份独立草稿，分别核对真实轮次及最终回答，确认第一份后重启，重新查询两份结果及提案的展示关联；通过原提案 API 确认消息编号仍为空。新增历史消息界面回归，验证两条回答各自打开对应生成记录和草稿，顶部没有重复入口。模型仅替换供应商边界，后端 API/SQLite/Worker 为真实实现；前端使用组件测试及工作台数据替身。
- 前端相关 24 项通过：`.pytest-tmp-runs/20261027T100858Z-066a0033/frontend`；命令 `uv run --frozen --directory backend python -m scripts.run_tests frontend src/features/chat/ChatMessageList.test.tsx src/features/workbench/ChatWorkbench.test.tsx`。后端工作台、学习计划及批量生成首轮 81 通过/1 失败：`.pytest-tmp-runs/20261027T101226Z-de67be47/backend`；命令 `uv run --frozen --directory backend python -m scripts.run_tests backend tests/test_chat_workbench.py tests/test_learning_plans.py tests/test_agent_multi_source_run.py`。失败为原有直接生成“记账后重启”用例，日志有恢复任务异常，恢复结果已成功但该次目录未列出提案；未确定异常根因，不将其归类为已修复或稳定历史失败。
- 单独复核该恢复用例的两条路径及本次后台历史定位，共 3 项通过：`.pytest-tmp-runs/20261027T101717Z-50298c36/backend`。首轮失败保留，不宣称整批通过。范围脚本的前端 ESLint/Prettier/双 TypeScript 检查及构建通过；修正测试格式和变量类型后，后端 Ruff、格式及 Pyright 通过（0 错误）。
- 本次未重跑全量、真实模型或 Tauri/WebView2，原全量仅对应 `3d35938` 并保留失败。没有数据库结构或原始提案消息归属变更，已有后台结果再次读取时即可获得展示关联。
