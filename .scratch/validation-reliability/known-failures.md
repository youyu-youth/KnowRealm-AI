# 重复失败登记与专项修复

范围：工单12完整测试的图标1项、后端8项。开工版本 `4bed1cdbdccd9fac074732f5cffe8d4c776af73d`，2026-11-07。不代表仓库所有问题清单。

修复提交：`1b5c737bd5a19ad4f428f0a078157b9c7b5286fb`。下列9项已按各自原因修正，并通过本轮相关回归；再次失败时按新回归处理，不引用修复前证据免除鉴别。

## 证据与复用边界

- 原完整测试：`.pytest-tmp-runs/20261105T144842Z-b3550d26`，源码 `150baa1990e35de0653dfaa476580c79ecffdaa7`；前端943通过/1失败，后端1666通过/8失败。
- 原独立基点 `7f60c7050f14d6cca0bcc46b8cc8cab08f643653`：`.scratch/chat-workbench/.tmp/12/baseline-runs/20261105T155929Z-722dbf45` 后端7失败/1通过；`20261105T160323Z-b406315d` 前端1失败/1通过。原始文件已在工单12收尾时逐文件核对哈希。
- 本轮当前复现：前端 `.pytest-tmp-runs/20261107T120255Z-e0081b2a`；后端 `.pytest-tmp-runs/20261107T120321Z-9ed7c483`。原始结果保留，不改写为后续修复结果。
- 原基点日志中的环境信息不足以承诺未来运行条件相同；未明确影响范围的条目不可直接免除新的基点鉴别。复用条件以 `docs/agents/validation.md` 为准，测试仍执行、失败仍为 FAIL。
- 本轮实际环境：Windows 11，Python 3.13.12，pytest 9.1.1，Node v24.9.0，pnpm 11.2.2，langchain 1.3.18 / langchain-core 1.6.3 / langgraph 1.2.11。Git 锁文件对象：`pnpm-lock.yaml=a4a865571339f44c308692ca78ff875c8247096e`，`backend/uv.lock=44f0d71ad60ceac33626735b2ac96c784da1f6c5`；本轮未改依赖。

## 问题清单

| 编号 | 测试完整编号 | 失败形态 | 状态与影响范围 |
| --- | --- | --- | --- |
| F01 | `src/features/chat/toolIcons.test.ts` / 每个工具一个专属图标，且不与兜底/思考图标重复 | 60个映射仅59个不同图标 | 已修复映射；`delete_plan` 与 `delete_course` 不再共用 Trash2；范围为图标映射、测试、图标依赖及其锁文件 |
| B01 | `tests/test_agent_time.py::test_time_tools_share_call_budget` | 预期 ok=True，实际 False | 已同步现行拒绝契约；统一调用预算机制不变 |
| B02 | `tests/test_context_retrieval.py::test_source_scope_shared_ref_version_archive_and_material_budget` | 预期 COMPLETED，实际 FAILED | 已修复内容块兼容及场景准备；真实装配、来源权限、模型输入预算 |
| B03 | `tests/test_context_retrieval.py::test_compacted_source_is_read_through_real_framework_tool` | 轮次等待终态超时 | 已校准摘要场景容量；摘要、来源工具及输入预算 |
| B04 | `tests/test_context_retrieval.py::test_large_output_projection_preserves_snapshot_and_is_readable` | 预期 COMPLETED，实际 FAILED | 已校准非摘要场景容量；输出投影与真实模型输入预算 |
| B05 | `tests/test_conversation_compaction.py::test_invalid_summary_never_activates_and_only_safe_input_falls_back[150-COMPLETED]` | input=49083，budget=44723，tools=37236，夹具安全回退前提不成立 | 已校准安全/超限两分支；历史材料、工具定义、完整输入计量及摘要前提 |
| B06 | `tests/test_parallel_delegations.py::test_long_reports_remain_readable_after_budget_projection` | 预期 COMPLETED，实际 FAILED | 已校准容量，保留投影和来源断言；委派报告、父轮次完整输入及工具预算 |
| B07 | `tests/test_server_process.py::test_second_sidecar_cannot_open_locked_data_directory` | 第二进程超过10秒未退出 | 已修复生产入口过晚检查占用；保留10秒及真实进程测试，拒绝时不加载整套应用 |
| B08 | `tests/test_parallel_delegations.py::test_reverse_completion_rejects_third_child_and_nested_delegation` | captured[-1] 无 ToolMessage，StopIteration | 已修复测试对并发请求顺序的错误依赖；不代表其他委派竞态已关闭 |

