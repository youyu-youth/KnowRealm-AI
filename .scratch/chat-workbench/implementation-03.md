# 03 学习计划字段与明确约束实施记录

状态：实现完成，ready-for-human；后端全量仍为红灯，真实模型及原生/系统缩放验收待执行。

日期：2026-10-25。实施基点：`48436626c65676ba120c07ae7fc7e366f5cca980`，当前分支 `feat/extend-dev-10-workbench`。

## 实现范围

- 复用既有 React/TypeScript + shadcn 工作台容器、持久编辑稿与修订确认。新增字段编辑覆盖内容、日期、时长、阶段、增删排序、四种动作类型及真实 Record/Concept 候选关联。条目拖放沿用 Pragmatic Drag and Drop，并保留上移/下移按钮和键盘路径。Plate 正文归 P0-B，本票不引入新依赖或编辑器实例。
- `draft_item_id` 仍由服务端分配并贯通正式计划项。新增 `client_item_id` 仅让首次保存尚未返回的连续输入定位同一新增项，不是业务写授权；业务载荷剥离客户端键。未知、重复、外稿与已删除的服务端条目身份仍拒绝。
- 明确保留才设置 `user_locked`；原页面和 Agent 的 `update_plan_item` 共用领域核心，普通改动保留已有状态，不自动置锁、不回填或清除存量锁定。重排稿按原始修订稳定身份保护继承项，排序不改变约束归属；共享阶段名同步保护。保留状态变化进入确认卡 before/after。
- 迁移 `0059_plan_daily_limit.sql` 只增加可空上限列，无存量 DML。草稿在既有修订 JSON 中保存 `daily_limit_minutes`；正式计划随版本保存。默认日预算仅提示，硬上限只约束当前稿件/计划，界面明确范围。
- 省略上限沿用上一修订/原版本，明确数值修改，明确 null/解除标志才取消；设置与解除的矛盾参数拒绝。生成、重排、采纳及当前计划项修改共享确定性累计校验，按实际日期计算，包含继承保留项。任意人工排期不要求与贪心排期逐项相同。超限稿可保存，采纳返回 `PLAN_SCHEDULE_INFEASIBLE` 及冲突日期/时长和调整方向。
- 计划级写锁后重读，串行检查同计划每日占用，避免并发改两项同时突破上限。当前版本/进行中目标及已完成只读在共享核心执法，跳过入口也不能清除 DONE 事实；旧版与完成回执保持。
- 新增只读 `/api/proposals/{id}/plan-draft/references?q=...` 复用本课与共享资料可见性及概念生命周期，带搜索和截断提示。引用及日期由领域端再次检查，不依赖 UI 候选。无新增错误码，复用现有码；OpenAPI、生成类型及双语同步。

## Agent 能力入口与边界

- 初次生成：`generate_learning_plan(goal_id, daily_limit_minutes?)` → 原 `PlanGenerationService` → 原排期器；明确上限同时进入轮次效果参数、恢复指纹及返回计划，无上限的旧调用保留参数形状。
- 重排：`regenerate_plan` 默认继承原计划上限，用户明确修改或解除时使用对应参数；原锁定项及新内容同算容量，超期限保留项在各授权档位提交时拒绝。
- 采纳：`confirm_plan` / 原提案事务 → `PlanDraftService.bind_confirmation` → 既有操作应用器 → `PlanService`，仍要求实际保存的稿件/修订，重试复用原回执。保存不等于批准。
- 当前项：`update_plan_item` / 原页面 PATCH → `PlanItemService`，复用快照、受控提案、审计与实际提交校验。布局和排序本身不增加 Tool。AI 修改当前草稿属于后续 04，不在本票增加另一套写工具。
- 框架工具参数依据 LangChain 官方 Tools 文档，拖放依据 Context7 的 Atlassian element adapter 文档。使用现有工具装配/预算/Middleware，无新 loop 或 Worker，未变更图状态及计量策略；可选参数保持旧调用兼容，不升级图/提示版本。

## 相关自动化与检查

统一入口为 `uv run --frozen --directory backend python -m scripts.run_tests ...`；下列路径相对仓库根，临时数据/日志均不提交。

