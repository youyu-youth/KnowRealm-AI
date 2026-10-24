# 工作台 01 实施与分层验收

日期：2026-10-24。开工基点：`1a64889`，工作区干净。

状态：代码已实现，`ready-for-human`；本票相关门禁通过，全量红灯及真实模型/原生桌面/系统缩放边界分别保留如下。

## 实施范围

- React/TypeScript 工作台容器负责目录、对象排列、并排对照、独立滚动、收纳、放大还原及按会话恢复；Pragmatic Drag and Drop 只排列视图，按钮提供键盘替代，不改变计划步骤或原对象。
- 先提取 `GoalCard`、`PlanBody`、`QueryError` 和 `PlanPhasesPreview`，原管理页与工作台共用。提案卡按稳定提案 ID 定位，完整预览和确认只在工作台维护；非计划提案保留原入口，右栏真实能力在工具架可达。
- GET `/api/chat-sessions/{session_id}/workbench` 只读聚合原提案、账本、Run、Job、目标和独立计划版本。COURSE 聚合全课目标，其他范围只列本会话实际关联目标，不以 Record 的 course_id 扩展到全课。失效挂载返回 unavailable，不读取对象正文。
- 直接生成复用 `ChatTurnToolEffect` 固定调用身份、生成中坐标与完整结果，恢复查询不重新生成。后台生成复用 PLAN_DRAFT Worker，以账本 `awaited_job_id` 找回真实操作及会话，无消息提案可恢复。生成完成与计划采纳分别表达。
- 仅持久化对象标识、焦点、折叠、排列、滚动与分栏白名单，不复制业务正文、授权令牌或运行事实；业务读取和刷新归 TanStack Query。对象关闭/重开保留阅读偏移，异步加载后恢复有效位置，用户操作即停止自动定位。关闭和切会话不调用取消、删除或创建 API。
- 待确认提案关闭后保留已挂载编辑组件并隐藏，重新打开复用临时编辑；隐藏时注销拖放。仅在当前工作台挂载期保留，卸载时释放，不增加正文持久化。
- 原领域 Service、受控确认和授权规则保持；没有新增 Agent Tool、Agent loop 或调度器。Plate 已按官方文档及用户配置的 MCP 核对路线，富文稿属于 P0-B，本票不安装无消费方编辑器。Plate MCP 当前未配置项目 registry，不为本票改写其配置。人工草稿正文跨重启保存由 02 交付。

## 测试接缝与证据

用户确认两个接缝：聊天组件公开操作、sidecar 公开 API。新增回归只覆盖打开/去重/关闭/恢复/调宽/焦点及目录来源关系；原提案、计划与 Worker 测试继续复用。

| 层级 | 当前结果 | 证据 |
| --- | --- | --- |
| 组件自动化（jsdom/MSW） | PASS：原提案/双语等相关 60 项；末次工作台/设置页 36 项，包括调宽方向和昵称复测，两组不相加 | `.pytest-tmp-runs/20261024T024715Z-f2dfbafd/frontend/result.json`、`.pytest-tmp-runs/20261024T035256Z-b42f628c/frontend/result.json` |
| 真实 API/迁移 SQLite/生产 Worker（模型替身） | PASS：末次相关 12 项，覆盖五档范围、历史版本、失效挂载、直接生成执行中/完成/重启、后台生成、无提案 Run、无消息提案、生成预算和提示词版本 | `.pytest-tmp-runs/20261024T040058Z-58353238/backend/result.json` |
| 浏览器预检 | PASS | `.tmp/preflight/result.json`，API 及 CORS 200，无业务 HTTP 错误 |
| 浏览器真实 API 交互及几何 | PASS：12 组四主题/中英/字号/宽窄窗；指针与键盘调宽、放大/Esc、刷新身份恢复、Pragmatic 原生 HTML 拖放、Tab 到批准 | `.tmp/browser/result.json` 及逐组截图。使用官方 Tauri mock，未调用真实模型 |
| 浏览器阅读位置 | PASS：长计划滚动后关闭/重开及立即刷新恢复；窄窗放大后切回对话，会话列表可达 | `.tmp/browser/reading-position.json`，原公开 API 创建 15 项计划，无 page error |
| 浏览器工具架调宽 | PASS：实际指针左拖加宽，方向键右移缩窄，双击复位，独占工作面无无效拖柄 | `.tmp/browser/tools-resize.json`；宽度 18→21.625rem，无 page error |
| 人工视觉 | PASS：抽查默认亮/暗、sage 宽窗、ink 英文大字号、亮色大字号窄窗及长计划恢复截图 | `.tmp/browser/` 对应截图；已修复草案正文竖排及批准按钮挤压 |
| 范围 lint/格式/双 TypeScript/生产构建/Ruff/Pyright | PASS：包含末次分栏、刷新保存、提示词版本及断言修复 | `.tmp/check-changed-complete.log`，`pwsh -NoProfile -File scripts/check-changed.ps1 -Base 1a64889` 退出 0 |
| 全量测试 | FAIL：前端 874 通过/1 超时；后端 1496 通过/6 失败。两条版本旧断言修正后通过，其余四条在基点同形复现；前端超时在当前/基点单文件均未复现。不宣称全量通过 | `.pytest-tmp-runs/20261024T024822Z-12c93deb/`，统一入口 `uv run --frozen --directory backend python -m scripts.run_tests all` |
| 契约、双语一致性 | PASS | `pnpm --filter @knowrealm/api-types check` 退出 0，包含 OpenAPI 及生成 TS 类型比对；双语检查包含在上述 60 项回归中 |
| Code Review（原交付） | 原交付 Standards 与 Spec 两轴及分栏修复复核为 0 / 0；后续人工复核发现关闭草案编辑丢失及目标进度误报，修复与验证见下文 | 恢复窄窗会话列表；生成结果首次/重放均计输出预算；修复放大后切面、关闭对象阅读位置丢失及工具架调宽方向 |
| 真实模型 | NOT_RUN | 无真实模型请求，无模型消费声明 |
| 真实 Tauri/WebView2 | NOT_RUN | 浏览器 mock 不等同于原生桌面 |
| Windows 125% / 150% / 200% | NOT_RUN | viewport/字号检查不等同于系统缩放 |

