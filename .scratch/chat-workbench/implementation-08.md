# 08 固定版本延展与旧卡重新预览

日期：2026-10-31。开工基点 `1d89c3944273872fcae58bb1b061268fa51b0753`；分支 `feat/extend-dev-10-workbench`。08 已实现，固定提交全量结果及原双轴报告见下文；用户复核的锁竞争问题已修复，后续补齐原步骤查询与创建类修订，相关验证另列。真实模型、Tauri/WebView2 和 Windows 系统缩放未验。

## 实现与接入

- 复用 07 的 `CompiledBatchPlan`、批量持久编辑稿、原提案确认、Run/Operation/Job 与原 Worker。延展使用 `intent=EXTEND`、确定 `run_id` 与 `base_plan_version`，不查会话当前任务推断目标；任何授权档位的新增/改参都生成待批准卡。
- 预览时固定既有操作身份。待执行修订保留 Operation、顺序与依赖；已成功项保留结果，改变参数需重新预览为追加操作再批准。步骤执行事务与延展串行，失败/重试独立记账检查基础计划版本及取消状态，旧执行不能把新修订记为失败。
- 原确认事务检查稿件修订、任务归属、计划版本、终态与取消。旧卡不再直接确认，过期或终态卡不自动并入别的任务，也不自动另建 Run。
- `POST /api/proposals/{id}/batch-repreview` 复用当前已保存稿及原明确目标，更新快照并生成新卡；源卡保留原内容并标为已替代。0063 只增加重新预览来源列与唯一索引；重复请求返回同一新卡。终态任务只能在用户明确选择“作为新任务预览”后生成独立待批准卡。
- general 复用 `plan_batch_operations`，支持明确目标/基础版本、待执行操作身份与 `repreview_proposal_id`；同一重新预览服务、提案/效果身份和消费链，knowledge 保持只读。动态任务摘要带实际 Run 身份/版本，信息不足追问。Tool 名称、图标及标签不变；工作台/提案/源稿查询写后刷新。
- 工具旧参数的执行含义改变，聊天图升为 v21，提示版本分别 v46/v47。旧 v20 聊天轮次通过既有 GRAPH_INCOMPATIBLE 门禁停止后重新提问，不静默续跑；已经建立的 Run 独立恢复，不重做成功项，旧回执继续可查。
- OpenAPI、生成类型、错误码与中英同步。前端沿 React/TypeScript/shadcn Shell，Pragmatic 仍只排列视图，不改变批量步骤；本票无需 Plate 正文，无新增依赖。

## 验证入口与自动化

统一入口：`uv run --frozen --directory backend python -m scripts.run_tests <backend|frontend|all> <文件或节点>`。日志根 `.pytest-tmp-runs/`；各目录 `result.json` 保存准确命令、源码身份、时间和状态。