| 范围 | 状态 | 证据 |
| --- | --- | --- |
| 超限稿保存与采纳拒绝首次 RED → GREEN | PASS | RED `.pytest-tmp-runs/20261025T062747Z-94da6abb/backend`；GREEN `.pytest-tmp-runs/20261025T062910Z-93a59a36/backend` |
| 计划编辑、学习计划、今日项、计划练习及错误码 58 项 | PASS | `.pytest-tmp-runs/20261025T064844Z-40d800a5/backend`，真实生产迁移 SQLite / ASGI API；生成替身仅覆盖相关原有测试的生成边界，不作为真实模型证据 |
| 计划领域 51 项，含并发容量、连续新增身份、省略/解除上限及克隆旧锁项拒绝 | PASS | `.pytest-tmp-runs/20261025T065253Z-5e2ea5e1/backend`；初次生成含明确上限与默认预算两种路径 |
| 最终计划领域及错误码 53 项 | PASS | `.pytest-tmp-runs/20261025T083141Z-6c8237fb/backend`；包含最终空白阶段校验，Tool 参数校验拒绝与公开 API 的受控 422 |
| 工作台/确认卡/原计划页面 73 项 | PASS | `.pytest-tmp-runs/20261025T064729Z-df3b9f6c/frontend`，jsdom + MSW |
| 最终界面/原页面/双语 76 项 | PASS | `.pytest-tmp-runs/20261025T082042Z-26eb89fd/frontend`，包含只读上限显示、正确的 QueryClient 重渲染及最终样式；jsdom + MSW |
| 双轴 Code Review | PASS | Standards 与 Spec 分别只读评审，修复上限意图丢失、过去日期身份豁免、直接执行期限检查、完成事实保护、确认预览及共享阶段保护后复核，无剩余 P1 |
| 范围格式/lint/双 TS/生产构建/Ruff/Pyright | PASS | `.tmp/03/check-changed-final.log`；最终交付复核见 `.tmp/03/check-changed-delivery.log`。初次新增测试的类型及未使用变量已修正 |
| OpenAPI 契约 | PASS | `pnpm --filter @knowrealm/api-types check`；生成物与生产导出一致 |
| 最终前后端全量 | FAIL | 前端 94 文件 / 890 项全部通过；后端 1506 通过 / 6 失败，保持红灯。 `.pytest-tmp-runs/20261025T065457Z-fc2101fd/`，源码冻结后执行；后续仅修正测试类型注解、将本票新增重排测试收紧为只替换供应商模型边界，以及两个既有错误码的中英文提示、Agent 回执中的具体冲突日期/分钟数与只读草稿/历史的上限展示，无业务行为改变；文案及只读展示调整后另补受影响回归 |

开发过程中的旧“手改自动锁定”断言失败已按新规格更新；一次回归中测试片段插错位置产生 NameError，已移动并在最终 51 项中通过，不作为历史失败豁免。尝试使用不存在的 tsconfig.app.json / tsx 检查入口失败，已改用项目现有构建及测试入口，未安装依赖或新增检查工具。

## 独立真实 API / SQLite 与浏览器

独立目录 `.scratch/chat-workbench/.tmp/03/data`，端口 API 43139 / 前端 1439。所有业务写入仅通过公开生产 API 或既有 Tool→Operation，使用生产 lifespan、迁移与 SQLite；未调用模型，未替换本票校验/事务。首次 API 身份记录在 `.tmp/03/seed.json`，最终公开 API 读取快照 `.tmp/03/api-snapshot.json`：draft `5b09793b-c1af-4eb0-9fc5-0c693a9e0254` 第 9 修订 APPLIED，plan `1da8cbdf-1416-4f0e-b751-5bed76609d31`。

路径：创建课程/目标/课程对话 → 原 `confirm_plan` 生成待确认提案 → API 读取真实修订 → 工作台编辑 → PUT 保存 → POST 按修订批准 → GET 正式计划及条目。固定数据 A/B/C 各 20 分钟，建议预算 60，显式上限 30；重排、删 B、修改 A 内容并保留，将 C 调整到第 3 天。先保存同日 40 分钟超限稿并调用真实批准接口，确认返回 422；调整日期后采纳并检查实际落库上限与保留状态。