补充回归：`.pytest-tmp-runs/20261024T024554Z-cc35c54c/backend/result.json` 共 10 项通过，覆盖目录历史版本、五档范围、直接/后台生成及生成结果恢复预算。供应商模型是唯一替身，业务 Service、事务、迁移 SQLite 和 Worker 均使用生产实现。

末次分栏修复按公开组件入口红绿验证：`.pytest-tmp-runs/20261024T035222Z-ad066eb0/frontend/` 复现右侧工具架方向相反（18→右箭头→19）；修正左边缘增量并隐藏独占工具架时无效的调宽柄后，`.pytest-tmp-runs/20261024T035256Z-b42f628c/frontend/` 的工作台与设置页 36 项全部通过，昵称用例单文件未复现全量超时。

## 全量失败与基点对比

使用仓库外独立 worktree `KnowRealm-AI-baseline-workbench01-1a64889`，冻结安装独立 `.venv` 和 `node_modules`，不借用当前源码或依赖。各测试和安装顺序执行；基点设置测试自动生成的 routeTree 只有换行差异，`git diff` 无文本变化。

| 用例/失败 | 当前与基点结果 |
| --- | --- |
| `test_time_tools_share_call_budget` | 当前及基点均 `assert False is True` |
| `test_source_scope_shared_ref_version_archive_and_material_budget` | 当前及基点均 FAILED≠COMPLETED，日志为 compaction failed |
| `test_knowledge_uses_real_scoped_retrieval_and_citations[COURSE]` | 当前及基点均 SQLite `database is locked` |
| `test_second_sidecar_cannot_open_locked_data_directory` | 当前及基点均超过原 10 秒限制，诊断 JSON 保留；不放宽时限 |
| 设置页“昵称限制 20 字” | 全量 5 秒超时；当前 36 项、基点 34 项单文件复测均通过，不声明超时已修复 |
| 普通/研究提示词版本断言 | 本次升版漏同步旧断言，已更新至 v40/v41，末次相关 12 项中均通过 |

基点后端使用统一入口及四个精确 node ID（上表前四项），结果 4 failed；前端使用 `scripts.run_tests frontend src/pages/settings.test.tsx`，结果 34 passed。证据已复制到 `.tmp/baseline-runs/20261024T035734Z-5b56a1cc/backend/` 与 `.tmp/baseline-runs/20261024T035932Z-584173e9/frontend/`，依赖安装日志为 `.tmp/baseline-uv-install.log`、`.tmp/baseline-pnpm-install.log`。末次修复后仅重跑相关入口，未用筛选结果替代原全量红灯。

## P2 补修：关闭草案视图保留临时编辑