| 检查 | 结果和证据 |
| --- | --- |
| 首条三档明确延展回归 | RED，3 FAIL：`20261031T010329Z-fa6a2104/backend`；GREEN，3 PASS：`20261031T010541Z-d311cae4/backend` |
| 初始批量/恢复兼容回归 | 119 PASS/14 FAIL，`20261031T010925Z-4934acad/backend`；旧测试调用缺明确任务/版本、自动追加断言需随协议同步，失败记录保留 |
| 同步调用及批准夹具 | 87 PASS/2 FAIL，`20261031T011244Z-00fd2ce2/backend`；摘要断言同步身份/版本，测试调度改为公开 claim_one 接缝，避免自动 Worker 在场景准备中提前结束任务 |
| 原批量/多来源/等待/撤销重试/新稿/恢复/预算/错误码/备份 | 193 PASS/1 FAIL，`20261031T011936Z-a29dfb5e/backend`；旧 v20 回归改为验证明确不兼容停止，未放宽生产恢复门禁 |
| 固定版本、过期/终态、旧卡、身份依赖、成功后新操作、v62 升级、真实 Agent 装配与聊天兼容 | 11 PASS，`20261031T012835Z-83014a54/backend`；生产 API/迁移 SQLite/实际 Worker，供应商替身仅替换外部模型 |
| 前端批量卡/持久稿/Shell/绑定输入/双语 | 24 PASS，`20261031T012733Z-5d937013/frontend`；最终文案/缓存改动后，批量卡/持久稿/双语14 PASS，`20261031T013807Z-0aefac65/frontend`；jsdom/MSW，不冒充原生桌面 |
| 当前完整相关回归 | 197 PASS，`20261031T013336Z-488bab0d/backend`，业务源码与 `080c6f3` 一致 |
| 范围 lint/格式/类型/构建 | PASS，`.tmp/08/check-changed.log`；后续局部源改受影响 lint/格式另过，构建仅有原有路由测试/大包提示 |
| OpenAPI 契约 | 重新生成后复核，`.tmp/08/generate.log`、`.tmp/08/contracts.log` |
| 双轴评审 | Standards 0 / Spec 0，固定差异 `1d89c394...080c6f3`，报告见下文 |
| 最终全量 | `b9aa69b`：前端918 PASS/2 FAIL，后端1612 PASS/8 FAIL；日志 `20261031T014018Z-496849e1`，失败对照及后续修复见下节，未改写为绿灯 |
| 全量后受影响回归 | 通用操作卡/批量卡/编辑稿/双语74 PASS，`20261031T025108Z-be34f362/frontend`；固定原文19 PASS，`20261031T025821Z-8a370336/backend`；源码对应 `2654697` |
| 全量后范围检查及补评 | `scripts/check-changed.ps1 -Base b9aa69b` PASS，`.tmp/08/check-post-full.log`；五文件小修 Standards 0/Spec 0 |
| 真实模型 | NOT_RUN；实际模型装配、Middleware、聊天 Worker 已通过供应商替身验证，不等同真实模型语义验证 |
| 真实 Tauri/WebView2、Windows 125%/150%/200% | NOT_RUN；浏览器 viewport/字号不代勾 |

`test_v62_upgrade_keeps_legacy_card_run_and_successful_receipt` 先用生产迁移执行器重放至 v62，升级前验证 user_version 及未来列不存在，再填入该版本合法旧卡、成功回执及待执行步骤；升级后拒绝旧卡直批、保留原 Operation/结果，原 Worker 完成余项。没有从最新库删列伪造旧库。

`test_agent_assembly_produces_bound_extension_without_auto_execution` 经过真实聊天提交、Agent 装配、Middleware、效果记账和生产任务调度，供应商返回带明确 Run/基础版本的 ToolCall；断言产生 PENDING 延展卡，原 Run 不自动扩容，实际模型输入含任务身份。其余接口回归通过公开 HTTP 路由进入真实 SQLite；时序用公开 JobRunner.claim_one 接缝控制，不替换本票领域校验或执行体。

## 最终全量及失败对照

最终全量只执行一次：`uv run --frozen --directory backend python -m scripts.run_tests all`，固定提交 `b9aa69b73b679b6d4930f12230a73bca5d746a9a`。前端920项，918过/2失败，运行器1050.65秒；后端1620项，1612过/8失败，运行器3180.68秒。原日志及 `result.json` 保留在 `.pytest-tmp-runs/20261031T014018Z-496849e1/`。前端开始 dirty=false，后端 dirty=true；结束后、修复前确认 tracked diff 为空，业务源码仍为该提交，运行中另有其他会话未跟踪目录。dirty 标记不视为源码快照。

独立 detached 基点为开工提交 `1d89c3944273872fcae58bb1b061268fa51b0753`，目录 `E:\workspace\project\my\KnowRealm-AI-baseline-08-496849e1`。分别用 frozen lockfile 安装自己的 pnpm/uv 依赖，未借用当前 node_modules、.venv 或源码。pnpm11.2.2、uv0.9.22、Python3.13，顺序复测，原命令与节点完整保存在各 `result.json`。基点前端 dirty=false；后端 dirty=true 的唯一状态为生成的 routeTree.gen.ts，其归一化内容 hash 与 HEAD 相同，见 `.tmp/08/baseline-source-check.json`。

