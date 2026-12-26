# 04 绑定已保存对象追问实施记录

日期：2026-10-26。开工基点：`e5c848cc32c895e31ef5a955327a7ca859c24d3b`。首次实现提交：`bfab946`；评审补修提交：`fd7c772`。最终全量固定该业务源码提交；前端结束后仅适配历史消息组件的 Router 测试装配，另跑该文件验收，不修改业务行为。

## 实现与边界

- 复用 02 的 `PlanDraftService`、公开保存/读取 API、稳定条目身份和修订。工作台提供整稿、明确任务选择两种追问入口；输入区显示目标、修订和范围，可取消或显式更换，焦点切换不改变绑定。默认单次使用，明确选择“后续消息继续使用”才持续绑定。
- 发送前等待同稿的 Query mutation 串行保存及恢复完成，再经公开 API 取得实际修订；存在失败或读取期间新编辑时阻止发送，保留正文与绑定。普通输入在受理成功后清空，失败不再提前清空。
- `ChatTurnSubmitRequest.bound_input` 分别表达类型化目标与本轮材料。目标固定 `PLAN_DRAFT`、持久身份、已保存修订与可选稳定条目集合。附加材料使用明确 Record/Library 来源、来源版本、全文或带偏移的原文片段。原生文本框提供鼠标/键盘选择；JS UTF-16 选区转换为 Unicode 字符偏移，emoji 前缀不串位。
- 同一受理事务校验目标/来源/排除、读取已保存稿并冻结内容，保存到原 `chat_turns.execution_json`。不新增通用对象表或迁移；生产迁移、SQLite 和现有整库备份已涵盖该持久事实。未绑定的旧请求保持原指纹；绑定内容纳入同一请求身份的冲突校验。
- 未确认的请求体、页面快照、绑定及请求身份按会话暂存在前端内存，网络重试或离开聊天后返回复用原载荷。明确改变输入或绑定才成为新请求。受理后只消费该次绑定，不清除准备中的另一目标；SSE 重放不提交请求。客户端未受理输入不另建本地持久业务副本。
- `InputBudgetMiddleware` 在现有选材/压缩/完整计量前注入本轮快照，实际与预览共用 `bound_system`；快照不被静默裁切。每次模型请求重验可见性，外发同意与供应商指纹继续生效；超限记录 BLOCKED。保留原工具准入、输出计量、模型请求及 usage 记录，未知 usage 不当作零。
- 显式范围外材料仅提供本轮快照，不改变 runtime 检索范围或关联读取。来源排除、删除、Library 归档及所属课程删除继续检查；读取仍使用冻结正文，不因当前内容更新偷换原修订。已在本会话显式提供的材料可以使用原排除入口；未提供的范围外来源不因此取得读取资格。
- 原上下文页提供下一轮预估与实际材料快照；每条用户消息可打开对应轮次的输入、逐请求完整预算和快照，后续轮次不顶替历史定位。原 `read_context` 支持本会话/适用段的 `bound:<turn_id>`，分页、排除、可见性与工具输出预算保持；不能借此读取关联正文或其他会话。
- general 复用原只读 Tool；knowledge 保持原工具白名单，FREE 不增加检索，挂载会话只检索原范围。knowledge 的显式材料通过同一输入 Middleware 提供，不授予写入、记忆、联网或委派权限。图版本升至 `chat-graph-v18`，旧在途图沿既有不兼容恢复门禁处理。
- UI 沿用 React/TypeScript/shadcn 与已实现 Workspace Shell、主题令牌、对话框和原生 Textarea。未添加依赖、第二套 Agent/消息系统或任务循环；本票不应用 AI 修改，不涉及新拖放或 Plate 正文，后者仍属后续工单。

## 验证记录

命令统一使用 `uv run --frozen --directory backend python -m scripts.run_tests <suite> <files/node IDs>`；下列 `.pytest-tmp-runs` 相对仓库根，`.tmp/04` 相对本记录目录。模型替身只位于供应商边界，领域校验、生产迁移/SQLite、Worker、框架工具与预算未替换。

