# 05 AI 学习稿修改与授权实施记录

日期：2026-10-26。开工基点：`e1fb6a3875ae7629b190d2f0f29cee75757a27d2`；分支 `feat/extend-dev-10-workbench`。

## 实现与边界

- 先核对 03 的持久编辑稿、稳定 `draft_item_id`、保存/恢复/按修订确认以及保留/每日上限校验，复用 04 的 `bound_input`；明确的自然语言连续调整也可由原查询工具建立本轮冻结目标。修改基于冻结的实际人工修订，不能从当前数组位置或最新工具结果重新解释目标。
- general 新增两个类型化 Tool：`update_plan_draft` 修改任务名称、内容、日期、时长或理由；`rewrite_plan_draft` 接受原领域结构表达的整稿。条目范围、稿件身份和基础修订来自服务端冻结事实，不接受模型声明“低风险”。没有明确目标时要求先绑定，不根据页面焦点猜目标。
- 已选稳定任务集合登记 L1，其余整稿调整登记 L3。请求批准均先审阅；帮我批准仅自动应用明确选区内的局部修改；全文重写仍审阅；完全访问按原策略直接应用。选区内不能增删/排序/改阶段或越界改动；整稿新增项由原领域服务赋予新身份，未知/重复身份仍拒绝。
- 先经原 `submit_operation` 保存建议及效果身份，再按有效授权应用同一建议。成功、拒绝、失败以及建议本体均保留在原提案/Operation 账本；新正文修订、历史和成功回执同事务提交。重放复用原建议与实际结果，不重调模型、重复生成稿件或重复写修订。
- 自动应用事务复用 `turn_write_allowed` 的 SQLite 写锁、执行身份及持久取消检查；等待后重检有效授权。失败记账事务也检查实际执行归属，取消后不新增失败副作用。已保存建议的源轮次被停止后，人工确认同样拒绝过期应用。
- 应用复用 `PlanDraftService.save_core`、原提案编辑校验、原计划快照及每日累计时长检查；人工/其他视图修改、重排、删项、替换、稿件失效或目标变化均拒绝旧建议。当前稿和建议分别保留，不自动合并或再生成。无实际变化的建议明确拒绝，不伪造“已应用”。
- 保留项必须原样保留，AI 不静默解除锁定或放宽每日上限。需要调整/解除这些约束时沿用 03 的人工显式入口；本票不扩大自动松绑能力。
- 应用仅保存编辑稿，原正式计划提案仍待确认。确认正式计划继续携带实际稿件修订；旧批准不能作用于新修订。历史恢复继续形成新修订并保留 AI 应用后的历史。
- 页面复用 Workspace Shell、shadcn Tabs/Button、原计划预览和 Query 状态。建议提供“修改前/AI 建议/当前稿”对照、应用、拒绝和原编辑稿定位；本地未保存输入阻止应用。冲突、AI 失败、停止、已应用和本地保存分别表达。预览显示冻结的目标名称，不暴露 UUID 作标题。
- 读取建议落在 Agent 的 `GET /api/chat-sessions/{session_id}/workbench/plan-draft-changes/{proposal_id}`，校验建议所属会话。显式绑定另一聊天的同稿时，目录保留原稿入口；普通提案 GET 与领域读取复用原 Service。
- 两工具复用原 ToolBudgetMiddleware、效果身份和完整输入预算；最终裁简摘要通过 `mark_output` 参与字符计量。未选中的其他任务正文不经工具结果再外发。不另建模型调用链、Agent loop、后台循环、新依赖或迁移；现有 SQLite 备份已覆盖全部事实。
- knowledge 保持原只读装配/执行白名单。连续调整补修后图版本为 `chat-graph-v20`，普通/研究提示版本分别为 `chat-library-scope-v44` / `chat-research-scope-v45`，旧在途轮次沿原图不兼容恢复门禁处理，不静默扩容或重跑。
- Pragmatic 沿用 03 的任务排序；Plate 正文仍属 P0-B 文稿工单，本票不提前引入。OpenAPI、生成 TS 类型和中英文资源同步，无新增 HTTP 错误码。

## 验证

命令使用 `uv run --frozen --directory backend python -m scripts.run_tests <suite> <files/node IDs>`。模型替身仅位于供应商边界；生产迁移、SQLite、领域校验、真实 JobRunner/Worker、Middleware 和工具执行未替换。下列路径相对仓库根；`.tmp/05` 相对本记录目录。