| 全量失败 | 对照结果与处理 |
| --- | --- |
| ChatOperationProposalCard 过期提示 | 本次回归：恢复通用 OPERATION_SNAPSHOT_STALE 原中英文提示，批量界面改用专属 stalePreview。原测试不改，相关74项通过 |
| context_pins 固定内容让出可调整材料 | 基点过、当前定向稳定失败。工具定义增大后原材料不足以触发超线：42480+17856<60723。仅把按真实预览计算的材料目标70%调到75%，原“小于80%”、合计超线、固定内容自身可容纳及真实预览/Worker断言全保留；该文件19项通过，未改生产门禁 |
| toolIcons 唯一图标 | 基点同样49≠50，1 FAIL/1 PASS，12.50秒。未改工具名/映射，不扩大本票范围 |
| agent_time::test_time_tools_share_call_budget | 基点同样 ok=False，与期望True不符 |
| context_retrieval::test_source_scope_shared_ref_version_archive_and_material_budget | 基点同样轮次FAILED，与COMPLETED不符 |
| context_retrieval::test_compacted_source_is_read_through_real_framework_tool | 基点同样未达终态 |
| server_process::test_second_sidecar_cannot_open_locked_data_directory | 基点同样第二进程10秒内未退出，未扩大超时；真实系统FFmpeg被实际使用，无跳过 |
| chat_workbench 重启后草稿提交、independent_agents RECORD、parallel_delegations 逆序完成 | 全量分别出现提案计数0、数据库锁、StopIteration；基点和当前相同节点定向均通过。未稳定复现，原因未定，保留风险，不能认定已修复或完全无关 |

基点前端记录 `20261031T025405Z-7553cdc6/frontend`；后端8节点4 FAIL/4 PASS，146.54秒，记录 `20261031T025436Z-18381343/backend`。证据已复制到当前 `.tmp/08/baseline-results/`，安装日志为 `.tmp/08/baseline-{pnpm,uv}-install.log`。当前4节点定向为3 PASS/固定内容1 FAIL，`.pytest-tmp-runs/20261031T025720Z-489d304a/backend`；随后只做上述必要修复，提交 `2654697`，未重跑第二次全量。后续74/19项通过不替代 `b9aa69b` 的全量失败结果。

清理前已确认基点无存活 Python/Node 进程、解析绝对路径与创建目录完全一致。`git worktree remove --force` 返回255“Directory not empty”，Git登记已移除，但该基点目录有残留；未换删除方式继续清理，未影响其他 worktree。浏览器服务此前已停止；临时脚本、数据库、截图、日志和基点残留均不加入提交。

## 隔离浏览器与真实 Worker

- 独立 API `43138`、Vite `1438`，独立目录 `.tmp/08/data-second`。无模型/用户密钥；只模拟官方 Tauri IPC/窗口。browser-use doctor 显示 daemon/连接不可用，使用本机已安装 Python Playwright/Chromium。
- 先校验令牌、Agent 目录、CORS、官方 IPC 和外观：`.tmp/08/preflight/result.json` PASS。首次 Vite 冷加载 page.goto 30s 超时，重试预热后通过；未扩大超时或放宽检查。
- 浏览器用旧延展卡的实际键盘 Tab/Shift+Tab/Enter 重新预览，打开新卡、改名保存修订 2，刷新恢复并检查基础版本；Tab 往返到批准与拒绝后 Enter 批准，原 Worker 完成两步骤。重复批准返回同一回执。
- 会话 `e2952fea-969b-4c44-b62d-0bbc923151d4`，旧卡 `561eaf2d-ab89-47f6-aaad-22fa031b0def`，Run `539664f2-f57f-46a3-b28f-7220d0c08a81`，执行结果 2 Operations 均 SUCCEEDED。新提案/编辑稿实际身份、基础/批准版本及结果见 `.tmp/08/browser-second/browser-result.json`。
- 六主题代表组合覆盖默认明暗中文 M/1680、Sage 英文 L/1280、Ink 英文 L/1100、暖黄中文 L/1000、Tokyo Night 英文 M/900。逐组经真实偏好 PUT、inspect_appearance、inspect_geometry；截图逐张目视复核，主要内容/动作可达。raw JSON 的 visual 字段由脚本保持 NOT_RUN，人工目视结论单独记录在此；这不代表真实 Windows 缩放。
- 第一轮浏览器在检查最终逐项结果时过早读取而失败，`.tmp/08/browser-result.json`/`browser.log` 保留；后续实际查询确认原 Run 完成且 2 项成功。第二轮用完整完成事实作条件等待，在独立新数据上复验 PASS，未修改生产业务来迎合驱动器。
- 截图和 API/浏览器脚本、测试日志、数据目录只作为临时证据，不加入提交。服务在最终全量前停止，仅清理本票创建的进程，保留数据和失败证据。

