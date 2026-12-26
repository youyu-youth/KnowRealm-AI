# 07 新建批量计划实施与验证

日期：2026-10-27。分支：`feat/extend-dev-10-workbench`。开工基点：`d973b9a88e56127d7fa163ea16cd674c23f8f867`。

## 实现范围

- 先核对 02：学习计划编辑稿通过稳定身份、修订号、提案生命周期、原确认 API 保存与批准。本票复用生命周期和确认入口，保存逻辑共用 `useDurableDraft`，不另建执行器或批准框架。
- `plan_batch_operations` 增加 `intent=NEW/EXTEND`。NEW 永远新建独立任务，包括会话已有活动 Run、请求批准、帮我批准和完全访问三档。省略意图兼容原调用；首次无活动任务时固化 NEW，继续原任务仍走延展。明确 EXTEND 但无活动任务返回原任务不存在错误。
- 迁移 0062 保存批量稿身份、当前修订、批准修订、逐项参数及对象快照。公开 GET/PUT `/api/proposals/{id}/batch-draft` 读写，保存不执行、不授权。只开放原动作允许字段，不允许删除步骤、改变动作或依赖。
- 新建输入拒绝未知字段、动作无关非空字段及显式 null；可选项以省略表达不修改。UI 按动作显示输入、已有目标选择、枚举、正文和数字，不开放 JSON。输出引用只允许前序步骤支持的 course_id/goal_id，依赖和引用可读；真实值绑定后仍沿原动作 schema 重验。
- 批准必须给当前 `draft_id/revision`，只执行该修订的目标和参数。保存、确认、拒绝共用原提案写锁；对象快照过期时原子回滚，独立失败事务保留诊断，刷新预览形成新修订后再批准。
- 批准稿、Run、Operation、授权、触发 Job 和结果沿原事务提交。重复确认同一批准修订返回原结果；取消、重试、恢复及独立失败记账继续复用原 Worker，不重写推进逻辑。
- 聊天与工作台使用同一份未保存输入；保存失败保留内容并禁止批准。已批准/拒绝视图显示服务器保存稿，避免残留输入冒充批准内容。修复共享保存逻辑后，对 02 的编辑/绑定输入同步回归。
- 接入原 React/TypeScript/shadcn Shell，课程枚举复用 `courseOptions`，主题使用现有语义样式。Pragmatic 仍只负责 Shell 对象布局；不开放批量步骤拖放。Plate 正文不在本票范围，不新增依赖。
- 整库备份包含新表，恢复时“空资料库”检查包含批量稿，避免覆盖已存在的编辑内容。OpenAPI/生成类型、双语错误与文案、新错误码清单已同步。工具名、图标、权限身份不变；intent 是兼容的可选参数，图结构和检查点不变，`CHAT_GRAPH_VERSION` 保持 v20，原轮次和 Run 继续按原机制恢复。
- 08 的固定 Run/基础版本延展及旧卡重新预览没有在本票实现，旧格式确认/延展保持兼容，不宣称整个严格批准升级已完成。

## 自动化与真实接口

统一入口：`uv run --frozen --directory backend python -m scripts.run_tests <frontend|backend|all> <文件或节点>`。准确命令、时间与结果见各 `result.json`。

