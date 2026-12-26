# 02 学习计划编辑稿持久化实施记录

日期：2026-10-24。基点：`45c3292c754a5d6de922c35026d1787348b2b6b8`。

## 实现与边界

- 迁移 0058 新增 `learning_plan_drafts` 与只追加的 `learning_plan_draft_revisions`。每个新学习计划确认提案在创建事务内取得稳定稿件身份及原始修订；原提案、当前编辑、实际批准修订和正式计划分别可查询。
- GET/PUT `/api/proposals/{id}/plan-draft` 提供真实读取、条件保存与实际提交修订；`/revisions/{revision}` 读取历史，`/restore` 经现有领域校验恢复为新修订。旧修订写入、重复条目身份、外稿或已删除条目身份、失效引用及日期均受校验，失败不改已保存稿。
- 条目身份由服务端 UUID 分配，排序、删项及再次保存不改变存续项身份；新项不复用已删除身份。批准时将该身份沿用到实际计划项，Record/Concept 关联仍由原领域规则校验。
- 确认必须绑定 `draft_id` 和 `draft_revision`，不再通过确认请求夹带未保存载荷。提交事务中绑定修订、重新校验、执行领域写入、保存实际回执；同一批准修订的并发/断线重试返回原业务结果。
- 普通消息不拒绝草稿。明确放弃和另做方案分别记录 `DISCARDED` / `REPLACED`，旧提案保持不可执行；不取消独立 Run，不恢复历史授权。保存不启动业务、不调用模型、不写学习证据。当前只处理已有 `OP_PLAN_CONFIRM` 草案，尚无生效计划，因此 `base_plan_id` 为空；生效计划调整继续沿用原有受控入口。
- 历史已批准但没有编辑稿的提案，只提供明确标记的批准快照，不伪称可恢复原始建议；能读取正式计划时复用其条目身份。
- 工作台复用 React/TypeScript、原 shadcn 控件及 01 的 Shell/Pragmatic 接线。自动保存串行执行，失败输入只在当前进程 Query 缓存和编辑运行态保留，跨视图可重试；已保存正文和历史始终来自 SQLite。保存前取消旧读取，重载只清除用户点击时那份输入，外部批准后重新读取实际批准稿。
- 不增加依赖、通用版本平台、调度循环或 Agent Tool。Agent 仍经 `confirm_plan` / 现有提案和领域执行 Service；AI 修改当前稿及 Plate 正文属于后续票。
- 新表随原 `VACUUM INTO`、导出、导入与滚动备份进入数据目录；仅剩编辑稿时仍判为非空库。OpenAPI、生成类型、错误码与双语文案已同步。

## 自动化及生产入口证据

统一入口：`uv run --frozen --directory backend python -m scripts.run_tests ...`。`.pytest-tmp-runs/...` 相对仓库根，`.tmp/...` 相对本记录所在目录；均不提交临时文件。

| 范围 | 状态 | 证据 |
| --- | --- | --- |
| A/B/C 重排、删 B、API 新增 D、不复用身份、保存幂等、旧修订写拒绝、重启恢复、并发批准与正式条目关联 | PASS | `backend/tests/test_plan_editing.py`，首次 RED `.pytest-tmp-runs/20261024T061158Z-6d1146eb/backend`；首次 GREEN `.pytest-tmp-runs/20261024T061449Z-4d4d40eb/backend` |
| 计划编辑、学习计划、工作台、批量执行及错误码相关 72 项 | PASS | `.pytest-tmp-runs/20261024T064414Z-a0564786/backend`，含真实 API/生产迁移 SQLite、实际 ChatTurn Worker、历史恢复、旧提案、备份导出导入与非空库保护；模型仅在供应商边界替换 |
| 保存失败保留及重挂载重试、迟到旧读取、重载期间新输入、外部窗口批准四项 | PASS | `.pytest-tmp-runs/20261024T064955Z-6e5c4e39/frontend`；jsdom + MSW，不代表原生桌面 |
| 工作台、确认卡、保存/并发输入与双语一致性 65 项 | PASS | `.pytest-tmp-runs/20261024T065819Z-98e82edf/frontend` |
| 范围 ESLint、Prettier、双 TypeScript、构建、Ruff 与 Pyright | PASS | `.tmp/02/check-changed-final.log`；最终源码再次检查见 `.tmp/02/check-changed-stable.log` |
| 契约一致性 | PASS | `pnpm --filter @knowrealm/api-types check` |
| 前端全量（初版） | PASS | `.pytest-tmp-runs/20261024T065938Z-c9a8fbc8/frontend`，884/884，对应 `6133257` 的前端源码；下述重挂载竞态补修后未重跑全量 |
| 领域边界修复后相关后端 | PASS | `.pytest-tmp-runs/20261024T074044Z-dcd75fae/backend`，176/176，含计划编辑、学习计划、工作台、公共导入守卫、批量执行、共享引用与普通消息保留；Ruff/格式/Pyright 见 `.tmp/02/check-changed-lifecycle.log` |
| 后端全量 | FAIL | `.pytest-tmp-runs/20261024T074620Z-495d4f70/backend`，1503 passed / 3 failed / 7 warnings，2718.33 秒；runner 状态 FAILED、退出码 1、总耗时 2727.78 秒，源码 `e3a1331`，dirty 仅验收文档 |