| 范围 | 状态 | 证据 |
| --- | --- | --- |
| 首条整链路 RED：general/knowledge 接受任务 B，冻结修订及幂等 | RED → PASS | 首次 RED `.pytest-tmp-runs/20261026T012656Z-341fe78a/backend`；首次 GREEN `20261026T012828Z-efd45871/backend`，2/2 |
| 本票公开 API/真实 SQLite/Worker：选区、显式范围外材料、原检索隔离、同请求冲突、重启恢复、历史只读 Tool、来源排除、完整输入超限、外发同意、课程删除后的再次外发拒绝 | PASS | `backend/tests/test_bound_input.py`，`.pytest-tmp-runs/20261026T021515Z-64a9e24b/backend`，9/9；后续共用提示构造由最终全量覆盖 |
| 保存完成前不提交、保存失败不发旧稿、切换对象、单次/持续绑定、网络重试完整载荷、选区 Unicode 偏移 | PASS | `BoundInputFlow.test.tsx`；首次关键等待 RED `20261026T013823Z-54b16368/frontend`；GREEN `20261026T013935Z-aadb8bce/frontend` |
| 未确认受理后卸载/重挂载保留原请求 | RED → PASS | RED `20261026T021132Z-ef223f02/frontend` 显示 request_id 与 captured_at 改变；GREEN `20261026T021334Z-708e09fd/frontend`，本票与 Hook 22 项通过 |
| 计划/工作台/聊天相关前端，jsdom + MSW | PASS | `.pytest-tmp-runs/20261026T021720Z-8afd4bf0/frontend`，5 文件 86/86；仅证明对应浏览器运行态 |
| 第一批后端关键回归 | PASS | `.pytest-tmp-runs/20261026T014336Z-3a69986d/backend`：绑定、固定材料、ChatTurn、输入预算相关文件 |
| 扩展恢复、压缩、取回与工具预算回归 | FAIL，保留红灯 | `.pytest-tmp-runs/20261026T015126Z-13f30a0f/backend`，101 通过/2 失败；下节给出当前基点同形态复测 |
| 双轴代码评审及补修复核 | PASS | Standards：本地竞态错误翻译、对话框统一内容面与按钮、共用预览/实际提示；Spec：课程删除权限、跨聊天网络重试身份。补回归后两轴均无未解决发现 |
| OpenAPI 与生成 TS 契约 | PASS | `pnpm --filter @knowrealm/api-types check`，`.tmp/04/api-contract.log` |
| 范围 lint/格式、双 TypeScript/构建、Ruff/Pyright | PASS | `scripts/check-changed.ps1 -Base e5c848cc32c895e31ef5a955327a7ca859c24d3b`，`.tmp/04/check-changed-stable.log` |
| 技能要求的最终前端全量 | FAIL，保留红灯 | `.pytest-tmp-runs/20261026T022548Z-b2371cad/frontend`，899 通过/6 失败：5 项历史消息组件缺 Router 上下文，1 项工具图标唯一性断言；前者补测试装配后另跑受影响文件，后者在开工基点同形态复现 |
| 历史消息测试装配补修 | PASS | `.pytest-tmp-runs/20261026T032907Z-65243b4b/frontend`，`ChatMessageList.test.tsx` 19/19：使用真实 Router 上下文、保持 rerender 的 Provider 树及状态、增加固定轮次链接断言；ESLint、TypeScript、Prettier（`--end-of-line auto`）及补充评审通过，仅修改测试装配 |
| 技能要求的最终后端全量 | FAIL，保留红灯 | `.pytest-tmp-runs/20261026T022548Z-b2371cad/backend`，1521 通过/8 失败；业务源码固定 `fd7c772`，下节区分基点复现与定向复测，不用定向通过覆盖全量失败 |

### 压缩相关失败的基点复测

独立 detached worktree：`E:/workspace/project/my/KnowRealm-AI-baseline-workbench04-20261026`，固定开工提交 `e5c848c`，独立 `uv sync --frozen` 与 `.venv`，未借用当前源码/环境。使用其自己的统一入口顺序复测：

```powershell
uv run --frozen --directory E:/workspace/project/my/KnowRealm-AI-baseline-workbench04-20261026/backend python -m scripts.run_tests backend tests/test_context_retrieval.py::test_source_scope_shared_ref_version_archive_and_material_budget tests/test_context_retrieval.py::test_compacted_source_is_read_through_real_framework_tool
```