| 范围 | 结果与证据 |
| --- | --- |
| 首条公开 API 保存/批准 | RED：缺 intent 拒绝，`20261027T114933Z-c16df1d5/backend`；GREEN：`20261027T115148Z-e32373f6/backend` |
| 批量执行/多来源/等待/撤销重试/新稿 | 122 PASS，`.pytest-tmp-runs/20261027T121322Z-c2e32cb6/backend` |
| 上述范围加轮次恢复、工具预算、备份、错误码 | 184 PASS，`.pytest-tmp-runs/20261027T121557Z-f91dc3f2/backend` |
| 追加三档明确 NEW、显式 null、新修订/过期对象/保存确认并发/重启 | 10 PASS，`.pytest-tmp-runs/20261027T122643Z-2dc2d1ae/backend` |
| 两视图旧输入批准回归 | RED：失败复现，`.pytest-tmp-runs/20261027T122234Z-f812df4a/frontend`；GREEN 随相关回归通过 |
| 持久批量稿/学习稿/绑定输入/批量卡/改稿视图 | 38 PASS，`.pytest-tmp-runs/20261027T122411Z-0f2072b9/frontend` |
| 上述范围与双语 | 41 PASS，`.pytest-tmp-runs/20261027T122739Z-a1c53a8b/frontend` |
| lint/格式/构建/类型 | PASS，`.tmp/check-07-review.log`；随后测试字典显式类型、共享输入 queryFn 小补修对应 Pyright/ESLint/格式另核对通过 |
| OpenAPI/生成类型 | PASS，`pnpm --dir packages/api-types check`，`.tmp/07/contracts.log` |
| 最终前后端全量 | FAIL，前端 919 PASS/1 FAIL，后端 1604 PASS/6 FAIL；源码 `4281418`，`.pytest-tmp-runs/20261027T122856Z-7e3b2aaf/{frontend,backend}` |
| 全量后兼容性修复 | 源码 `409622a` 保持 v20；历史快照/全轮次恢复/工具预算/本票新建 55 PASS，原服务进程超时 1 FAIL；`.pytest-tmp-runs/20261027T134950Z-6b545332/backend`。相关 lint/格式/Pyright PASS，不把定向结果替代原全量红灯 |
| 真实模型 | NOT_RUN，隔离数据未配置供应商，不读取用户密钥、不把直接 Tool 调用记为模型验证 |
| 真实 Tauri/WebView2 与 Windows 125%/150%/200% | NOT_RUN，浏览器主题/字号/视口不代替原生验收 |

公开接口用例运行生产迁移、真实 SQLite、原 FastAPI 路由及生产 lifespan，HTTP 传输为 ASGITransport；没有替换本票领域服务或事务。相关原 Worker 回归覆盖真实推进、取消、失败重试、恢复、真实引用绑定和提交门禁；供应商/网络按原用例仅替换外部边界。最初兼容回归 115 PASS/4 FAIL 已保留在 `20261027T115819Z-cd3aa099/backend`：同步严格新建的两卡独立断言、提交期坏引用拒绝及确认夹具后通过；没有过滤旧用例。

## 浏览器与实际 Worker

使用本票独立目录 `.tmp/07/data`、Vite 1437、API 43137。通过真实 `plan_batch_operations(intent=NEW)` 建立“Redis 工作台验收 → 学习目标”两步骤，引用前序 course_id。没有模型替身调用来冒充真实模型。

- 先检查启动令牌、目录 API、CORS 和官方 Tauri IPC mock：`.tmp/07/preflight/result.json` PASS。
- 本机 browser-use 诊断为 daemon 无连接，改用已安装的独立无头 Playwright；仅 IPC/窗口为官方模拟，业务请求访问本票实际 FastAPI/SQLite/Worker。
- 编辑课程名“Redis 编辑后批准”，保存修订 2，刷新后内容保持；Tab、Shift+Tab 到达批准按钮，Enter 触发原确认入口。Run 完成创建课程及目标两项，重复确认返回同一 Run。
- proposal `e230fa2a-0b6c-4579-b34f-6bb4afb0e329`；draft `123b9867-ff40-4f03-b310-e0fa76470675`；批准修订 2；Run `f1f8b042-29e1-4cb9-81e3-d9603d3e636f`，COMPLETED、2 Operations。
- LIGHT_DEFAULT/DARK_DEFAULT 中文，LIGHT_SAGE/DARK_INK 英文；1680、1200、1100 宽窗，L 字号。四组通过真实偏好保存和 `inspect_appearance`，批准按钮 `inspect_geometry` PASS；键盘往返及 Enter PASS，页面异常 0。四组截图均已目视核对，文字及按钮可达；没有验证其他主题或把矩阵几何等同原生视觉验收。
- 证据 `.tmp/07/browser-result.json` 和对应截图。服务进程 39492/31072 在最终全量前停止；独立数据、脚本、截图、测试日志保留但不提交。

## 双轴评审

固定对比 `git diff d973b9a...7816ab1`，修复后复核工作区变化。

### Standards

原 3 项：双视图所见内容与批准不一致（P1）、课程选项重复、单组件过长。统一共享缓存、终态使用批准稿、复用 `courseOptions`、拆分就近字段组件后，评审复核全部闭合，无新增阻断。

### Spec

原 1 项：双视图保存失败后可能按另一稿批准。相同路径红绿回归及实现复核通过，问题闭合；08 范围不计入 07 缺失。追加复核发现无必要升图版本会阻断所有旧聊天，保留 v20 并补历史快照回归后复核闭合。两个评审独立进行，只读、不启动测试。