原先确认时编辑载荷的回归已适配为真实保存后绑定修订确认，未移除其日期、目标和引用校验断言。批量执行夹具只适配学习计划确认接缝，不改变其他提案的确认方式。

02 初版全量命令：先执行 `uv run --frozen --directory backend python -m scripts.run_tests all`，前端完成、后端进程消失后保留原 RUNNING 记录，不伪造结束状态；领域边界修复、相关回归及复核后，在稳定源码执行 `uv run --frozen --directory backend python -m scripts.run_tests backend` 完整补跑后端。两套完成结果对应相同前端源码；后端结果对应 `e3a1331`，后端源码此后未变化。没有筛选或放宽时限。完整后端三项失败是下表两项及 `test_knowledge_keeps_local_url_quotes[COURSE-record]` 的 `sqlite3.OperationalError: database is locked`。全量保留红灯，不能用相关回归通过替代。

### 保存中重挂载的竞态补修（2026-10-24）

- Review 发现的时序确实可复现：开始保存后卸载并重挂载，新 GET 持有 r1；保存先返回 r2，GET 后返回 r1，界面时长从 45 回退到 30。此前回归只覆盖读取先于保存的顺序。新增用例通过真实组件与 QueryClient 执行，MSW 仅控制 HTTP 返回顺序。
- RED：`.pytest-tmp-runs/20261024T131651Z-fe399366/frontend`，新增用例在时长断言失败（期望 45、实际 30），原四项通过。GREEN：`.pytest-tmp-runs/20261024T131740Z-790d0ea6/frontend`，5/5。
- 修复只在保存响应写入缓存前再次 `await cancelQueries({ queryKey, exact: true })`，阻止保存期间新启动的读取迟到覆盖；保留保存前取消、串行保存和未保存输入逻辑。复用 QueryClient 的查询取消能力，无新依赖、API 或业务授权变化。
- 修复后相关工作台、确认卡与目标视图 67 项通过：`.pytest-tmp-runs/20261024T132724Z-08a5a17d/frontend`。新增用例在迟到读取结束后验证正文、已保存修订及确认提交均保持 r2。范围 ESLint、Prettier、双 TypeScript 与构建通过，日志见 `.tmp/02/check-changed-remount-save.log`；本次未重跑前后端全量或原生桌面验收。

### 旧修订确认失败的就地恢复补修（2026-10-24）

- 已复现：另一窗口将稿件保存为 r2，当前视图确认 r1 后收到 409；提案仍为 PENDING，原失败路径只刷新提案查询，稿件继续显示 r1。新增确认卡组件用例失败于无法读取“已保存，修订 2”，其余 55 项通过：`.pytest-tmp-runs/20261024T133435Z-40af9525/frontend`。
- 修复仅在现有失败回查中精确失效 `planDraftKey(proposalId)`，让当前挂载稿件重新读取；不清理稿件的未保存输入子键，不改变确认权限或服务端行为。单文件首次 GREEN：`.pytest-tmp-runs/20261024T133519Z-38aa0be4/frontend`，56/56。
- 新增两项回归：不重开视图即可读到 r2，并由下一次点击明确确认 r2；确认途中切换返回并留下保存失败的本地输入后，迟到的确认失败触发回查仍保留输入、错误状态和禁用确认。真实组件/QueryClient，MSW 控制外部 HTTP，提案查询始终返回 PENDING。
- 相关确认卡、工作台、稿件与目标视图 69 项通过：`.pytest-tmp-runs/20261024T133727Z-f7ff912f/frontend`；范围 ESLint、Prettier、双 TypeScript 与构建通过：`.tmp/02/check-changed-confirm-conflict-final.log`。本次未重跑全量或原生桌面验收。

