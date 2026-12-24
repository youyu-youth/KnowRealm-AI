# 10：Plate 文档工作稿创建、保存与恢复

日期：2026-11-04。开工基点 `d8920a5b01d2ada4918e4d99cd48269013f8568e`，当前分支 `feat/extend-dev-10-workbench`。

## 实现范围

- 复用 01 的 React/TypeScript 工作台、Pragmatic 对象拖动和布局白名单；增加 `document` 定位身份，不在布局存储中复制正文。工作台新建关联当前聊天，独立稿可由回执进入 `/documents/$documentId`。
- Plate 53.5.2；basic-nodes/list-classic/table/code-block/link 53.0.0，math 53.3.12，均精确锁定。复用 shadcn/Base UI 控件、主题令牌和现有 KaTeX；仅接入基础编辑插件，不搬整套示例界面。
- `0064_workspace_documents.sql` 保存独立身份、稳定请求身份和参数、标题、JSON 正文、格式版本、当前修订、可空课程/聊天关系及软删除字段。聊天或课程物理删除不级联删文稿；本票不增加管理列表、软删除入口、历史读取工具或 AI 正文修改。
- 页面创建和 `create_workspace_document` 复用 `WorkspaceDocumentService.create_core`，创建确定性空段落；相同请求参数复用原稿，改参数返回409，不按标题去重。
- general Tool 走现有 Operation/提案/Middleware/ChatTurn 效果链，L1 沿用三档授权、提交身份与取消校验、回执和操作预算。knowledge 原有执行白名单拒绝写能力。提示与图版本递增，旧轮次沿既有不兼容恢复逻辑。
- JSON 是唯一权威正文。保存通过基础修订条件 UPDATE，返回实际修订；复用 `useDurableDraft` 的进程内未保存缓存和串行提交，失败保留输入、支持重试及明确丢弃后读取。未知节点整稿只读显示原始JSON，标题修改仍原样提交正文；链接只允许安全协议，公式禁止信任自定义命令。
- 文稿不建立 Record/LibraryItem，不进入全局资料检索或写学习证据。整库迁移/备份沿原路径，空库判断纳入全部文稿，只有文稿的库不能被导入覆盖。

## 验证路径与自动化

真实生产入口 → API / ChatTurn Tool → 受控执行 → 领域事务 → 生产迁移 SQLite → 读取 API → Plate。模型替身仅替换供应商；数据库、Worker、权限、提案、回执不替换。页面测试使用 jsdom/MSW，不能代替原生输入法。

- 首个新增公开API回归在未接入路由时返回404，修复实现后通过；原始红灯 `.pytest-tmp-runs/20261104T022254Z-6d796c21/backend/`。
- 文稿/整库备份/错误码相关24项：`.pytest-tmp-runs/20261104T024841Z-410a1fd6/backend/`，PASS。覆盖请求重试冲突、旧修订拒绝、未知节点往返、关联对象生命周期、无写令牌拒绝、服务重启、general三档和knowledge拒写，以及仅文稿库导出恢复/拒绝覆盖导入。
- 原工作台/计划修改/授权及文稿96项：`.pytest-tmp-runs/20261104T023853Z-b4c2f9b3/backend/`，PASS。与上述文稿用例有重叠，不累计为独立项数。
- 工具装配矩阵、工具预算和上下文预算40项：`.pytest-tmp-runs/20261104T025142Z-d6c8138d/backend/`，PASS。同步本工具与已有 `get_batch_plan` 的可见性夹具，不由生产工具集合生成预期结果。
- 编辑器及原工作台/提案/操作卡78项：`.pytest-tmp-runs/20261104T024419Z-f43795f4/frontend/`，PASS。验证保存失败保留标题、原基础修订重试、预览、重新挂载及未知正文不丢失。
- 初次 Plate 测试暴露 math 依赖CSS无法由Node直接读取，Vite测试配置按依赖内联处理后通过；首次预览断言错误地查找只读正文的textbox角色，改为名称定位后通过。原始记录保留。
- 范围检查 `scripts/check-changed.ps1` 的前端全量lint/格式/类型/构建、后端改动lint/格式/类型均通过，日志 `.tmp/10/check-changed-pass.log`；新增页面的Fast Refresh导出和测试格式问题均已修复。
- API 契约重新生成；最终契约校验见 `.tmp/10/contract-check.log`。