基点 `.pytest-tmp-runs/20261026T020408Z-ca034668/backend` 两项均失败（日志/结果已复制到本票 `.tmp/04/baseline-20261026T020408Z-ca034668`）：第一项轮次 FAILED/期望 COMPLETED、`chat_compaction_failed`；第二项轮次 FAILED/期望 COMPLETED、`chat_stream_rejected`。与当前 `015126Z-13f30a0f` 同形态，不扩大预算或修改无关用例使之变绿。最终全量仍单独保留真实结果。

### 最终全量其余失败的基点复测

独立 detached worktree：`E:/workspace/project/my/KnowRealm-AI-baseline-workbench04-final-20261026`，同样固定 `e5c848c`，依次独立执行 `uv sync --frozen`、`pnpm install --frozen-lockfile`，再以统一入口串行复测。前端运行器仅使自动生成的 `routeTree.gen.ts` 换行变化（`git diff` 无内容差异），没有复制当前实现；清理前恢复该生成文件。

| 失败用例 | 当前复测 | 开工基点复测 |
| --- | --- | --- |
| `toolIcons.test.ts` 工具图标唯一性 | 全量及定向失败，48 个入口仅 47 个不同图标 | 同形态失败，1 通过/1 失败，`20261026T033235Z-8a2f93cd/frontend` |
| `test_agent_time.py::test_time_tools_share_call_budget` | `ok` 为 false、期望 true | 同形态失败 |
| `test_chat_streaming.py::test_mounted_tool_call_searches_segments_and_streams_tool_events` | prompt 版本 v41、断言 v40 | 同形态失败 |
| `test_chat_streaming.py::test_scope_mounting_matrix_tool_visibility` | 实际工具包含 `delete_plan`、断言名单缺失 | 同形态失败 |
| `test_research_session.py::test_research_stream_done_carries_research_proposals[asyncio]` | prompt 版本 v42、断言 v41 | 同形态失败 |
| `test_parallel_delegations.py::test_parallel_children_finish_at_eighteen_and_reject_each_seventh_call` | 全量模型调用 5/期望 6；定向通过 | 定向通过 |
| `test_parallel_delegations.py::test_one_slot_writeback_fault_keeps_sibling_claim_and_checkpoint` | 全量 QUEUED/期望 RUNNING；定向通过 | 定向通过 |

后端六节点当前定向结果：`.pytest-tmp-runs/20261026T032825Z-6f38b0be/backend`，4 失败/2 通过；基点结果 `20261026T033256Z-4b47ff50/backend` 同为 4 失败/2 通过。基点日志与结果分别复制到 `.tmp/04/final-baseline-20261026T033235Z-8a2f93cd`、`.tmp/04/final-baseline-20261026T033256Z-4b47ff50`。两项并行委派只证明这两次定向执行通过，不能认定全量偶发原因或已修复。没有修改无关图标、提示版本断言、工具名单、压缩或委派实现；全量最终结论仍为 FAIL。

清理状态：基点进程已退出；`git worktree remove` 已移除 Git 注册，但返回 `Directory not empty`，残留上述专用目录内的部分依赖和文件。随后校验绝对路径、检查链接目标后，原生 PowerShell 清理命令被自动审批拒绝（`blocked by policy`），未执行、不换方式绕过。该目录仍残留，不宣称全部清理完成；原工作区和其他 worktree 未动。

## 隔离浏览器及真实 API 观察