## 本轮修复与验证

本轮开工复现为前端1失败/1通过、后端6失败/2通过；后端通过的是第二进程占用测试与委派逆序测试，不能凭本次通过认定旧问题已修复。后续修改分别解决以下原因，原工单实现记录保留历史事实，不回写旧结果：

- F01：两个删除工具共用同一图标，改为不同图标，原唯一性断言不变。
- B01：测试还要求早期的超限软成功，而统一预算执行器现行契约是 `ok=False / error=TOOL_CALL_LIMIT / retryable=False`。同步断言，并继续检查空结果和上限提示；不回退生产拒绝机制。
- B02：真实框架使用系统内容块列表，`select_material` 却只接受字符串，导致预估已裁剪而真实调用仍带全文。兼容内容块，保留其他块及附加字段，原来的来源隔离、片段/全文切换、版本和定位断言全部保留。
- B03～B06：部分固定窗口已容不下当前完整工具定义；摘要场景需要接近触发线，非摘要场景则须留在触发线下。经公开预估接口计量基础成本，再保留场景所需的消息空间；仍验证安全/超限两分支、真实摘要激活及输出确实被投影。材料片段容量在写入大材料前确定，后续恢复该容量，不能用大材料反算可容纳全文的窗口。
- B07：原超时诊断停在 `before_app_import`，尚未取得端口；入口先导入整个应用才遇到目录占用锁。已存在目录在重依赖导入前试锁并快速拒绝，最终持锁与并发重验仍由 lifespan 完成；原10秒限制不变，现有真实子进程测试增加“拒绝时未导入应用”的断言。
- B08：并发子调用的到达顺序不保证嵌套工具结果在 `captured[-1]`。按逻辑工具调用编号 `nested` 在实际请求中定位，继续检查父等待、子状态、两个任务上限、第三次拒绝及事件连续性；不声称修复了所有委派竞态。

快且稳定的图标和上述预算/读取/委派回归已接入现有 Checks 工作流；真实进程测试继续由完整测试覆盖。未新增测试运行器、依赖或忽略失败机制。

## 验证结果

- 后端相关组合：`.pytest-tmp-runs/20261107T121946Z-717c620a`，102项通过。包含时间工具、来源读取、摘要、并行委派完整测试文件及5项真实进程/诊断回归；生产入口、迁移 SQLite、Worker 和真实框架装配保留，模型/网络仅在既有外部接缝替换。
- 前端图标与聊天消息：`.pytest-tmp-runs/20261107T122845Z-c58ee311`，2文件23项通过，原图标唯一性断言保留。
- 来源选材从公开预估到真实框架请求验证，保留片段/全文切换、消息承接、引用版本及来源失效断言；未把材料场景改成单纯增大预算。
- `scripts/check-changed.ps1 -Base 4bed1cdbdccd9fac074732f5cffe8d4c776af73d` 通过：ESLint、Prettier、前端双类型检查及Vite构建、Ruff/格式和后端Pyright；日志 `.scratch/validation-reliability/.tmp/check-changed.log`。CI范围自检29类路径、3类基点及Git失败传播通过；远端Actions未执行。
- 运行器中的源码提交字段为开工提交，运行时修改尚未提交；实际受测源码差异已固定在上述修复提交，之后只更新本登记、验证规范和项目交接，未再改业务或测试代码。未建立新的基点环境；原始开工复现及已有独立基点证据足以说明本轮的修复前状态。
- 未重跑整仓全量、真实模型或桌面验收；本轮不改变既有工单的人工验收状态。旧全量 FAIL 记录保留，相关组合不冒充全量通过。