### 生成记录入口与待确认稿查询补修（2026-10-25）

- 只读核对用户截图对应的真实会话：展开的生成效果是旧 20 项结果，当前另有 3 项 `OP_PLAN_CONFIRM` PENDING 提案及修订 1 的持久编辑稿，两者内容不同。该提案并未丢失；直接生成记录没有提案关联，界面缺少从只读记录找到当前稿的入口，`get_plan` 又只查询生效计划。
- 生成记录增加明确只读标识，将已有提案入口移到正文前；无直接关联时，提供同目标待确认稿的导航入口。仍打开原有编辑组件及确认/放弃动作，不把旧 20 项改成新 3 项，不为历史结果伪造提案关联或批准。
- 既有 `get_plan` 通过 `PlanDraftService.pending_for_goal` 返回当前会话、当前目标的待确认/失败稿及最新已保存修订和正文；保留原 `plan` 字段，新增只读 `drafts`，排除其他会话、终态与已删除稿。旧提案没有稿件行时只读原载荷，不创建身份。查询及聊天“确认”不改变提案状态，仍需对实际预览的修订显式批准。无新 Tool、HTTP 契约、迁移、依赖或授权路径。
- 前端 RED `.pytest-tmp-runs/20261025T005821Z-54766c21/frontend`：原回归加入旧 20 项记录和独立 3 项稿，因缺少入口失败；GREEN `.pytest-tmp-runs/20261025T005952Z-61eff29b/frontend`。后端 RED `.pytest-tmp-runs/20261025T010057Z-b0ae23ae/backend`：真实 Worker 保存修订 2 后查询缺失 `drafts`；GREEN `.pytest-tmp-runs/20261025T010214Z-22e9ac99/backend`。
- 最终相关后端 82 项 PASS：`.pytest-tmp-runs/20261025T010552Z-971a60a2/backend`，包含学习计划、编辑稿、工作台、公共导入守卫及工具预算。相关前端与双语一致性 72 项 PASS：`.pytest-tmp-runs/20261025T010907Z-5bfde23a/frontend`。范围 ESLint、Prettier、双 TypeScript、构建、Ruff 与 Pyright PASS：`.tmp/02/check-changed-generation-entry.log`。
- 当前源码在独立进程以 SQLite `mode=ro` 调用真实库上的 `get_plan`，返回无生效计划、1 份 PENDING 稿、修订 1、3 项，与原库事实一致：`.tmp/02/entry-recovery/live-read-result.json`。该检查不经过仍在运行的旧后端、不调用模型、不批准用户计划；桌面必须完整退出并重新启动以加载后端修复。
- 独立 API `43148`、前端 `1448` 与数据目录 `.tmp/02/entry-recovery/data` 复现“20 项旧记录 + 3 项当前稿”。历史生成效果是固定 ORM 数据夹具，不作为真实模型生成验收；3 项稿经生产 Tool/Service 创建，界面编辑、保存、批准与重复请求使用真实 API/SQLite。Browser Use doctor 无 daemon/连接，改用已安装 Playwright，官方 Tauri mock 只替换 IPC/窗口外壳。
- 浏览器预检、入口与 3 项编辑控件、编辑后稳定身份、切换/刷新及旧 20 项预览保留 PASS：`.tmp/02/entry-recovery/edit-result.json`。实际重启独立服务后，四主题各两组（中文 M 宽窗、英文 L 窄窗）几何、入口实际 Tab/Enter、保存恢复、确认与幂等 PASS：`resume-result.json`。8 张矩阵截图及入口/初始 3 项截图已逐张人工复核；新入口各组合的几何与键盘另有断言。
- UI 启发式 linter 对共享 Button 未内联 focus/hover 报警；已核对 `components/ui/button.tsx` 的既有状态样式并通过实际键盘焦点验证，未添加重复 class 或放宽配置。本次未重跑全量、真实模型对话、Tauri/WebView2 或 Windows 系统缩放，不改变初版全量红灯及原生待验状态。
- `code-review` Standards：0 项硬违规、0 项需处理异味；Spec：0 项遗漏/越界/错误实现。两轴仅只读复核，未启动测试。测试 API 与前端已关闭，端口无监听；保留证据，不提交临时脚本、数据库、日志或截图。

