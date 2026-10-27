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
| 最终前后端全量 | 待运行，实现提交后调用统一 `scripts.run_tests all`，保持业务源码不变 |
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