- 已确认属于 US016 缺陷：关闭视图移除布局 key 时卸载编辑行，而未提交内容只有组件状态；关闭后重开会还原原提案。不能用 02 的跨重启持久化边界排除此问题。
- 公开组件回归先修改日期、时长、顺序并删除一项，再关闭重开：修复前条目从 2 项恢复为 3 项，RED 见 `.pytest-tmp-runs/20261024T052322Z-36a3b734/frontend/`。
- 修复仅在当前工作台内存中保留已关闭提案的组件实例；目录打开复用原实例，布局仍记为关闭，未打开的提案不会预先挂载，业务载荷和持久化白名单不变。关闭不提交，只有明确确认才发送编辑后的载荷。
- 工作台与原提案卡相关 58 项通过，包含四类编辑保留及确认请求载荷，见 `.pytest-tmp-runs/20261024T052446Z-ee53ab19/frontend/`；范围 ESLint/Prettier、双 TypeScript 与生产构建通过，见 `.tmp/check-changed-draft-retention.log`。
- 本次未重跑无关全量，未执行真实 Tauri/WebView2；切换会话或重启后的正文保存仍由 02 交付，原全量红灯和原生验收边界保持。

## P2 补修：已有生效计划的目标误报“暂无计划”

- 已确认并复现：工作台目标视图始终向共享 GoalCard 传入 `progress=null`，即使版本接口返回生效计划，也不读取明细，进度仍显示“暂无计划”。RED 见 `.pytest-tmp-runs/20261024T053503Z-33a74396/frontend/`（已有计划、详情失败两项失败，无计划场景通过）。
- 修复仅在工作台目标视图复用 `usePlanDetail` 读取生效版本，按原学习计划页面的 `DONE` 数/全部计划项数展示；跳过不计为完成，历史版本入口保留。版本或明细加载时显示加载状态，读取失败显示错误，不误报空态；无计划时不请求明细。
- 新增已有计划、无计划、详情失败及受控延迟加载四个公开组件回归，与工作台及原学习计划页面共 15 项通过，见 `.pytest-tmp-runs/20261024T053644Z-0239ea9b/frontend/`。范围 ESLint/Prettier、双 TypeScript 和生产构建通过，见 `.tmp/check-changed-goal-progress.log`。
- 共享 GoalCard、原管理页、后端及契约未改动；本次未运行无关全量和真实 Tauri/WebView2，原验收边界保持。

Desktop UI Mastery 检查按 Raskin 的稳定阅读焦点及 Kowalski 的直接反馈落实：新对象不抢焦点，调宽不播放过渡。slop lint 的焦点/hover 警告来自未展开共享 Button；实际组件继承 `components/ui/button.tsx` 的 focus-visible ring 与 hover 变体，不重复添加样式。

## 可重复的桌面步骤

1. 在隔离目录准备同课程多条 Record、目标和历史计划，以及本会话的待确认计划、无消息草案和直执行 Run。原生应用使用独立数据目录启动；不使用日常数据库。
2. 分别进入 FREE、RECORD、LIBRARY_ITEM、COURSE、ALL 对话，打开工作台。确认课程聚合与 Record 局部不混淆，删除挂载对象后保持原发送/读取限制。
3. 从消息摘要与目录打开目标、提案、特定计划版本和 Run；重复打开不新增视图，历史入口仍指向原提案和计划版本。
4. 调宽三条分栏，使用方向键/Home/End、双击复位；收纳目录和工具架、并排对照、放大后 Esc 还原。用视图拖柄和上移/下移按钮排列，对照原 Run 依赖与计划项顺序没有业务变化。
5. 修改待确认计划日期或时长，再收起工作台；确认没有发生业务写入。明确批准时才走原提案入口；完成、跳过、修改已生效计划项仍按原服务验证，历史版本只读。
6. 打开多个对象，滚动、切换会话、重启；确认对象身份、有效位置和白名单布局恢复，关闭视图不删对象、不取消任务。人工编辑稿尚不承诺重启恢复。
7. 未配置模型时读取已有对象；新生成对象出现只增加目录/摘要，不替换阅读焦点。分别记录受理、执行中、生成完成、采纳与 Run 结果。
8. 分别在真实 Windows 125%、150%、200% 下执行关键路径，对各主题、中英、字号及焦点逐项记录 PASS/FAIL/NOT_RUN，保留截图及对象/提案/Run/Job 身份。

## 环境与清理

浏览器隔离服务为 `.tmp/server.py`（端口 43137），独立数据位于 `.tmp/data`；前端为本票启动的 1437。源对象经生产 API、Tool 和 Service 创建，无真实模型。临时脚本、数据库、日志和截图均不加入 Git；结束时只关闭本票启动的服务，保留证据目录。项目原有数据和进程不改动。

实际清理：本票 43137/1437 服务已按端口和进程命令核对后关闭，证据已保留。Git 已移除本票基点的 worktree 登记，但删除目录时返回 Directory not empty；随后原生 PowerShell 清理被自动审批策略以 `blocked by policy` 拒绝，未尝试其他删除方式。残留目录为 `E:\workspace\project\my\KnowRealm-AI-baseline-workbench01-1a64889`（依赖及部分文件）；不宣称其已清理。仓库内其他会话的 `.scratch/ktbg_review/` 未改动或提交。