- 专用数据：`.tmp/04/data-v2`，API `127.0.0.1:43144`，Vite `127.0.0.1:1444`；仅为本票启动，官方 Tauri mock IPC，供应商模型替身。前端 Origin 独立装配 CORS，未改生产允许范围。浏览器预检 `.tmp/04/preflight-ready/result.json`：目录/令牌/CORS/实际外观均 PASS。早期服务种子失败及冷启动加载超时保留，不算通过。
- A/B/C 两份真实草稿：从第一份选择 B，打开另一份草稿，再在聊天框按 Enter 提交。公开轮次 `52661a96-3f61-4821-87dd-6a20ae3228a2`、请求 `9b2db47b-103e-4441-87d9-f9dcfa9e547e` 冻结第一稿 `9ffca820-727b-461e-b707-ccda65031cdd` r1 的 B，未包含 A/C；成功受理后解除单次绑定。`.tmp/04/browser-api-evidence.json` 保存生产 API 事实。
- 模型替身实际触发原 `read_context`，一次只读 Tool、两次模型请求均 COMPLETED，工具定义 54 个；系统/材料、消息/工具输出及协议全部参与估算，实际供应商 usage 未知。历史链接打开固定轮次，能看到原快照与实际预算；这不是“真实模型触发通过”。
- 按 Desktop UI Mastery 的桌面/键盘检查原则核对实际页面。browser-use 完成绑定、跨对象、Enter 提交及历史；独立 Playwright 复用官方 mock 和 `desktop_acceptance_checks` 完成四主题组合：LIGHT_DEFAULT/zh/M/1440×1000，LIGHT_SAGE/en/L/1000×800，DARK_DEFAULT/zh/L/900×720，DARK_INK/en/M/1440×1000。实际保存偏好、`inspect_appearance` 与 `inspect_geometry` 均 PASS，截图人工复核，页面无横向溢出。`.tmp/04/matrix-result.json` 与同名截图；本票最后仅精简目标称呼，不改变布局。
- 键盘：实际 Space 选择 B，Tab 到“使用所选任务”，Enter 建立绑定，再由持续绑定 Checkbox Tab 到输入框、Shift+Tab 返回，PASS。`keyboard-binding.png`。viewport/字号模拟不是 Windows 系统缩放。
- 浏览器/隔离 API 数据和临时脚本均不提交；只保留本实施记录与永久回归。隔离偏好已恢复为测试前值，restore_status=200。两次矩阵结果均 PASS，最终四张截图已人工复核；自己创建的 browser-use 标签页、Vite/API 进程已关闭，1444/43144 无监听。第一次压缩基点目录已移除，最终基点目录残留及审批拒绝见上一节；本票证据留在 `.tmp/04`，没有清理其他 worktree 或用户数据。

## 尚未验收与人工步骤

- 真实模型：用户 2026-10-26 真机验收发现选中任务被旧话题替换，修复前该场景 FAIL，见末节；修复后 NOT_RUN。本任务自动化使用供应商替身，不以固定替身回答声称真实模型语义/计费通过。
- 真实 Tauri/WebView2：用户提供了上述失败场景截图，尚未完成完整矩阵验收；Windows 125%/150%/200%：分别 NOT_RUN，不修改系统缩放替用户验收。
- 人工复现：在有效 Record 对话准备含 A/B/C 的草稿，修改 B 后选择 B 追问，附加另一课程的一段来源材料，切到第二份草稿后发送；检查输入仍指向第一稿、使用最新已保存修订、未包含 A/C、实际检索仍只在该 Record。随后验证保存失败不发送、取消/更换/持续绑定、响应丢失后切换再重试、历史定位、退出重启及来源排除/归档/课程删除。general/knowledge 各验证一次；每种主题、中英、字号、窄窗、键盘及三档真实缩放分别留证。

## Review 补修：外发同意不得阻断已受理请求回查

- 2026-10-26，基点 `b0e9054`。确认 P2 属实：绑定请求已受理，供应商配置变化使同意指纹失效后，同一请求回查错误返回 `AI_CONSENT_REQUIRED`，违反规格 §8。扩展现有 `test_bound_material_requires_current_outbound_consent`，公开 API、真实 SQLite/Worker、供应商替身先复现 RED：`.pytest-tmp-runs/20261026T040541Z-17aad418/backend`。
- 最小修复仅将绑定请求的同意拒绝分支移到已有请求查询与身份/指纹校验之后。命中返回原轮次和材料；同身份参数不同仍冲突，新请求仍要求当前同意，执行与恢复端外发复验保持。
- 单例 GREEN：`.pytest-tmp-runs/20261026T040627Z-948d9e7f/backend`。绑定输入全文件、原请求幂等、供应商变化及密钥轮换恢复共 12/12 通过：`20261026T040711Z-883bd769/backend`；断言原快照、仅一条 USER 消息及一次模型请求，确认回查不重新执行。
- `scripts/check-changed.ps1` 的 Ruff/格式/Pyright 通过，日志 `.tmp/04/review-consent-check-changed.log`。本轮未重跑全量、真实模型或原生桌面；此前全量失败和未验项保持。

## Review 补修：历史输入独立于当前稿保存