| 范围 | 结果 | 证据 |
| --- | --- | --- |
| 首条请求批准/修订/重复确认 | RED → PASS | RED `.pytest-tmp-runs/20261026T100223Z-d0afb98f/backend`；GREEN `20261026T100414Z-5333ed6e/backend` |
| 无变化建议 | RED → PASS | RED `20261026T102119Z-0112d903/backend`：APPLIED 但 revision=1；补修后明确失败，不写成功回执 |
| 本票真实迁移 SQLite/公开 API/Worker 和错误码防线 | PASS，25 项 | `backend/tests/test_plan_draft_changes.py` 与 `test_error_code_guard.py`；`20261026T102657Z-96c1724f/backend`：三档局部/整稿、同请求和同逻辑工具重复、历史恢复、重排/删除/替换竞态、保留/硬上限/越界/无变化、生成时降档/停止、建议保存后停止及人工应用拒绝 |
| 相关前端用户行为，jsdom/MSW | PASS，101 项 | `20261026T102439Z-24cc5d00/frontend`，六文件：新对照/应用/冲突/未保存输入、原持久稿/工作台/绑定/提案/轮次；含双语一致性的此前七文件批次 104 项通过，`20261026T101913Z-623c0c6c/frontend` |
| 范围 lint/格式、双 TypeScript/构建、Ruff/Pyright | PASS | `scripts/check-changed.ps1`，`.tmp/05/check-stable.log`；构建仅保留原有路由测试文件及大 chunk 提醒，不放宽检查 |
| OpenAPI/生成类型 | PASS | `pnpm --filter @knowrealm/api-types check`；最终生成物由统一契约链更新 |
| 最终前后端全量 | FAIL | `uv run --frozen --directory backend python -m scripts.run_tests all`，`.pytest-tmp-runs/20261026T103206Z-5fa3fb82`：前端 910 通过/1 失败（889.72 秒），后端 1553 通过/7 失败（2330.34 秒）；本票新增 23 项全部通过。失败项在独立开工基点复测，结果见下文 |

全量启动前源码已点名暂存，快照 `.tmp/05/source.patch` 的 SHA256 为 `06111A278119F0DD4ECAA7F464D30B793993CEB016584921661D699658D9E4E7`。全量后的源码变更与受影响回归须另行注明，文档/证据更新不当作业务源码变化。