### 第二版重排稿编辑补修（2026-10-25）

- 用户所述“第二版待确认卡只有确认/取消”可复现。真实库以 `mode=ro` 核对：截图对应 `OP_PLAN_REGENERATE` 提案，共 23 项，当前已 APPLIED；第一版 `OP_PLAN_CONFIRM` 为另一提案。原前端仅让首次确认使用 `DurablePlanDraft`，重排仍走只读预览；服务端也仅支持首次稿，因此此前仅按“生效中/待确认”解释不足以覆盖本例。
- 两类学习提案复用既有持久稿、公开保存/修订恢复和按修订确认入口。重排稿记录基础计划身份、保留锁定标记，扩展稿件阶段上限以接纳既有重排合法的“锁定组 + 新草案组”；领域首次计划上限及每阶段 15 项限制不变。确认后按稿件条目身份生成 v2，v1 只读保留；`get_plan` 与生成记录入口也包含待确认重排稿。OpenAPI/TS 类型同步，无新 Tool、依赖、迁移或批准路径。
- 锁定项保留原字段、阶段及身份，服务端拒绝删改、解锁或换身份，界面禁用对应操作；保留项的既有日期原样延续。非锁定项沿用日期/分钟/排序/删项及自动保存。03 的完整字段与约束、04 的对象绑定、05 的 AI 修改仍不在本次范围。
- 前端 RED `.pytest-tmp-runs/20261025T023733Z-9f9dfb54/frontend`：重排卡缺分钟输入，56 通过/1 失败；后端 RED `.pytest-tmp-runs/20261025T023934Z-df0a5164/backend`：首次稿通过，第二版读取返回 422 `PROPOSAL_EDIT_NOT_SUPPORTED`。基础接线后相应回归 GREEN。
- 双轴只读复核发现同名相邻阶段会被编辑器合并。补“15 个锁定项 + 同名新阶段 1 项，只改新项分钟”回归，RED `.pytest-tmp-runs/20261025T024650Z-2317bd31/frontend` 实际阶段项数 `[16]`；改为以临时原阶段边界重建，持久身份仍为条目 UUID，不放宽领域数量上限。
- 相关后端 83 项 PASS：`.pytest-tmp-runs/20261025T024402Z-88bf0df0/backend`。锁定删改/解锁/换身份拒绝补断言后，计划编辑 24 项复核 PASS：`20261025T024938Z-78e7998f/backend`；再补两类稿的最新只读查询、日期及旧版状态断言，2 项 PASS：`20261025T025133Z-3dfbcb84/backend`。相关前端 74 项 PASS：`20261025T024807Z-d2e1a7bf/frontend`；生成响应新增锁定字段后补齐既有类型化夹具，受影响稿件组件 5 项 PASS：`20261025T025341Z-e2a3145c/frontend`。首次范围检查发现该夹具类型缺失并保留日志；后续 Pyright 发现回归中的闭包变量重名并保留失败日志，重命名后该端到端用例 PASS：`20261025T025639Z-00e3a4b6/backend`。最终范围 ESLint、Prettier、双 TypeScript、构建、Ruff、Pyright 全部 PASS：`.tmp/02/check-changed-regenerate-complete.log`；API 契约检查 PASS。
- 隔离证据在 `.tmp/02/regenerate-recovery/`：API `43149`、前端 `1449`、独立数据目录；通过生产入口先确认 v1，再向既有受控重排入口提交固定 A/B/C 载荷。载荷及历史生成记录是夹具，无真实模型生成；界面编辑/保存/批准、版本换代使用真实 API/生产迁移 SQLite。Browser Use doctor 无 daemon/连接，使用已安装 Playwright；仅 Tauri IPC/窗口使用官方 mock。
- 浏览器预检及 5 项编辑/切换/刷新检查 PASS；实际重启隔离服务后 11 项恢复、四主题各两组（中文 M 宽窗、英文 L 窄窗）、键盘操作及重复批准 PASS。确认结果为 v2 的 C/A 两项，日期与分钟按编辑保存，v1 仍保留 A/B/C。8 张矩阵及初始编辑截图已逐张复核。共享 Button/Input 提供 focus-visible/hover，UI 启发式 linter 的内联样式报警经共享组件及实际键盘验证解释，不添加重复样式。
- Standards/Spec 复核各发现的同名阶段问题已闭合，最终均无新增阻塞。隔离 API/前端已关闭，端口无监听；真实库未写入、未替用户确认计划，不提交临时脚本/数据库/截图/日志。本次未重跑全量、真实模型、Tauri/WebView2 或 Windows 系统缩放，不改变原全量红灯与原生待验边界。完整退出并重启开发版桌面端后，新待确认重排稿加载编辑器；已 APPLIED 卡维持历史，不重新开放批准。