- PASS：令牌、API 目录与 CORS 预检，`.tmp/03/preflight/result.json`。
- 首次浏览器业务闭环 PASS：`.tmp/03/browser-result.json`，无 page error。该脚本使用了不正确的 light_theme/dark_theme/font_size 字段，因此其中关于 Sage/Dracula 和大字号的声明无效，不作为四主题/字号验收证据。实际业务数据往返不受此问题影响。覆盖超限可保存但拒绝采纳、A/C 身份与保留跟随、增删阶段/条目、刷新恢复、四主题几何及 Tab 操作、真实采纳持久化。
- 最终六主题矩阵 PASS：`.tmp/03-corrected/matrix-result.json`，8 项检查，preferences_restored=true，无 page error。使用真实 light_theme_id/dark_theme_id/font_scale，逐项断言 API 响应、DOM data-theme、zh-CN/en-US 与实际 root font-size。组合为默认亮色 zh/M/1672、默认暗色 en/L/1099、Sage zh/L/900、Tokyo Night zh/M/1280、Retro Warm zh/M/1280、Ink zh/M/1280；M=16px、L=18px，均为浏览器模拟。复用 `inspect_geometry` 逐按钮滚动检查所属对象/祖先裁切与可视边界，复用 `assert_keyboard_order` 实际 Tab 到添加条目、阶段按钮。
- 初次截图仅证明实际默认明/暗状态，主题和字号名称不作数。最终六主题截图位于 `.tmp/03-corrected/verified/`，已逐一读取复核，控件、焦点与内容可辨。窄栏的阶段输入增加最小宽度，操作按可用空间换行，不挤成不可读的窄输入。
- Desktop UI Mastery 静态扫描对三个组合组件报 focus/hover 缺失；实际控件全部复用已有 shadcn Input/Textarea/Button/Checkbox/Select，其原语已有 focus-visible 与 hover，不向业务组件复制样式规则。浏览器键盘检查另行验证。

## 分层未验证项与环境恢复

| 层级 | 状态 | 范围 |
| --- | --- | --- |
| 真实模型/实际 Agent 语义执行 | NOT_RUN | 未调用供应商；工具函数/生成替身不能代替模型真实选择与消费验证 |
| 真实 Tauri/WebView2 | NOT_RUN | 本次仅独立 Chromium；原生拖放、IME、焦点与桌面进程重启尚未验 |
| Windows 125% / 150% / 200% | NOT_RUN | 未修改系统缩放，不用 viewport/DPR 代勾 |
| 浏览器六主题/实际字号视觉 | PASS | 修正字段并断言实际生效后重跑，六图逐一复核；不代表原生桌面 |

人工复现：在原生工作台准备同样 A/B/C；按上述顺序编辑、排序、删项、关联真实 Record/Concept、保留 A 并设置上限；核对保存/重启恢复、拒绝违规批准、原页面保留状态与只读旧版，再在各主题、中英、大字号和系统缩放下逐项验操作与焦点。

只修改隔离目录配置，未读写用户供应商配置、密钥或预算。本票前台 API / Vite 进程已通过所属执行会话停止，43139/1439 均不再监听，核对无本票同名残留进程；失败日志与数据库保留于本票临时目录。后台预览启动一次被自动审批拒绝（未提供具体原因），已使用前台受控进程完成隔离验证。


## 全量失败及开工基点比较

全量：`.pytest-tmp-runs/20261025T065457Z-fc2101fd`。前端 890/890；后端 1506 passed / 6 failed（47 分 38 秒），不宣称整体全绿。

当前定向：`.pytest-tmp-runs/20261025T075953Z-d2f53439/backend`，共 12 项，9 passed / 3 failed。本票的 6 项最新验收（包含供应商模型边界、真实领域生成、具体冲突回执、上限继承/克隆身份拒绝及错误码防线）全部通过；其余是全量失败六节点复测。

开工基点：`48436626c65676ba120c07ae7fc7e366f5cca980`，独立 detached worktree `E:/workspace/project/my/KnowRealm-AI-baseline-workbench03-20261025`；`uv sync --frozen` 独立 `.venv`，两边 Python 3.13.12，基点源码无改动。命令同为 `uv run --frozen --directory <对应backend> python -m scripts.run_tests backend <以下六个node ID>`，遵守统一入口与顺序，无超时或预算放宽。

基点结果 3 failed / 3 passed，原记录 `.pytest-tmp-runs/20261025T080452Z-33b588fc/backend` 已复制到本票 `.tmp/03/baseline-20261025T080452Z-33b588fc`。复测结果与全量分别保留，定向通过不抹去全量红灯。

