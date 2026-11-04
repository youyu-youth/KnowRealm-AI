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

## 最终全量

尚未运行；将在源码固定提交后，经统一入口 `uv run --frozen --directory backend python -m scripts.run_tests all` 顺序执行一次，并回写实际结果。

已知历史风险：此前相关前端批次 `.pytest-tmp-runs/20261104T023724Z-88decb97/frontend/` 为79通过/1失败；失败为工具图标唯一性断言52≠53。开工HEAD中 `delete_plan` 与 `delete_course` 已同用Trash2；本票新增工具使用独立FilePlus2，未改历史删除工具。全量出现的其他失败仍须按实际来源核对，不以历史记录自动豁免。

## 人工剩余与重现步骤

1. 在新数据目录打开任意聊天，点击新建工作稿，编辑标题、正文及各类基础格式，等待显示实际已保存修订；关闭对象重开、切换聊天、重启后回查。
2. general明确创建独立空白稿，按当前授权批准；从操作回执打开，核对真实身份。knowledge不能创建。
3. 两个窗口/请求使用同一旧修订保存，核对后提交者提示失败、编辑保留；选择重试或明确丢弃后重新读取，不能静默覆盖。
4. 在真实中文输入法中验证组合态、候选选择、选区和控件焦点：NOT_RUN，保留用户验收。Unicode输入和jsdom不代替此项。
5. Windows125%/150%/200%缩放：按用户约束不执行，分别待用户验收。

环境恢复结果将在专用进程退出后补记；仅清理本票创建的进程，保留隔离数据和失败证据。