- 2026-10-26，基点 `31478ff`。确认 P2 属实：历史入口也先等待 `savedDraftForInput`，当前稿保存失败会阻断历史 API。复用 `App` 已有 QueryClient 注入，在现有 `pages/chat.test.tsx` 放入未保存错误状态，首次直接打开指定轮次；RED `.pytest-tmp-runs/20261026T041427Z-b55fb6b2/frontend`，历史用例失败、其余 50 项通过。
- 历史视图的请求和缓存键仅使用固定空正文、关闭联网及所选 `turn_id`，不携带当前输入/页面/绑定，不调用保存等待。下一轮预估保留当前稿保存校验及原请求参数，历史与预估使用各自缓存键。无新 API、依赖或界面文案。
- 两个场景验证历史 API/材料可读、下一轮仍反馈保存失败、未保存状态未被清除。最终源码下 `pages/chat.test.tsx` 与 `BoundInputFlow.test.tsx` 共 56/56 通过：`.pytest-tmp-runs/20261026T042032Z-3ec70453/frontend`。该页面测试文件已在现有 CI 回归清单内。
- `scripts/check-changed.ps1` 的 ESLint、Prettier、双 TypeScript 和 Vite 构建通过；日志 `.tmp/04/review-history-check-changed.log`。API 使用 MSW，未以组件测试声称真实后端/模型或原生桌面通过；本轮未重跑全量，原全量红灯保持。

## Review 补修：长材料续读与绝对选区

- 2026-10-26，基点 `fe7b7be`。确认 P2 属实：选择器固定读取首 2400 字，没有游标入口。扩展既有 `BoundInputFlow.test.tsx` 的选区用例：首段 2400 个 Unicode 字符、前后段均含 emoji，分别选择后半段与跨段片段。RED `.pytest-tmp-runs/20261026T042548Z-20449abc/frontend`，两个用例均因找不到续读入口失败，其余 4 项通过。
- 复用 TanStack `useInfiniteQuery` 和原 `readMaterial` 游标 API，按原顺序追加内容；显示剩余字数，读取中禁用续读，末页隐藏入口。续读失败保留已读内容，重试沿用失败游标。片段仍由首段绝对 offset 加 Unicode 选区起点计算，不按页重新归零，全文附加语义保持。
- 无新增依赖/后端/迁移，沿用原 Textarea、Button、Dialog 和主题令牌。新增 zh/en 文案，英文复数沿现有 i18next 约定成对提供；不新增解释段落。
- 最终相关回归：绑定流程、聊天页和双语共 60/60 通过，`.pytest-tmp-runs/20261026T043827Z-e67fd9bf/frontend`；英文单复数补齐后双语 3/3 再验通过，`20261026T044022Z-b578f960/frontend`。断言失败后继续读同一游标、旧内容未丢失、结束后入口消失，实际提交片段的绝对偏移为 2401 或 2399。
- `scripts/check-changed.ps1` 的 ESLint、Prettier、双 TypeScript 和 Vite 构建通过，日志 `.tmp/04/review-material-cursor-check-changed.log`。新增用例仍在现有 CI 的绑定流程文件内；未重跑全量，原全量红灯保持。
- 浏览器：隔离 Chromium 组件样例，API 与 Tauri IPC 均为替身，900×720 / 18px，LIGHT_DEFAULT/zh、LIGHT_SAGE/en、DARK_DEFAULT/zh、DARK_INK/en 的续读几何及实际 Shift+Tab/Tab/Enter 通过，四张入口截图已人工复核。原生 DOM `setSelectionRange` 回放确认追加后片段内容与偏移 2401；不将其作为键盘局部选区通过。只读 Textarea 的方向键选区尝试未通过，独立原生只读框同样不移动光标，保留诊断并未扩修原语。
- 本机浏览器记录 `.tmp/material-cursor-browser.json`、入口截图 `material-cursor-*-more.png`；初次预览缺开发预置及键盘尝试失败分别留档。按当前 AGENTS 新增要求完成 impeccable context 与既有 DESIGN/craft 检查，没有修复无关技能上下文漂移。隔离 Vite 1444 已关闭，浏览器已退出，没有改用户偏好或数据；临时样例/截图/日志不提交。真实模型、Tauri/WebView2 和 Windows 系统缩放仍未验。

## Review 补修：任务选区上限对齐合法草稿规模