| 全量失败节点 | 当前定向 | 基点定向 | 结论 |
| --- | --- | --- | --- |
| `test_agent_delegations.py::test_restart_reconciles_persistence_windows_without_repeating_child[provider_wait]` | PASS | PASS | 全量 ProcessingJob CANCELLED，期望 PENDING；未复现，不宣称已修复 |
| `test_agent_time.py::test_time_tools_share_call_budget` | FAIL | FAIL | 均为 payload.ok false，期望 true，基点同形态 |
| `test_context_retrieval.py::test_source_scope_shared_ref_version_archive_and_material_budget` | FAIL | FAIL | 均为轮次 FAILED/期望 COMPLETED，日志 chat_compaction_failed，基点同形态 |
| `test_independent_agents.py::test_knowledge_keeps_local_url_quotes[COURSE-library]` | PASS | PASS | 全量 sqlite database is locked，未复现，不宣称已修复 |
| `test_parallel_delegations.py::test_reverse_completion_rejects_third_child_and_nested_delegation` | PASS | PASS | 全量 coroutine raised StopIteration，未复现，不宣称已修复 |
| `test_server_process.py::test_second_sidecar_cannot_open_locked_data_directory` | FAIL | FAIL | 均为原 10 秒未退出；诊断 JSON 原样保存，未增加限时，基点同形态 |

以上测试文件及相关非计划生产逻辑未因本票修改；不把所有全量失败都归因为确定的历史失败。独立基点已核对路径、源码及进程后清理，日志保留，见 `.tmp/03/baseline-cleanup.txt`。


## 最终交付复核与证据边界

- 六主题最终矩阵还通过实际 Tab 路径、UI 确认真实提案及已批准稿只读上限显示；结果含实际 plan、draft_id、revision，可回查对应 SQLite。原第一次业务验收及第二次严格矩阵保存在不同目录，不覆盖旧错误证据。
- 修正矩阵过程中，第一次语言断言误把 HTML lang 当作 zh/en（产品实际是 zh-CN/en-US），另一次在组件尚未加载时做即时 is_visible 判断，均为驱动器问题；改为按生产语言映射及条件等待。首次还使用了不存在的 DARK_DRACULA，API 正确拒绝；最终采用实际枚举 DARK_TOKYO_NIGHT，并追加其他实际主题。失败报告 `browser-result.json`、`matrix-result-initial-race.json`、`matrix-result-unsupported-theme.json` 保留在 `.tmp/03-corrected/`，仅最终 `matrix-result.json` 作为六主题依据。
- 新增只读展示测试第一次重渲染时丢失 QueryClientProvider，`.pytest-tmp-runs/20261025T080819Z-5b8ae37e/frontend` 为 75 pass / 1 fail；按原测试方式保留 Provider 后，最终 76 项全通过，不归为历史失败。
- 全量前端对应只读上限、错误提示及阶段最小宽度补改前的代码；后端全量后只补错误详情并收紧测试替身。上述补改分别由最新 76 项前端、当前 12 项中本票 6 项后端及最终范围检查复核，最后还把 Agent 提交与草稿保存的空白阶段名称校验对齐，避免前者通过后在建稿时抛未处理异常；对应公开 Tool 拒绝及领域回归另行复核。不把原全量当作这些补改的全量证明。最终源码以本票提交 diff 为准，完整后端六项失败仍保留。
- 首次与纠正后的 API/Vite 进程均已通过各自所属执行会话停止；只使用本票独立目录，不修改系统缩放、日常数据或真实供应商配置。独立基点在复制证据后已移除。
- 最后新增空白阶段回归首次为 52 pass / 1 fail（`.pytest-tmp-runs/20261025T082814Z-d3eaad9f/backend`）：测试误以为框架参数校验会进入 Tool 并返回 ok=false，实际在调用前抛出 ValidationError。按真实契约断言，并补公开 API 的 422/PROPOSAL_PAYLOAD_INVALID，最终 53 项通过；生产逻辑未因该测试失败放宽。最终两文件 Ruff 格式/lint、Pyright 与 OpenAPI 契约另行复核通过。

## 2026-10-25 自动保存输入空白修复

- 确认 P2：内容与阶段名称的服务端校验会 strip 首尾空白，自动保存回执清空原编辑缓冲后改用服务端值，导致输入中的尾部空格/换行消失。修复仅在内容和阶段名称控件保留原始输入至失焦；自动保存、服务端清洗、修订与确认继续沿用既有实现，无 API 或 Agent 能力变更。
- 在 `DurablePlanDraft.test.tsx` 的 MSW 回执模拟生产 strip，新增内容尾空格、末尾换行、阶段名称尾空格三组用户操作回归：等待保存后继续输入 Redis，并检查失焦后回到规范化结果。修复前 3 failed / 6 passed，记录 `.pytest-tmp-runs/20261025T140231Z-46d495b3/frontend`；修复后该文件及确认卡共 68 passed，记录 `.pytest-tmp-runs/20261025T140325Z-f8a5bc07/frontend`。范围检查记录 `.tmp/03/autosave-whitespace-check.log`。
- 本轮只验证相关前端自动化及范围检查，未重跑全量，也未验证真实模型、Tauri/WebView2 或 Windows 系统缩放；此前全量红灯与原生待验状态保持。