## 可重复桌面步骤（未验原生）

1. 在有效对话建立批量任务并保持待执行/等待状态，记录 Run 和计划版本；通过明确 EXTEND 请求追加目标或修订待执行项。
2. 打开工作台核对目标任务/基础版本、既有与追加步骤，编辑并等待保存后批准；检查原身份、依赖、批准修订和实际结果。
3. 同版本准备两张卡，先批准一张后批准另一张；旧版本拒绝，重新预览生成新卡，旧内容仍可查。取消/结束后重试，不自动合并或新建。
4. 用升级前数据启动新版，核对旧待确认卡只能重新预览、旧任务继续、成功项不重做。分别在真实 Tauri/WebView2、六主题、中英、大字号及 Windows 125%/150%/200% 检查关键操作和键盘焦点，逐层记录，不以浏览器替代。

## Standards

无可行动发现。已核对固定差异中的服务边界、事务、取消与版本检查、迁移、契约、双语及相关测试改动；未发现明确违反项目规范、且有实际后果的问题。无须仅因代码异味增加抽象或扩大重构。只读评审，未运行测试；实际运行与原生桌面表现不属于本轴结论。

## Spec

未发现可行动问题：未找到明确的需求遗漏、超出范围或错误实现。已核对固定 Run/基础版本、三档重新批准、旧卡与过期卡重新预览、身份和依赖保持、成功结果保留、执行事务及独立失败记账，以及页面和 Agent 的共用路径。真实模型、Tauri/WebView2、Windows 125%/150%/200% 仍为 NOT_RUN，不能宣称全部验收通过。只读评审，未运行测试。

两轴分别 0 项，均无待修问题。全量后提示文案四文件小修及预算夹具一行调整分别补评，Standards 0/Spec 0；只读补评不代替实际74/19项回归。真实环境验收及未稳定复现的全量失败另列，不与代码评审结论混合。

## 用户复核 P2：选步前数据库锁占用（2026-10-31）

- 问题：08 将 Run 写锁提前到选步前，但 OperationalError 分支仍先断言 operation_id 存在；真实 SQLITE_BUSY 因而变成 AssertionError，外层会把 Run 记为 FAILED 并跳过待执行项。
- 修复：先按原分类器识别临时错误；尚未选步时记录延期日志、停止本次推进，保留 Run=RUNNING，由现有 writeback/enqueue_trigger 交接新触发。已选步骤仍使用原重试额度和独立记账，非临时错误继续上抛。没有新增调度器、模型调用、工具或持久字段。
- 先在生产迁移 SQLite 上用独立连接 BEGIN IMMEDIATE 持有真实写锁：两项回归复现原断言失败，日志 `.pytest-tmp-runs/20261031T040500Z-d6119c63/backend`。修复后同两项通过，日志 `20261031T040551Z-0a469b77/backend`；覆盖连续1/3次交接、成功步骤不重做、待执行项/身份/结果不改变、步骤重试次数不消耗，以及锁释放后原 Worker 完成任务。
- 额外通过公开 AsyncSession.execute 接缝注入一次非临时错误，实际 JobRunner 仍将 Run/job 标为 FAILED、待执行项 SKIPPED，验证临时错误分支没有吞掉系统故障。此项为数据库边界替身，与上述真实锁竞争分别记账。
- 命令：`uv run --frozen --directory backend python -m scripts.run_tests backend tests/test_agent_batch_run.py tests/test_agent_undo_retry.py tests/test_batch_extension.py tests/test_agent_run_waiting.py`，112 PASS，日志 `20261031T040655Z-0f0e7633/backend`；当前范围 Ruff/格式/Pyright 通过。仅补跑受影响回归，未重复全量、未新增真实模型或原生桌面验收；前述固定提交的全量及双轴报告不覆盖本轮修复。