全量期间补齐新增两工具的过程/设置历史双语名称和独立 Lucide 图标，扩充原映射覆盖名单。随后建议查询键加入会话身份，并按 [TanStack 官方指南](https://tanstack.com/query/latest/docs/framework/react/guides/disabling-queries) 用 `skipToken` 订阅未保存缓存；不产生请求。最后还同步挂载矩阵和校准下列两处预算夹具。最终源码快照 `.tmp/05/final-source.patch`，SHA256 `C73563E18330AB4E5C6D8F0211C7C79CE3D593DE6BF6BAEC6DDB277889E2ABCD`。全量红灯保留，最终变更另跑受影响回归，不把定向结果当作重跑全量。

开发期间曾修正测试夹具的授权切换字段及 StubChatModel 导入、严格类型注解，并将停止响应改为已有 HTTP 错误码；开发失败日志仍保留，最终验证以上表及最终全量结果为准。

## 全量失败归因与收尾回归

- 全量后串行建立独立 detached 基点 `E:/workspace/project/my/KnowRealm-AI-baseline-workbench05-20261026`，提交与开工基点相同；分别执行 `uv sync --frozen --directory backend`、`pnpm install --frozen-lockfile` 安装独立依赖，无 junction/借用环境。以下基点命令均使用其自身统一入口。
- 后端基点按全量失败的 7 个 node ID 原样筛选：`20261026T112851Z-d7513414/backend`，4 失败/3 通过，69.95 秒。时间预算仍为 `ok=False` 与旧断言冲突；挂载名单漏既有 `delete_plan`；两项检索均 FAILED（全量中第二项表现为等待终态超时），属于同一检索消费场景的历史失败。pins 和两个 overflow 节点在基点通过，因此按当前成本校准场景，未归为历史豁免。
- 前端基点 `frontend src/features/chat/toolIcons.test.ts`：`20261026T113041Z-d69c84d1/frontend`，1 失败/1 通过，12.55 秒。既有 `delete_plan` / `delete_course` 共用 Trash2，期望 48 个独立图标但实际 47；当前新增两图标互不重复，期望 50 实际 49。未扩大本票修复旧图标。基点运行产生的路由生成物仅在临时检出内，不复制回当前源码。
- 基点 `tests.log`/`result.json` 已分别保存在 `.tmp/05/baseline/backend`、`.tmp/05/baseline/frontend`，可追溯原命令、提交、时间及结果。清理前核验绝对路径及普通目录；`git worktree remove --force` 已移除登记，但报告 Directory not empty 并留下部分依赖/文件。随后对同一已核实目录调用原生 PowerShell `Remove-Item -LiteralPath ... -Recurse -Force` 被自动审批审查以 blocked by policy 拒绝，未改用其他方式绕过。残留路径 `E:/workspace/project/my/KnowRealm-AI-baseline-workbench05-20261026`，不宣称清理完成。
- 挂载矩阵保持固定预期名单，补齐两新工具并同步漏掉的 `delete_plan`，未删除或动态生成期望。当前挂载矩阵 PASS。
- 实际生产计量显示工具成本由 28928 增至 31155 近似 token，协议也增加；脱敏摘要见 `.tmp/05/budget-calibration.json`。pins 的 80000 窗口不变，按当前基础输入剩余预算的 90% 选定固定项；新增断言确认完整材料加固定项超过可用预算，最终仍验证固定项完整保留、材料让步。overflow 的 128000 窗口及等待时间不变，历史粒度从 1000 改为 200，公开预估断言完整工具输入低于 80% 准入线，供应商接缝断言首次超限重试后确有旧 Human 留存，原两次独立重试、消费、去重与持久 retry 断言全部保留。
- 收尾后端：`20261026T113247Z-bda74391/backend`，挂载矩阵及 overflow 六参数共 7 项 PASS；pins 最初因未实际触发材料让步失败，保留日志。改为校验完整输入超过实际可用预算后，`20261026T113408Z-f4a5e525/backend` 单项 PASS。不放宽生产预算或超时。
- 收尾前端：`20261026T113430Z-c6f0bbb6/frontend`，建议视图 3 项、双语 3 项及图标覆盖 1 项 PASS；图标唯一性历史失败仍 FAIL。`skipToken` 最终视图回归 `20261026T113728Z-954424fb/frontend`，3/3 PASS，6.53 秒，不再有本组件缺失 queryFn 的警告。

- 最终范围检查 `.tmp/05/check-final.log`：ESLint/Prettier、双 TypeScript 与生产构建通过；Ruff 格式提示一处新增测试断言，格式化后对全部 15 个改动 Python 文件重新执行原 Ruff check/format/Pyright，均通过，Pyright 0 错误/0 警告。最后 `skipToken` 差异另跑该视图 ESLint/Prettier PASS。API 契约再次检查 PASS，`.tmp/05/api-final.log`。没有在格式修正后重复全量构建或全量业务测试。

## 双轴评审

### Standards

发现并修复 1 项：library 路由反向依赖 Agent。读取端点迁至 Agent，显式校验所属会话；独立复核通过，无遗留规范发现。

### Spec

发现并修复无变化建议仍显示 APPLIED 的问题；新增公开 API 回归证实 RED 后补修。工具输出字符计量的初步发现也已补 `mark_output` 并复核。最终独立复核无遗留规格发现；收尾测试夹具的独立复核确认没有削弱预算/重试验收。每日上限/保留的显式解除继续由 03 人工入口完成，未扩张本票自动权限。

## 独立浏览器与实际 HTTP 验收

- 隔离服务 `127.0.0.1:43145`、Vite `127.0.0.1:1445`，使用 `.tmp/05/data-05`，未修改用户数据/偏好或真实供应商配置。生产 `create_app`、迁移及真实 Worker，模型供应商替身；官方 Tauri IPC mock 仅适配浏览器壳。
- 令牌、目录、CORS、外观只读预检 PASS，`.tmp/05/preflight/result.json`。browser-use doctor 发现本机守护进程不可用，随后使用已安装 Python Playwright 的隔离 Chromium，未安装新依赖或操作用户浏览器会话。
- `.tmp/05/acceptance-result.json`：六主题全部实际保存偏好并经 `inspect_appearance` 核对；中英、S/M/L、1440×1000、1099×800、900×720、1280×800 组合通过。应用/拒绝按钮逐项 `inspect_geometry`，无页面横向溢出；截图已逐一目视复核。语义颜色与焦点沿原 shadcn 组件继承，静态 slop linter 对本组件未内联 hover/focus 的提示属共享组件样式误判，没有添加重复样式规避检测。
- 从“打开编辑稿”实际 Tab 到应用，Shift+Tab 返回，再 Tab/Enter 应用，PASS。API 回读修订 2→3，正式提案仍 PENDING；重复确认 HTTP 200 并复用 revision=3。实际请求、轮次、稿件和建议身份均保存在上述 JSON。最终预览已用冻结目标名称替代技术 UUID。
- 浏览器驱动曾因收纳后的目录定位、同名关闭按钮以及首次数据未就绪而失败；修正为等待实际工作台按钮并使用可见目录入口后完成矩阵。仅修正验收驱动，不修改产品布局掩盖失败。失败截图、过程日志和最终截图保留在 `.tmp/05`。
- 本轮偏好已恢复，`restore_status=200`。临时驱动、测试数据、日志和截图均不纳入提交；本票独立 API/Vite 进程已停止，43145/1445 无监听。Chromium 隔离实例随驱动退出关闭，没有创建用户浏览器标签页。

## 尚未验收及人工步骤

- 真实模型 NOT_RUN：在隔离数据中先选择 A/B/C 的 B，分别三档要求局部调整和整稿重写，确认模型实际调用目标 Tool、保持范围/约束并核对真实 usage；未调用目标 Tool 记录 NOT_TRIGGERED，不能用供应商替身证明通过。
- 真实 Tauri/WebView2 NOT_RUN：按上述三档流程验证对照、应用、原稿继续编辑、恢复历史、正式采纳独立门禁、Tab/Shift+Tab/Enter、明暗与中英/大字号/窄窗；关闭订阅后回到同稿，明确停止后旧建议不可应用。
- Windows 125%/150%/200% 分别 NOT_RUN：在真实系统缩放中确认关键内容与动作可达，单独留证。此次浏览器 viewport/字号检查不代替系统缩放。

## 2026-10-27 授权收紧后的恢复补修

- 修复 `submit_draft_change` 在读取持久提案状态前按授权提前返回旧 PENDING 结果的问题。已有终态先返回实际状态、原修订和 Operation 回执，尚未执行的建议再按当前授权分流；原提交事务的执行身份、取消、修订及权限检查保留。
- 新增一条参数化回归，分别覆盖局部修改与整稿重写。首次修改经公开 API、生产迁移 SQLite、真实 Worker 和供应商替身完成；随后用新的 REQUEST_APPROVAL 运行时及原持久调用身份，在原受控执行入口重放，检查 APPLIED、原结果/回执一致，稿件仍为修订 2，提案/Operation 不增加，模型请求仍为 2 次。此处验证恢复入口，不冒充真实进程重启或真实模型验收。
- RED：`.pytest-tmp-runs/20261026T160248Z-fac81e6f/backend`，两例均返回 PENDING，未返回实际 APPLIED。更早的测试接缝调试失败保留原日志，不作为有效复现证据。
- GREEN：统一入口 `uv run --frozen --directory backend python -m scripts.run_tests backend tests/test_plan_draft_changes.py`，`.pytest-tmp-runs/20261026T160328Z-ddc639d0/backend`，25/25 PASS，包含三档授权、修订/范围/约束、停止和上述重放回归。目录名为 UTC 日期，对应本地 2026-10-27。
- `scripts/check-changed.ps1`：两处 Python 改动的 Ruff、格式及 Pyright 全部通过，0 错误/0 警告。仅修复本项恢复结果问题；未重跑全量、前端、真实模型或原生桌面验收，不覆盖此前全量 FAIL 记录。

## 2026-10-27 建议审阅字段补修

- 复用 `PlanPhasesPreview`，仅在建议审阅三栏启用完整条目详情：明确展示已保留/未保留、关联资料和课程概念。沿用编辑稿现有名称查询及缓存；名称缺失时显示原对象编号，读取失败提供重试。同名对象可用鼠标或键盘展开编号核对，不把编号作为主要名称。其他调用方维持原预览表现。
- 无后端、授权、保存、业务接口或 Agent 工具变更；审阅仍使用原建议及确认入口，不增加依赖。新增文案 zh/en 同键维护。使用 impeccable 的现有界面修补指导；检测提示设计 sidecar 落后于 DESIGN.md，未借机修改规范或生成配置。
- RED：`.pytest-tmp-runs/20261026T161052Z-a70bd82d/frontend`，原 3 项通过，保留状态、资料关联、概念关联及编号兜底 4 项失败。最终补充名称失败重试、同名对象核对后，相关 5 文件共 90 项通过：`.pytest-tmp-runs/20261026T162734Z-49367585/frontend`。测试覆盖原应用/冲突/未保存保护、共享预览调用方及双语资源，不替代真实后端验收。
- 正式改动文件的 ESLint/Prettier、两份 TypeScript 检查及 `pnpm --filter @knowrealm/desktop build` 通过；保留原路由测试文件和大 chunk 提醒。首次构建指出新增测试多写一个不支持的查询选项，修正后重新运行上述 90 项及构建通过。临时预览文件未进入正式文件检查清单。
- 浏览器：browser-use doctor 的本机连接服务不可用，改用已安装 Playwright 的隔离 Chromium；实际渲染生产组件与样式，HTTP 数据及官方 Tauri IPC 使用固定替身，不连接用户数据。六主题、中英、16/18px 根字号、1440/1280/1099/900 视口及 360～720px 面板通过；Tab/Enter 切换对照、键盘展开编号、按钮几何及长名称无横向溢出均通过。新关联文字对比度约 4.90～7.22，六张截图已目视复核。证据 `.tmp/05/review-fields-20261027/result.json`；这是组件、视口及字号模拟，不是完整应用、真实 API、Tauri 或 Windows 系统缩放验收。
- 初次浏览器驱动误拦截前端模块、长名称溢出及切换动画中的重复定位失败均保留证据。生产补修仅为审阅 Tabs 增加收缩约束及关联内容换行；驱动改为只拦截根 `/api/` 并等待实际面板切换，不扩大超时掩盖产品问题。
- 清理：组合停止/删除命令被自动审批以 `blocked by policy` 拒绝，未执行、未改换删除方式。随后经原进程会话 Ctrl+C 正常停止本票 Vite，1446 已无监听，隔离浏览器随驱动关闭。两个临时页面文件仍保留在 `apps/desktop/.scratch/review-fields-20261027/`，未暂存或提交；日志/脚本/截图留在本票 `.tmp`。不宣称临时页面已清理。
- 本次未重跑全量、真实模型、真实 Tauri/WebView2 或 Windows 缩放验收，原有全量 FAIL 及其他未验事项保持原口径。

## 连续对话明确目标补修（2026-10-27）

- 问题与计划：一次性绑定被消费后，修改工具仅接受本轮页面绑定，无法继续处理明确指向原稿的聊天要求。复用 `get_plan` 定位已保存编辑稿，在受控读取事务固定身份、当前保存修订及任务范围，再沿用原修改、三档授权和回执流程，不创建新稿替代修改。
- `get_plan` 增加可选 `bind_draft`、`draft_id`、`item_ids` 参数，默认查询保持原行为。仅 general 根轮次可建立目标；同一目标下只有一份有效待处理编辑稿时可直接读取，多份候选返回身份供消歧，明确稿件可按稳定身份定位，包括其他对话明确复用的同稿。不按最近一份推断。未保存、已采纳或已放弃的对象不扩展为此入口的可编辑目标。
- 新入口先检查外发同意，在既有轮次写锁与取消/执行身份校验内复用 `freeze_input`，包含原来源排除、关联可见性、目标/任务身份校验。结果写入既有 `ChatTurn.execution_json.bound_input`，沿用实际模型输入、历史、完整输入预算和恢复校验。原显式材料保持其受理快照；读取不授予内容修改或正式计划采纳权限。
- 同轮目标一旦固定不可由查询更换目标或扩大范围；再次读取返回已持久快照，不读取人工后来保存的新稿。人工保存若发生在首次读取前，采用当时最新保存修订；发生在读取后则旧建议按原修订冲突处理，保留人工稿及建议。
- 更新原修改工具的缺目标反馈和使用指引，移除必须回工作台手动绑定的要求；图及提示版本同步更新，无新增工具名、HTTP 接口、错误码、前端代码、依赖或迁移。
- RED：`.pytest-tmp-runs/20261026T164114Z-56e478d3/backend`，真实 ChatTurn/Worker/SQLite 连续修改测试失败，原稿停留修订 2 而非预期 3；补修后单项 GREEN 为 `.pytest-tmp-runs/20261026T164231Z-df73cc1a/backend`。
- 最终相关回归共 106 项通过：草稿修改及绑定输入 47 项（`.pytest-tmp-runs/20261026T164705Z-df1e35bf/backend`），既有保存/确认、五档工具范围、错误码、恢复、工具预算与完整输入预算 59 项（`.pytest-tmp-runs/20261026T165008Z-6c3df728/backend`）。新增用例只覆盖本次新增行为：三档连续调整、多候选消歧后精确定位、冻结范围防扩大、重复读取不偷换修订、读取后的人工保存冲突。
- `pwsh -NoProfile -File scripts/check-changed.ps1` 通过：本次 5 个 Python 文件 Ruff、格式与 Pyright 均通过，类型检查 0 错误/警告；`git diff --check` 通过。
- 验证通过公开 ChatTurn/API → 生产 SQLite/Worker → Tool 受控冻结 → 修改建议/应用 → 实际模型输入捕获与历史接口完成；仅替换外部模型供应商边界，不能据此宣称真实模型能够稳定理解每种指代。本次未跑全量、真实模型或 Tauri/WebView2；既有全量失败及原生验收边界不变。本次未提交 Git。