## 双轴评审

- Standards：初查2项，创建事务放路由、文稿领域服务调用Agent服务；均已修复，复核未解决0项。
- Spec：工单范围评审未发现可确认问题；没有将11管理、15正文AI修改或待人工验收列成当前实现缺陷。
- 最终全量只在相关回归、规范/契约检查和评审完成、业务源码固定后启动；全量期间不修改业务源码。

## 真实 Tauri / WebView2 与模型

隔离目录 `.tmp/10/data`，专用原生壳及 sidecar；原生开发壳连接当前 Vite 源码，无 Tauri mock。临时连接令牌、供应商配置和验收脚本不入库。

- `native-local.json`：未配置模型时通过页面新建，编辑中文和英文，保存、预览、刷新读取、节点身份保持；文稿 `18c3f1f5-f094-4a07-898f-d8c8f8cd6293`。这里通过Unicode注入中文，不宣称真实输入法。
- `native-formats.json` 前7个功能项PASS：标题、项目/编号列表、表格、代码、公式、链接及撤销重做经过实际Plate命令和真实保存；该次整轮FAIL是验收脚本误用未授权的窗口maximize命令，没有扩大应用权限。后续用应用已允许的toggleMaximize单独补验矩阵。
- `native-matrix.json` 六组PASS：LIGHT_DEFAULT/zh/M、LIGHT_SAGE/en/L、LIGHT_RETRO_WARM/zh/S、DARK_DEFAULT/zh/L、DARK_INK/en/M、DARK_TOKYO_NIGHT/zh/M。真实窗口最大化/还原，外观请求和DOM生效一致；逐按钮检查几何边界，实际Tab/Shift+Tab顺序通过。六张截图均已人工复核，按钮、文字及焦点可见；原JSON中的visual=NOT_RUN保留，复核另记。
- `native-faults.json`：HTTP边界注入PUT 500后原生界面保留编辑，经应用内导航到工作台仍可重试保存；另一请求提交新修订后，旧窗口保存返回409，保留输入且未覆盖新内容。初次脚本错误使用整页导航造成进程内缓存重置，保留 `native-faults-full-navigation.json`，不把刷新前未提交内容声称为可恢复。
- `real-model.json`：两轮真实 DeepSeek v4 flash。general实际调用创建工具，提案 `67a6ae3c-2e07-4291-8b99-9e4daa783733` 批准后得到工作稿 `5a31ab2a-5670-419d-bbcf-8a6995af62e6` 修订1，未归课程或聊天、正文为空，原生回执可打开。knowledge拒绝创建且没有提案/操作；真实模型未尝试越权调用，守卫拦截记NOT_TRIGGERED，实际恶意工具调用拦截由自动化替身覆盖。
- 原生进程退出并重启后，文稿标题、完整JSON、修订及节点身份与重启前一致，见 `real-model.json` 的restart=PASS和 `before-restart.json`。
- 真实模型已知消费42551 tokens（41799+752），无错误码；细分见 `real-model-usage.json`。

## 最终全量与分段补跑

冻结版本为 `394d06b6c70877d4ebcd26d878d98bbb7562b937`。统一入口 `python -m scripts.run_tests all` 只启动一次，原运行和剩余补跑期间业务源码保持该版本；文档工作区改动单独登记，不把dirty标记当源码快照。