- 2026-10-26，基点 `9946e5f`。确认 P2 属实：首次确认领域最多 8×15=120 项，编辑稿及重生成最多 16×15=240 项；绑定契约的 128 项限制误拒合法重生成稿。生产改动仅将 `BoundObject.item_ids` 上限对齐为 `16 * 15`，保留 UUID、唯一性及目标归属校验，不扩大领域本身的规模。
- 回归复用已有重生成提案接缝，以生成结果替身构造初稿，再经真实公开 API 保存 16 阶段各 15 项的草稿。保存成功后分别绑定 129 项和 240 项，原实现均在提交入口返回 422。RED `.pytest-tmp-runs/20261026T045125Z-a2286fd0/backend`；修复后两项 GREEN `20261026T045238Z-97b8c3c7/backend`。
- 绑定全文件及既有多阶段重生成、持久稿保存/确认共 14/14 通过，`.pytest-tmp-runs/20261026T045419Z-dc8311a6/backend`。同时验证 241 项、重复 ID 仍返回 422，冻结目标/正文含准确选区，真实 SQLite/Worker 完成且模型请求仅一次。生成阶段结果和模型均为替身，未验证真实生成质量。
- 已重新生成 OpenAPI/TS 契约，OpenAPI 仅 `maxItems: 128 → 240`；生成 TS 数组类型未变化。`pnpm --filter @knowrealm/api-types check` 通过，日志 `.tmp/04/review-selection-contract-check.log`。
- 范围检查的前端双 TypeScript/Vite 构建、后端 Ruff/格式/Pyright 全部通过，日志 `.tmp/04/review-selection-limit-check-changed.log`。新增用例仍位于已接入 CI 的绑定输入回归文件；本轮未重跑全量、真实模型或原生桌面，原全量红灯保持。

## 真机反馈补修：所选任务优先解释追问指代

- 2026-10-26，基点 `5cd52c3`。用户在真实 Desktop 选择「条件分支与循环」，询问「这个任务具体的实现是怎样的？」，模型却猜测旧话题「预习继承与重写」。只读核对实际轮次确认其已受理修订 9 的单任务快照，选区提交正确；没有改用户数据、重发请求或调用真实供应商。
- 隔离回放使用生产 API → 迁移 SQLite → Worker → build_agent → 最终供应商边界，构造冲突的旧对话及真实 get_plan 旧计划返回，并加入固定上下文。通用/知识助手在工具前后均保留准确快照，排除该装配路径的选区丢失。原系统仅将绑定称为材料，缺少省略指代的目标优先规则；get_plan 文档还要求所有追问先查状态，存在冲突指引。原真机请求的最终系统全文不持久化，未声称直接取回了它。
- 在既有 bound_system 统一加入目标解释规则：单项、多项和整稿各自明确范围，省略指代优先绑定范围，历史/摘要/工具结果不能替换冻结目标；当前消息明确另指则按其表达，真实冲突或整稿内仍有歧义才追问。材料正文仍只读且不授予写权限，不扩大检索。get_plan 仅对查询实时状态/确认要求读取，不为解释绑定重新猜目标。
- 提示版本同步为 `chat-library-scope-v42` / `chat-research-scope-v43`；无工具参数、图结构或 checkpoint 状态语义变化，图版本保持 v18。原日志测试改为比较生产导出的当前版本常量，保留日志及用量断言。输入预估和执行共用同一 bound_system，新增文字照常参与完整预算。
- RED `.pytest-tmp-runs/20261026T063614Z-ac115fc0/backend`：两种助手均缺少目标优先规则。它验证缺失的输入契约，不是用固定替身复现真实模型语义。扩展单项/多项/整稿、工具后再次输入和下一轮不残留，绑定全文件 17/17 GREEN：`20261026T063738Z-49c3f390/backend`。纯额外材料不被误当作追问目标，原范围/同意/幂等/冻结回归保留。
- 补充回归 40/40：`20261026T063911Z-0409279f/backend`，统一入口执行 `tests/test_chat_workbench.py tests/test_context_budget.py tests/test_context_pins.py tests/test_chat_streaming.py::test_mounted_tool_call_searches_segments_and_streams_tool_events tests/test_research_session.py::test_research_stream_done_carries_research_proposals`。包含完整预算、固定材料重注、压缩及重启恢复、普通/研究提示版本日志；本轮总计 57 项通过。
- 范围 Ruff、格式、Pyright 通过；新增回归位于现有 CI 已选中的 test_bound_input.py，无需新增工作流。未重跑无关全量，既有全量红灯保持。未验证修复后的真实模型回答或重启用户正在使用的 Desktop；需用户加载新代码后在原会话重新绑定同一任务，再发送原问题，回答应围绕条件循环展开。