## 用户复核 P2：Agent 读取原步骤与创建类修订（2026-10-31）

- 核实基点 `04600e0`：模型工具面没有任务详情查询，摘要不包含原操作身份；create_course 无 item_id，无法按资料目标自动绑定原步骤。问题存在。复用只读 Tool → RunHistoryService.get_run_detail 路径补入 get_run，只允许当前会话读取，其他会话与不存在身份统一返回 AGENT_RUN_NOT_FOUND。
- get_run 返回实际任务版本、取消/执行状态、原计划与步骤身份；修订参数按现有 BatchPlanItemPayload 字段投影，去掉执行载荷的内部默认字段及空缺省值，避免 course_type 等字段无法送回计划工具。原计划仍保留顺序、依赖及引用。查询不批准写入，原 plan_batch_operations → 提案/编辑稿 → 按修订批准 → Run/Operation/Worker 路径不变，不修改匹配算法或按名称猜测身份。
- 接入：general 全部会话类型挂载，knowledge 仍保持原工具白名单；@budgeted 和 mark_output 复用统一次数、字符与持久消费，查询失败也计入额度。同步操作编号指引、过程图标及中英名称；无新 HTTP 接口、错误码或迁移。提示版本 v47/v48、聊天图 v22，旧 v21 未完成回答沿原 GRAPH_INCOMPATIBLE 门禁停止后重新提问，已建立的 Run 独立恢复。
- 实际路径验证：公开聊天提交 → 真实 Agent 装配/Middleware → get_run → 生产迁移 SQLite/详情 Service → 模型替身从真实工具结果读取身份和全部修订参数 → plan_batch_operations → 新待批准提案 → 原批准事务 → 实际 Worker。断言批准前原任务版本/名称不变，批准后只保留一个相同身份的建课操作，版本升2、仅执行一次，最终仅创建改名后的课程。仅替换模型供应商，不替换查询、匹配、批准或执行业务。
- 证据：初始用例遗漏 NEW 导致准备数据失败，日志 `20261031T052752Z-eae24b70/backend`，不算有效 RED；修正后缺查询工具导致轮次失败，RED `20261031T052908Z-eed463ad/backend`。严格使用查询原参数后另复现内部字段不兼容，`20261031T053603Z-c546f3c3/backend`；投影修复后两项通过，`20261031T053804Z-2fd6eca3/backend`。最终替身按正常继承和完整方法签名实现，端到端再次 PASS，`20261031T054832Z-6d60ae5b/backend`。
- 挂载矩阵、knowledge 白名单、预算及固定内容相关68 PASS：`20261031T053216Z-0de7c63d/backend`；参数投影修复后批量延展/预算/恢复57 PASS：`20261031T054042Z-e3ebb4bf/backend`；新增旧 v21 兼容节点1 PASS：`20261031T054334Z-58cb80fe/backend`。中途误写不存在节点的启动失败日志 `20261031T053144Z-44465ae4/backend` 保留，不算执行通过。
- 前端消息/双语/图标检查24 PASS、1 FAIL：`20261031T053858Z-b1b389ed/frontend`。唯一图标检查50≠51，原 delete_plan/delete_course 同用 Trash2；原有图标源码 Git blob `f3dc43df64761387aea8b312122426a83c61bbee`、依赖锁 `752d838d447afebceba447189ae207c7271c0ba6` 在当前基点与此前独立复现的 `1d89c394` 完全一致。原49≠50基点证据仍在 `.tmp/08/baseline-results/20261031T025405Z-7553cdc6/frontend`，新增 ClipboardList 未增加重复；不扩大本票修复历史图标问题，也不宣称此套通过。
- 范围检查最终 PASS：`.tmp/08/check-run-query-final.log`，前端 ESLint/Prettier/类型/构建及后端 Ruff/格式/Pyright 均过。首次类型检查发现测试替身受保护方法访问、变量初始化和继承签名问题，已按正常模型继承修正并重验；未放宽检查。未重跑全量或真实模型/原生桌面，原固定全量及双轴报告不覆盖此增补。