| 运行范围 | 结果 | 证据目录 |
| --- | --- | --- |
| 原全量前端 | 921 passed / 1 failed，98文件全部结束 | `.pytest-tmp-runs/20261104T025751Z-6b82a653/frontend/` |
| 原全量后端 | 1657项中已结束512项，停滞后终止，查询派生INCOMPLETE；原RUNNING记录保留 | 同一运行的 `backend/` |
| 后台等待文件独立诊断 | 12 passed，75.32秒；诊断套件上限180秒 | `.pytest-tmp-runs/20261104T033702Z-8a201abe/backend/` |
| 原剩余清单对应70文件 | 1131 passed / 6 failed，1137项全部结束，2073.05秒 | `.pytest-tmp-runs/20261104T033936Z-0776f85d/backend/` |

原全量停在 `test_chat_turns_background.py::test_t16_wait_releases_slot_and_resumes_original_result[False]`。线程诊断和只读临时库显示主轮次WAITING_JOB、WEB_FETCH为RUNNING，尚未创建第二会话。停止后确认运行器和测试进程均退出，再按原continuation清单接续；该文件先独立12项通过，其他70文件随后按统一入口补跑。未修改超时或生产逻辑来掩盖问题。原停滞原因尚未确定，不能因单文件通过认定已修复。

原剩余清单已分别覆盖；分段结果不能相加冒充一次完整全量通过。前端唯一失败是工具图标唯一性断言52≠53，开工HEAD中两个删除工具已同用Trash2，本票工具使用独立FilePlus2。

### 独立基点复测

基点 `d8920a5b01d2ada4918e4d99cd48269013f8568e`，专用detached worktree `E:/workspace/project/my/KnowRealm-AI-baseline-10-d8920a5`。分别以frozen锁文件安装独立node_modules和.venv，不借用当前依赖或源码；pnpm11.2.2、Python3.13.12。

- 后端相同7节点：6 failed / 1 passed，79.63秒，运行 `20261104T072254Z-2eec16b1`。
- 前端图标文件：1 failed / 1 passed，旧断言51≠52同形复现，运行 `20261104T072854Z-1d104835`。
- 完整日志、result及原生收集/完成清单已复制到 `.tmp/10/baseline-results/`。基点前端运行只产生routeTree换行差异，归一化内容SHA256与HEAD一致，见 `baseline-source-check.json`。

| 后端节点 | 基点与本次结果 |
| --- | --- |
| agent_time: time_tools_share_call_budget | 两边失败，预期成功却返回失败 |
| context_retrieval: source_scope_shared_ref_version_archive_and_material_budget | 两边轮次FAILED而非COMPLETED |
| context_retrieval: compacted_source_is_read_through_real_framework_tool | 两边未达终态 |
| context_retrieval: large_output_projection_preserves_snapshot_and_is_readable | 两边轮次FAILED |
| conversation_compaction: invalid_summary...[150-COMPLETED] | 两边均违反原“输入可容纳”夹具前提；基点input45466，本次46159，budget均44723，未修改此历史用例或放宽生产预算 |
| parallel_delegations: long_reports_remain_readable_after_budget_projection | 两边轮次FAILED |
| context_pins: adjustable_material_yields_to_pins_in_preview_and_worker | 基点通过，本次场景前提失败，按下文校准 |

### 全量后的必要收尾

- 新工具定义计入输入成本后，固定项测试的 `45516 + 15168 = 60684` 未超过原usable_budget60723，差39，尚未触发原本要验证的“材料让位”。仅把固定内容长度比例0.9改为0.95，增加固定内容；预算80000及全部场景/业务断言保持不变。公开预览无错误、实际Worker保留固定项/移除可调整材料的原断言重新通过，运行 `.pytest-tmp-runs/20261104T073045Z-0d83e6fb/backend/`。不增加测试或修改生产算法。
- 补齐操作历史和自动执行回执的新工具中英名称；首次读取失败按钮显示“重新加载”，保存失败仍显示“重试保存”。
- 创建确认卡补齐显式关联的课程及对话名称，复用原课程查询与chatApi，按提案参数读取，不按当前焦点换对象。新增一个公开卡片用例，先红后实现，验证关联对话不同于当前对话。
- 末次相关前端5文件86项全部通过：`.pytest-tmp-runs/20261104T085117Z-888ec1eb/frontend/`。含新关联预览、工作稿保存恢复、执行回执、操作历史和双语一致性。
- 最终范围规范/格式/类型/构建见 `.tmp/10/check-changed-delivery.log`；两轴复核均0项未解决。没有再跑第二次全量，原全量对应394d06b，不把局部通过写成最终源码全量通过。