兼容性补修在全量结束后进行，未改动运行中的全量源码。首次历史夹具误把版本当作独立列，记录 `20261027T133732Z-5ad3189b/backend` 不计行为 RED；修正到真实 `execution_json.graph_version` 后，在 v21 下历史 v20 轮次进入 WAITING_USER/GRAPH_INCOMPATIBLE，RED 证据为 `20261027T134606Z-4e4d4c15/backend`。恢复 v20 后，当前版本及固定历史版本两场景均通过，并验证补写不新增模型调用。

## 全量失败及基点复核

全量命令仅执行一次 `uv run --frozen --directory backend python -m scripts.run_tests all`，业务源码固定 `4281418`；前端开始时工作区干净，后端启动时有工单/实施/交接文档变化，但业务源码与该提交完全一致。全量后唯一业务修改是恢复原 v20 兼容常量，已在 `409622a` 提交并补跑上述受影响回归；最终源码没有重新执行全量。

当前全量失败：前端图标唯一性 49 != 50；后端时间工具共享预算、来源范围预算、真实工具读取压缩来源、供应商超限重试两例，以及第二进程 10 秒未退出。后者全量及定向诊断均仅有 before_app_import、目录确实已锁定、未见端口标记；不能以导入未完成证明目录锁实现错误，也不增加超时。

使用独立 worktree `E:/workspace/project/my/KnowRealm-AI-baseline-workbench07-d973b9a` 固定开工源码，安装独立 node_modules/.venv（不借用当前依赖或源码），随后按统一入口只复测这 7 个失败。安装日志在 `.tmp/07/baseline-*-install.log`。

| 失败范围 | 开工基点结果 | 与当前对照 |
| --- | --- | --- |
| `src/features/chat/toolIcons.test.ts` | 1 FAIL/1 PASS，`.tmp/07/baseline-runs/20261027T140205Z-1234c751/frontend` | 同样 49 != 50 |
| `test_time_tools_share_call_budget` | FAIL | 同样 False != True |
| `test_source_scope_shared_ref_version_archive_and_material_budget` | FAIL | 同样 FAILED != COMPLETED |
| `test_compacted_source_is_read_through_real_framework_tool` | FAIL | 同样轮次未达终态 |
| `test_provider_overflow_retries_model_once_without_replaying_business_tool` 两例 | 2 FAIL | 同样 FAILED != COMPLETED |
| `test_second_sidecar_cannot_open_locked_data_directory` | FAIL | 同样第二进程 10 秒未退出 |

基点后端 6 FAIL 的记录为 `.tmp/07/baseline-runs/20261027T140411Z-7f1e3241/backend`，准确 node ID 和命令见 `result.json`，筛选清单为 `.tmp/07/failed-backend-nodes.json`。两边服务进程诊断均在 before_app_import、目录已锁定且未见端口标记。基点测试自动生成 `routeTree.gen.ts`，该变化仅在专用 worktree，不影响以上独立后端复测；没有复制当前源码或依赖。这 7 项均有本次开工版本同形态失败证据，保留全量红灯，不宣称它们已修复。

## 环境收尾

本票隔离 API/Vite 进程已停止，1437/43137 端口无监听。基点测试证据已复制到当前仓库的 `.tmp/07/baseline-runs/`，未纳入提交。专用基点 worktree 已从 Git 登记移除，但 `E:/workspace/project/my/KnowRealm-AI-baseline-workbench07-d973b9a` 仍有依赖及少量文件残留；继续删除被自动审批以“blocked by policy”拒绝，未改用其他方式删除。用户原有 worktree、配置与数据未改动。

## 原生人工复验

1. 通过真实模型明确要求“新建独立 Redis 学习任务”，核对实际调用 NEW，步骤含创建课程及输出引用的目标。已有执行任务时再新建，确认两个任务独立。
2. 聊天和工作台同时打开同稿；编辑、断网保存失败、另一视图修正、刷新和重启，核对内容、修订与批准一致。
3. 在另一窗口改动目标，使快照过期；确认应失败且无新增任务。重新预览后按新修订确认，旧修订仍拒绝。
4. 重复批准、取消、失败重试及重启后观察原执行身份与结果，不重复创建或改写已完成历史。
5. 分别验证真实六主题、中英、字号、窄窗、键盘，以及 Windows 125%/150%/200%，逐项保留实际证据。