### 基点比较

独立 detached worktree：`E:/workspace/project/my/KnowRealm-AI-baseline-workbench02-45c3292`，提交 `45c3292c754a5d6de922c35026d1787348b2b6b8`；后端通过 `uv sync --frozen --directory backend` 安装独立 `.venv`，无依赖目录链接。与当前测试顺序执行，未放宽超时或过滤全量。

原命令：`uv run --frozen --directory backend python -m scripts.run_tests backend tests/test_agent_time.py::test_time_tools_share_call_budget tests/test_context_retrieval.py::test_source_scope_shared_ref_version_archive_and_material_budget`。基点结果 FAILED（2 failed，60.27 秒），原证据位于该 worktree 的 `.pytest-tmp-runs/20261024T074454Z-66f34bee/backend`，已复制到本票 `.tmp/02/baseline-20261024T074454Z-66f34bee` 供清理后追踪。

| 用例 | 基点失败形态 | 本票处理 |
| --- | --- | --- |
| `test_time_tools_share_call_budget` | `payload["ok"]` 为 false，期望 true | 保留失败，不修改无关预算行为 |
| `test_source_scope_shared_ref_version_archive_and_material_budget` | 轮次 FAILED，期望 COMPLETED，日志为 `chat_compaction_failed` | 保留失败，不扩大上下文或等待时限 |

SQLite 锁失败另行比较，不能与上面两项混为“同一用例稳定历史失败”：

- 当前完整后端在 `test_knowledge_keeps_local_url_quotes[COURSE-record]` 的测试准备 `UPDATE transcripts` 处报锁，尚未提交对话，也未进入本票草稿逻辑。
- 对同一 node ID 单独复测，基点 PASS（16.39 秒，原目录 `20261024T083233Z-2543c12e/backend`，已复制至 `.tmp/02/baseline-20261024T083233Z-2543c12e`），当前 PASS（12.86 秒，`.pytest-tmp-runs/20261024T083327Z-8c56024d/backend`）。
- 为比较同文件运行条件，在基点执行 `uv run --frozen --directory backend python -m scripts.run_tests backend tests/test_independent_agents.py`，26 passed / 1 failed（57.72 秒）。原用例通过，另一条 `test_knowledge_uses_real_scoped_retrieval_and_citations[RECORD]` 在测试准备 `UPDATE library_items` 处报同类锁错误；证据已复制至 `.tmp/02/baseline-20261024T083410Z-be0c38c8`。
- 两条失败测试、共用 `turns_app` 夹具及回填代码相对开工基点均未改动。证据表明基点同文件也有同步夹具写入锁冲突，但不能据此宣称当前精确失败已在基点稳定复现或已修复；全量第三项保持 FAIL。未修改无关测试、等待时限、SQLite 参数或生产回填逻辑。

## 代码评审

按 `code-review` 技能，以开工基点分别进行两轴只读评审。首轮修复提交为 `61332574ce00929e87575020c5f81861264b58fd`。首次 `all` 在该源码启动，运行期间仅修改验收文档，结果中的 dirty 标记保留；后端进程消失后结果仍为 RUNNING，不能当作完整全量结果。已暴露的公共层领域导入和过期消息断言在 `e3a1331` 修复，并通过 176 项相关回归；后端全量在稳定源码重新执行。

### Standards