## 2026-10-25 结构操作阶段数量修复

- 确认 P2：连续片段重建会把独立中间项后的原阶段拆成两组，7 个初次阶段变为 9 个（上限 8），15 个重排阶段变为 17 个（上限 16）。独立操作改为先移出该项，再将新阶段插在原阶段剩余组之后；其余原阶段及同名阶段边界保持，条目身份随原项。
- 重建函数统一检查实际阶段数，结构变更只有满足当前 8/16 上限才进入自动保存；上移/下移按钮使用同一判断，拖放提交也经此检查，不只检查操作前的阶段数。同阶段有效排序继续可用。
- `DurablePlanDraft.test.tsx` 新增 8/16 两组回归，MSW 模拟超限保存 422，验证中间项独立只增加一个阶段、A/C 同组、同名阶段未合并、达到上限后的拆分和超限移动禁用，以及有效排序仍能保存。初次测试错误使用评审中的按钮名称“独立为阶段”，改为产品实际名称“独立阶段”后才得到真实 RED：`.pytest-tmp-runs/20261025T141138Z-ec7da964/frontend`，2 failed / 9 passed；修复后相关草稿与确认卡共 70 passed，见 `.pytest-tmp-runs/20261025T141231Z-920c8f0b/frontend`。范围检查记录 `.tmp/03/phase-count-check.log`。
- 本轮为相关前端自动化及范围检查；未修改后端约束，无新 API/Agent Tool，未重跑全量或验证真实 Tauri/WebView2、原生拖放与 Windows 系统缩放。

## 2026-10-25 独立任务名称

- 用户截图中的联动输入实际绑定共享阶段名称。经用户明确选择，每项任务新增独立 `title`，名称修改只定位当前条目；阶段名称单独显示，每阶段仅一个编辑入口。内容仍单独编辑，名称输入保留至失焦，沿用此前空白保护。旧数据未填名称时显示该项内容，不把原阶段名称复制为所有任务名称。
- 迁移 0061 仅为 `learning_plan_items` 增加可空名称列；草稿、修订、确认落库、正式计划读取/编辑和重排保留项贯通该字段。Agent 复用 `confirm_plan`、`update_plan_item`、`get_plan`、`regenerate_plan` 与原领域/受控写链路，不新增 Tool、授权路径或模型调用。旧项名称为空时快照不序列化该键，避免仅因新增字段使旧确认快照失配；用户实际改名仍触发正常快照校验。
- 后端初次 RED 为旧参数模型拒绝任务名称，`.pytest-tmp-runs/20261025T152658Z-13609fb3/backend`；最终计划领域/错误码 53 项通过，`.pytest-tmp-runs/20261025T153531Z-a67bd372/backend`，包括名称随身份排序、重开、确认、页面 PATCH、Agent 修改和锁定项重排保留。中途一项测试因读取夹具未投影新增列而失败，补列后通过，未放宽生产校验。
- 前端最初 5 项因名称/内容默认相同导致旧 `findByDisplayValue` 定位不唯一；改为按“计划内容”可访问名称定位原断言。最终 87 项通过，`.pytest-tmp-runs/20261025T153258Z-0102b536/frontend`，涵盖同阶段三项独立命名、保存重开、名称尾空格、旧阶段数量与原计划页面回归。双语及生成类型已同步。
- 静态检查：前端 ESLint/Prettier、双 TS 与生产构建通过（`.tmp/03/task-title-check.log`）；该次完整范围检查随后被新提示词一处 Ruff 长行拦下，拆行修正后对全部受影响后端文件单独运行 Ruff、格式和严格 Pyright，结果均通过。OpenAPI 契约检查通过，未重复生产构建。
- 独立真实 API/迁移 SQLite 与 Chromium：`.tmp/03-titles/result.json` 为 PASS，无 page error；实际修改 A、保持 B/C/正文/阶段、刷新恢复、按修订确认后读取正式名称均通过，含外观生效与确认按钮几何检查。`edited.png` 已目视复核；使用官方 Tauri IPC mock，非真实 WebView2，也未调用真实模型。首次种子使用次日日期被初始排期校验正确拒绝，改为确定性排期要求的当天后完成验证，生产校验未改。隔离 API/Vite 已停止，未操作用户日常数据。
- 本轮未重跑全量；此前全量红灯保留，真实模型、Tauri/WebView2、Windows 系统缩放仍未验。使用更新后的代码重启 Desktop，加载新后端及迁移后再验证实际桌面。