## 人工剩余与重现步骤

1. 在新数据目录打开任意聊天，点击新建工作稿，编辑标题、正文及各类基础格式，等待显示实际已保存修订；关闭对象重开、切换聊天、重启后回查。
2. general明确创建独立空白稿，按当前授权批准；从操作回执打开，核对真实身份。knowledge不能创建。
3. 两个窗口/请求使用同一旧修订保存，核对后提交者提示失败、编辑保留；选择重试或明确丢弃后重新读取，不能静默覆盖。
4. 在真实中文输入法中验证组合态、候选选择、选区和控件焦点：NOT_RUN。用户已明确选择“保留手动验收”，Unicode输入和jsdom不代替此项。
5. Windows125%/150%/200%缩放：按用户约束不执行，分别待用户验收。

`environment-restored.json`：本票原生壳、sidecar及Vite进程均已退出；桌面配置和原窗口状态恢复后哈希一致，未修改Windows缩放。首次清理对Vite身份条件过严而保留进程，核对PID26520、完整命令及启动时间后只停止该进程。保留隔离数据、失败记录和本票脚本；未修改用户原数据或停止其他进程。

## 输入法尝试、环境恢复与残留

`ime/report.json`：使用computer-use在第二个专用Tauri窗口尝试真实n/i/h/a/o按键，观察到外置拼音组合窗口；桌面同时被用户操作，按键保护机制拦截候选提交。正文未取得composition事件，不能证明真实IME兼容性；用户随后明确选择“保留手动验收”，已停止物理输入。未使用Win快捷键、未修改输入法模式或Windows缩放。

`environment-restored.json`及 `ime/environment-restored.json`：两轮本票原生壳、sidecar及Vite进程已退出，各自启动前的桌面配置和窗口状态恢复后哈希一致。第二轮使用新的备份，未覆盖用户两轮之间的设置。隔离数据和失败证据保留，临时脚本/日志/连接令牌不入库。

基点清理前已确认专用目录绝对路径、不是目录链接且无其Python/Node进程。`git worktree remove --force` 返回255（Directory not empty），目录未完全移除；残留 `E:/workspace/project/my/KnowRealm-AI-baseline-10-d8920a5`，见 `.tmp/10/baseline-cleanup.json`。没有更换删除方式重试，也未删除之前09工单残留。

## 保存失败后输入空格引起的抖动修复（2026-11-04）

- 截图中的修订冲突可在真实前端组件与浏览器键盘输入中复现。共享保存逻辑在每次输入时清空错误并再次保存，失败提示反复显隐，工作台滚动位置在336与413之间来回变化；不是空格快捷键或Plate光标滚动导致。
- `useDurableDraft`继续保留失败提示及最新输入，等待用户点击现有的“重试保存”。正常自动保存不变，不自动覆盖其他窗口的新修订；计划与批量草稿共用相同逻辑，失败后的确认按钮仍不可用。
- 文稿500/409失败用例先红（2失败、1通过），修复后文稿、计划、批量草稿及工作台4文件20项通过：`.pytest-tmp-runs/20261104T150138Z-2a90e1ad/frontend/`。批量草稿原断言同步为明确重试后再按实际修订确认。
- 浏览器使用真实生产组件、独立页面和HTTP故障替身，分别验证正常保存、500失败与409冲突：连续6个真实空格按键完整保留，焦点和滚动位置稳定；500恢复后手动重试提交最新正文，409重试仍使用原修订，明确重新读取后丢弃本地编辑。证据：`.tmp/space-jitter/before-fix.json`与`after-success.json`、`after-500.json`、`after-409.json`及截图。已目检409截图。
- 修改范围规范、格式、类型及生产构建通过：`.tmp/space-jitter/check-changed.log`。此次未启动后端或模型，未修改用户文稿、桌面配置、运行中的桌面进程或系统缩放；浏览器替身验证不代表真实Tauri、中文输入法或Windows缩放验收，本次未重跑全量。