最初发现重载新输入被清除、迟到 GET 覆盖保存、惰性创建伪称原稿三项。均已修复并补回归。额外复核的外部窗口批准展示已补重取、匹配状态后展示及组件回归。公共提案框架通过现有注册机制接入编辑稿生命周期，保存/恢复归学习计划 Service；最后只读复核确认事务、失败回滚和重复确认语义保持。最终复核闭合，无已知未修复阻塞项。

### Spec

发现未打开的新提案可绕过修订确认一项。新提案现在创建即建立原始修订，无绑定或夹带未保存载荷的确认被拒绝；历史批准快照不冒充原始建议。最终复核闭合，无已知未修复阻塞项。

## 隔离浏览器及原生验收

- 使用本票独立数据目录 `.tmp/02/review/data`、API `43138` 和前端 `1438`。Browser Use doctor 显示 daemon/连接不可用，使用本机已安装的 Playwright 独立无头 Chromium；官方 Tauri mock 只替换 IPC/窗口外壳，不替换业务 API。
- 服务端测试数据经生产课程/目标 API、`confirm_plan` Tool 与领域提案入口创建，浏览器操作真实保存 API/SQLite，未配置或调用真实模型。原目录和设置不改动。
- 浏览器预检 PASS：`.tmp/02/review/preflight/result.json`。编辑 C/A/B 后删 B、改日期与时长、切换对话及刷新恢复 PASS：`.tmp/02/review/edit-result.json`；固定身份与修订见同目录 `seed.json` / `expected.json`。
- API 进程重启、四主题各三组中英/字号/窄窗组合、所有对象操作按钮几何、末项操作到确认的实际 Tab/Shift+Tab、键盘批准及重复确认全部 PASS，15 项结果见 `.tmp/02/review/resume-result.json`，截图同目录。四主题共 12 张矩阵截图已逐张人工复核；亮/暗状态可读，900px 大字号下删除按钮自然换行，保存、确认与历史操作均在容器内可达。实际焦点路径由独立键盘步骤验证。截图保留的是移除旧“确认后才保存”提示前的画面；最后仅删除该误导提示，保存/批准状态保持明确。
- 与构建并行时曾出现页面 load 30 秒超时，失败证据保留于 `.tmp/02/review/resource-contention-resume.json` / `.png`；隔离重跑前显式恢复夹具语言，另一轮定位器失败保留于 `language-fixture-resume.json` / `.png`。最终独立复跑沿用原超时并通过，未放宽时限或把失败记录改为通过。
- 真实 Worker 的 RUNNING 阶段明确拒绝另一份旧草稿，独立 Run 未取消且生成 Job 继续执行并生成可确认的新草稿：`.pytest-tmp-runs/20261024T065441Z-9965f4dd/backend`，模型仅替换供应商输出。
- 真实模型：NOT_RUN。真实 Tauri/WebView2：NOT_RUN。Windows 125%、150%、200% 系统缩放：分别 NOT_RUN；浏览器视口/字号不替代系统缩放。

人工原生步骤：在独立数据目录生成 A/B/C，记录 API 条目身份；界面重排为 C/A/B、删 B、改日期和时长，确认保存状态后发送无关消息、切换、关闭、重启；确认 A/C 身份及关联不变，批准并重试取得同一计划。在第二窗口保存新修订，旧窗口保存/批准应拒绝覆盖；分别验证明确放弃、另做方案和历史恢复。各主题、中英、字号、窄窗及实际 Tab 路径独立观察，125%/150%/200% 分开留证。新增 D 的本票验收通过公开 API 完成，界面新增不作为本票前置。

## 交付判定

本票代码及契约已实现，Standards/Spec 评审闭合，相关回归、真实 API/迁移 SQLite/Worker 和隔离浏览器闭环通过，工单转 `ready-for-human`。完整后端仍有三项失败，保留红灯；真实模型、原生 Tauri/WebView2 与 Windows 系统缩放尚待验收，不作全绿或原生验收通过结论。

## 环境清理

本票 API `43138` 和前端 `1438` 已关闭，端口无监听；本票专用基点 worktree 在核对绝对路径、无源码改动且无活动进程后已移除，原比较记录先复制留存。保留失败和成功证据，不提交临时脚本、日志、数据库或截图。未更改日常数据目录、供应商预算或系统缩放。