## Agent独立文稿的工作台打开与目录修复（2026-11-04）

- 原因：`OpenDocumentButton`直接链接独立文稿页；目录仅按稿件`session_id`查询，遗漏明确“不关联聊天”的Agent创建结果。
- 聊天内的文稿回执复用`WorkbenchContext.openItem`，打开右侧文稿视图并保留聊天；目录未读取完成时暂不可打开，避免回退跳出工作台。没有工作台上下文的独立入口保持原路由。
- 目录复用当前聊天已有成功Operation的`document_id`回执投影真实文稿，保留软删除与不可用范围过滤。稿件`course_id/session_id`不变，不新增关联、表、写接口或模型能力；历史成功回执同样可投影，重复创建回执不会产生重复目录项。
- 先在公开API上复现三档授权均缺失目录（3失败），修复后文稿文件7项通过：`.pytest-tmp-runs/20261104T151235Z-7d547f75/backend/`；覆盖受控批准/自动执行、独立属性不变、其他聊天不混入、重复回执去重。原目录五种挂载范围5项通过：`.pytest-tmp-runs/20261104T151451Z-7bf6f949/backend/`。模型仅在供应商边界替换，保留真实API、Operation及迁移SQLite。
- 前端工作台、确认卡、自动执行回执78项通过：`.pytest-tmp-runs/20261104T151355Z-aaca9873/frontend/`；新增公开交互用例覆盖目录加载后打开、聊天保留、单视图及重新进入恢复。首次测试因目录尚未加载便点击禁用按钮失败，已改为等按钮可用后执行。
- 浏览器明暗主题检查与截图目检通过：`.tmp/agent-document-workbench/result.json`及`light.png`、`dark.png`。使用生产组件和HTTP/IPC替身，验证不跳转、聊天与目录同时可见、重复打开不新增视图、关闭后目录可重开。修改范围lint/格式/类型/构建及后端Ruff/Pyright通过：`.tmp/agent-document-workbench-check.log`。
- 此次未重跑真实模型、原生Tauri和全量测试，不代验中文输入法与Windows缩放；未改动用户数据、桌面配置或运行中的桌面进程。临时驱动器和日志不入库。

## 工作稿链接插入位置修复（2026-12-24）

- 打开链接输入框时记录正文光标位置，提交网址按该位置插入。前端回归复现光标转到首段时旧逻辑插错位置，修复后相关 12 项通过。
- 真实 WebView2 验证了点击表格单元格中的文字、打开链接输入框、移走光标后提交，以及保存重开后链接位置正确。结果见 `.tmp/editable-excerpt/native-link-table-focus-shift/result.json`。专用配置已恢复。

## 工作稿末尾代码块后无法点击修复（2026-12-24）

- 文稿以代码块结尾时，下方的空白原本没有可落光标的正文段落。编辑器在末尾代码块后补一个普通段落。旧稿打开时也可点击该段落，单纯打开不产生待保存改动。
- 相关前端回归 16 项通过。真实 WebView2 先复现点击下方后文字仍写入代码块，修复后验证新插入和旧稿两条路径，输入、保存和重开均通过。结果见 `.tmp/editable-excerpt/native-code-tail-{red,fixed,legacy}/result.json`。专用配置已恢复。
