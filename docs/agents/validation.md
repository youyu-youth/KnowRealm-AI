# 验证与基点复测

启动任何测试、按改动范围检查、比较历史失败、建立隔离 worktree 或记录验收结果前阅读本文。工具版本及具体命令以仓库配置和 CI 为准。

## 改动范围检查

在仓库根或任意子目录调用 PowerShell 7 脚本；路径按仓库根解释，不按调用者当前目录解释：

```powershell
pwsh -NoProfile -File scripts/check-changed.ps1 -ListOnly
pwsh -NoProfile -File scripts/check-changed.ps1
pwsh -NoProfile -File scripts/check-changed.ps1 -Base <已核实的提交>
```

从子目录调用时，将脚本路径换成能定位它的相对路径或绝对路径。默认基点 HEAD 只检查暂存、工作区和未跟踪文件；指定基点额外包含其与 HEAD 的 merge-base 差异。`-ListOnly` 显示范围及计划命令，不运行检查器。

脚本验证基点，保留包含中文/空格的完整路径，过滤删除项与目录后才将文件传给检查器。没有适用文件时直接结束；任一原生命令失败立即返回失败，不能用后续成功命令覆盖退出状态。

前端调用已有 ESLint/Prettier，并通过 build 执行两份 TypeScript 检查；后端调用已有 Ruff/格式和 Pyright。Prettier 使用 `--end-of-line auto` 兼容本地 CRLF 与 CI LF，其他格式检查保留。相关配置或依赖变化会明确切换到对应域全量检查，删除 TS/Python 文件仍进行类型检查。Rust、业务回归和真实桌面验收不在该脚本范围，按触及模块已有入口执行。脚本自身改动运行 `scripts/test-check-changed.ps1`。

## CI 与失败处理

### 本地与 CI 共用的测试入口

依赖安装沿用 frozen lockfile；最终验收和基点比较使用同一个入口：

前端命令表中的 `pnpm test` 是底层开发命令；实施和验收从本节统一入口启动。

```powershell
uv run --frozen --directory backend python -m scripts.run_tests all
uv run --frozen --directory backend python -m scripts.run_tests frontend src/pages/chat.test.tsx
uv run --frozen --directory backend python -m scripts.run_tests backend tests/test_context_retrieval.py
```

`all` 顺序执行两套测试，前端固定单 worker；测试失败后仍执行另一套，超时或中断则停止后续执行。单套支持文件或 pytest node ID 筛选，不能传额外运行器参数改变验收条件。全量、基点安装和基点复测等耗资源任务顺序执行；轻量只读检查可并行。筛选运行只证明该范围，不替代全量。具体参数以 `backend/scripts/run_tests.py` 为唯一来源，CI 直接调用它。

新版入口在 Git common dir 的 `knowrealm-tests.lock` 持有 OS 锁，覆盖整个 `all`；同仓 worktree 的第二个运行器立即拒绝启动，进程退出后自动释放，残留锁文件不是占用证据。外部强杀后仍须核对本轮子进程，不能以锁可获得证明资源已清理。旧版本运行器、直接调用 pytest/Vitest 和依赖安装不参与此锁，仍须按上述顺序执行，不能宣称跨所有工具强制互斥。

每次执行输出 `.pytest-tmp-runs/<时间-随机标识>/<suite>/`，包含：

- `tests.log`：运行器详细进度及结束时的慢用例耗时。运行期间可用 `Get-Content <日志绝对路径> -Tail 30 -Wait` 观察；后端输出不缓冲，长用例由 pytest 的 faulthandler 打印线程栈。
- `result.json`：源码提交、脏工作区标记、完整命令、工作目录、开始/结束时间、PID、耗时、时限、原生退出码和状态。
- `collection.json`、`completed.jsonl`：由 pytest/Vitest 原生回调记录收集范围与已结束项；后端按完整用例编号，前端按测试文件。通过、失败、跳过都属于已结束；后端清理阶段未结束、前端文件未结束时保留在未完成范围，不解析终端文字推测完成。
- 运行根目录的 `plan.json`：本轮计划执行的测试套件，能区分已启动与尚未启动的套件。

查询进度或接续中断任务时，使用一次状态查询，优先看数量和状态；只在出现新失败、长时间停滞或结束时读取对应日志，无变化时无需反复读取完整日志或发送进度消息：

```powershell
uv run --frozen --directory backend python -m scripts.run_tests status .pytest-tmp-runs/<运行编号>
# 也可只查询该目录下的 backend 或 frontend 子目录。
```

查询的相对路径按仓库根目录解释，不受 `uv --directory backend` 影响。查询不启动测试、不占测试锁，不改写原 `result.json`；输出记录状态、运行器/测试进程是否存活及已完成/未完成数量，并在每套结果目录写 `continuation.json`。其中 `remaining` 是保持原收集顺序的未完成范围，已失败项仍从原 `tests.log` 查看，不能当成未执行项。收集未完成或旧记录没有清单时 `remaining=null`，不能理解为空；尚未启动的套件显示 `NOT_STARTED`，需按原计划补跑整套。完成清单最后一行因强杀写到一半时不计为已完成。查询退出码 0 只表示记录读取成功，不表示测试通过。

进程探测仅适用于原运行机器；其他机器下载的记录只用于查清单，不据其 PID 判断状态。实时 PID 探测只说明该编号是否存在，未知或权限不足返回 `null`；PID 可能复用，不凭“存活”判断任务仍有进展。若原状态为 RUNNING 且记录的运行器和测试进程均已不存在，查询显示 `INCOMPLETE`，原状态和未知退出码保持不变。旧记录缺运行器 PID 时不推断完整结束。

确认旧进程已退出、原源码及测试条件未变化后，可把 `continuation.json` 的非空 `remaining` 列表作为现有单套入口的筛选参数补跑；特殊用例编号被入口拒绝时，改为补跑所属文件，不放宽入口校验。已完成失败用例的修复复测另行执行。前端未结束文件会整文件重跑；依赖其他用例准备的场景也应补跑必要文件。补跑生成新的结果目录，保留原记录；**补跑不等于完整全量通过**，不得将分段数量相加后宣称一次全量通过。

默认每套上限一小时，`--timeout <秒>` 可缩短诊断运行；这不是单个业务测试的等待时间。超时终止本次子进程树并返回 124，中断返回 130；原生测试失败码继续传播。`FAILED`、`TIMED_OUT`、`INTERRUPTED`、`START_FAILED` 分别记录，不能统称为测试失败或通过。外部强制终止来不及完成记录时，`RUNNING` 仅表示缺少结束证据。记录中的脏工作区标记不是源码快照，需要连同本次 diff 固定证据。

需要新做基点对照时，使用基点自身的同一入口及独立依赖，保存当前和基点两个结果目录；最终记录引用原命令、状态及失败形态。临时数据库单独放在 backend 专用 basetemp，不混入日志目录，不自动删除用户资源。已有失败的归属证据按下方条件复用，不豁免测试执行或失败退出码。

自动回归的 `checks` job 和手动全量的 `tests` job 均在结束时保存上述日志目录，测试失败也执行，保留七天；没有启动测试时不伪造报告。上传范围只包含运行记录与测试日志，不包含 basetemp 数据库、依赖或用户数据。

[Checks 工作流](../../.github/workflows/check.yml) 在 push、PR 和手动触发时使用 Windows runner、只读仓库权限、锁文件安装依赖。自动运行的 `checks` job 执行改动范围检查、API 契约、双语一致性及按路径触发的聊天/工作台关键回归；`tests` job 仅在 Actions 页面手动 Run workflow（`workflow_dispatch`）时执行，复用已有 FFmpeg 准备脚本及前后端全量测试入口，保留全部用例。脚本自身改动仍在本地运行自检；Agent 相关改动按下文补充本任务适用的回归。范围检查通过不代表全量测试通过；已执行的检查失败仍保持红灯。

聊天/工作台回归使用与范围检查相同的 Git 基点，按 merge-base 差异匹配相关前后端入口、公共依赖、契约、迁移及测试装配；纯文档改动跳过。Git 差异保留删除路径和重命名两侧，收集失败直接失败。具体触发路径及已有测试文件以工作流为准，不在文档维护第二份清单。前端、后端按统一入口串行执行；前端失败后仍执行后端，任一步失败保持整个 job 红灯。该回归覆盖草稿保存/确认、绑定输入、重试/历史、预算及权限，模型仅在外部供应商边界替换，不代表真实模型或原生桌面通过。

修改工作流的路径判断时运行 `pwsh -NoProfile -File scripts/test-ci-chat-regressions.ps1`，直接自检工作流中的实际 PowerShell 逻辑；CI 同样运行此自检。它不启动业务测试，不能替代选中测试文件的实际执行。

新增工作流并不等于远端已经执行或已经设置分支保护。首次 push 后核对 Actions 的安装、用例、跳过项和结果；若需要合并强制门禁，再在仓库设置中指定所需检查。

干净依赖安装曾复现聊天 Markdown 插件的 `unified` 11.0.0/11.0.5 类型冲突；现在由 `pnpm-workspace.yaml` 的精确覆盖统一为已使用的 11.0.5，并同步锁文件。验证依赖调整时采用独立安装和现有 Markdown 消费回归，不能仅以旧 node_modules 构建通过作证。覆盖语法依据 [pnpm 官方文档](https://pnpm.io/settings/dependency-resolution#overrides)。

测试失败先固定当前提交、实际源码差异及命令，再查看[旧失败登记](../../.scratch/validation-reliability/known-failures.md)。无可用证据时在基点复现同一失败用例，记录错误形态、环境、耗时及是否重现，区分本次回归、稳定历史失败和并发/资源超时；不能靠扩大超时、忽略整个文件或过滤全套测试获得绿灯。

### 旧失败归属证据的复用

复用只省去重复建立基点和鉴别归属；当前应执行的测试照常运行，失败仍记 FAIL 并保留非零退出码，不添加 skip、xfail 或自动判绿逻辑。

仅在以下条件全部成立时引用登记中的原基点证据：

- 测试完整编号、失败断言及错误形态一致，且登记为影响范围已明确的旧问题。
- 相对证据版本，相关业务代码、调用链、测试准备、配置及依赖锁文件均未改变；当前工作区未提交改动也纳入比较。预算场景还须核对工具定义、提示词及材料成本，不能只比较预算模块。
- Python/Node/测试运行器版本、操作系统及影响该场景的语言、时区、资源或运行方式条件一致；必要条件未记录时视为证据不足，不采集密钥或整份环境变量。
- 当前与基点原始结果、提交及依赖标识可读取，且原证据没有待澄清的来源或条件差异。登记只保存脱敏摘要与证据指针，不提交临时日志、数据库或令牌。

在本次验收记录写明比较的提交、路径/条件和引用的证据编号；任何一项变化、影响范围不明、原始证据缺失、新失败或错误形态变化，都重新对照。偶发超时、仅定向复测通过、尚未定位的竞态不属于可直接复用的稳定旧问题。已修复的用例再次失败时按新回归处理。

登记只覆盖实际核实的问题，不把旧工单列表当作全仓豁免名单；修复后更新状态、修复提交和相关回归记录，项目交接仅保留摘要及登记入口。

目前已有失败的复现记录见 [上下文管理 01](../../.scratch/agent-context/implementation.md#验证结果)：后端 document_import 日志断言、quiz_last_count 响应断言、second_sidecar 超时，以及前端设置超时和部分旧界面断言。该记录是固定基点证据，不是永远有效的豁免名单；CI 不过滤它们。

2026-10-12 复盘接线时，全量前端 lint 另发现 `PlanDraftEditor.tsx:55` 和 `LearningPlanTab.tsx:760` 的 Fast Refresh 导出警告；两文件与本次基点 HEAD 字节一致，未修改它们或放宽 `--max-warnings 0`。记录见 [本次实施](../../.scratch/agent-context/retro-implementation.md)。

## 隔离基点

1. 固定当前 HEAD、比较基点、工作区改动与工具版本。检查运行所需源码是否已跟踪：干净检出缺文件时先定位 ignore/生成链，不把复制本机源码当作可复现通过。
2. 在当前仓库外的同级目录建立专用 detached worktree，明确绝对路径和用途。例如仓库根执行：

   ```powershell
   $baselinePath = Join-Path (Split-Path -Parent (Get-Location).Path) 'KnowRealm-AI-baseline-<任务名>'
   git worktree add --detach $baselinePath <基点提交>
   ```

3. 在基点安装独立依赖：`pnpm install --frozen-lockfile`、`uv sync --frozen --directory backend`。可共用包缓存；node_modules 和 .venv 属于各自 worktree，不建立指向当前工作区的 junction，也不借用当前源码或依赖环境冒充干净检出。
4. pytest 使用该 worktree 内独立 `.pytest-tmp-<任务名>`；长命令保留退出码和日志路径，先读失败摘要，必要时再读取对应堆栈。不同测试进程使用不同 basetemp。
5. 创建时记录要清理的 worktree、测试目录与自启进程。清理前退出自建进程，核对解析后的绝对路径确实是本次专用目录；核对链接类型与目标，先移除链接本身，避免递归遍历其他工作区。仅清理自己创建的资源，保留用户已有 worktree 和脏改动。
6. 清理被权限或策略拒绝时，报告原动作、拒绝原因和残留路径，不换删除方式绕过拒绝。证据记录清理状态，不能宣称工作区干净。

## 工具输出与浏览器预检

独立查询可以并行，但分别限制返回量：文档先取标题与命中段落，CodeGraph 每次聚焦一条调用链，日志先取结果摘要再取失败堆栈。发生截断时缩小范围，不重复读取整批材料。对已有准确路径的窄查询不再扩展到全仓检索。

浏览器先确认独立 API 的令牌、目录响应及前端 Origin 的 CORS 预检，再初始化官方 Tauri mock；隔离测试服务通过 `create_app(cors_origins=[前端 Origin])` 装配，不扩大生产允许范围。菜单定位限定在聊天侧栏，断言唯一触发器、菜单展开与数据就绪后执行场景。使用条件等待；失败保留截图、页面异常和业务 HTTP 状态。可复用只读预检脚本（不创建会话、不调用模型）：

```powershell
$env:KNOWREALM_SMOKE_TOKEN = '<隔离服务的启动令牌>'
python -X utf8 scripts/desktop_browser_smoke.py --frontend-url http://127.0.0.1:1437 --api-url http://127.0.0.1:43137 --output .scratch/<任务>/.tmp/browser-preflight
```

脚本使用本机已安装的 Python Playwright/Chromium 和项目官方 `@tauri-apps/api/mocks.js`，不安装依赖。无可用运行时则明确记录未执行；browser-use 需要用户浏览器授权时，不绕过该授权，独立无头浏览器验证须单独标注。预检通过只证明初始化和菜单可用，后续仍按工单验证业务及真实桌面边界。

## 历史迁移夹具与 sidecar 超时

升级测试先使用生产迁移执行器重放至指定旧版本，再填入该版本合法事实；升级前断言 `user_version`、关键列和应不存在的未来表。不从最新库 DROP 新列后冒充旧库。当前例子为 `test_tool_budget.py::test_legacy_nonterminal_turn_requires_stop_and_new_question`，仅在测试局部切换迁移目录，生产执行器不增加降级入口。

`test_second_sidecar_cannot_open_locked_data_directory` 保留原 10 秒退出限制。第二进程使用测试启动探针记录导入前、导入完成和退出时间，8 秒时向 stderr 输出线程栈；超时记录进程存活状态、端口标记、实际目录锁探测及脱敏 stdout/stderr。通过统一入口运行时，诊断 JSON 保存至本次 `result.json` 同目录，随既有 CI 诊断产物保留。单次通过不能证明历史间歇超时已修复；先比较阶段和堆栈再决定修复，不增加超时或豁免。

## Agent 装配变更

改动模型 Middleware 的顺序、默认摘要、文件卸载或上下文组装时，先从真实 `build_agent` 装配路径验证模型最后收到什么，再检查配置名称或局部函数。复用 [test_context_budget.py](../../backend/tests/test_context_budget.py)、[恢复回归](../../backend/tests/test_chat_turns_recovery.py) 和 [工具预算回归](../../backend/tests/test_tool_budget.py)。其中 90k JSON 用例覆盖完整结果进入下一次请求或被预算拦截，不能只用小结果证明框架默认行为。

供应商、密钥、外发同意变化的恢复行为仍按既有入口验收；模型替身验证确定性边界，真实供应商验证实际用量与语义效果，两者分别记录。

预算测试在执行轮次前先验证夹具的场景前提：使用生产完整输入计量，确认实际工具定义参与计量、输入是否触发压缩、原输入应能容纳还是应超限。前提变化应明确报告实际输入、预算和工具成本，先校准场景，保留独立的预算边界、重试次数和持久消费断言；不扩大等待超时来掩盖场景变化。现有例子为 `test_conversation_compaction.py` 的 `assert_compaction_fixture`。

## 原生摘录与拖放的复用入口

涉及文字拖放时，先检查接口与独立数据目录，再跑一次最小真实投放；确认原生拖动已触发后，才检查业务结果。组件测试负责菜单、保存和撤销，浏览器/WebView2 负责文字选择、投放位置与编辑器默认插入行为，不在 jsdom 中反复补造光标定位能力。遇到事件冲突先核对当前安装版本的事件处理实现。

复用 `scripts/desktop_acceptance_session.py` 管理专用调试程序、配置备份恢复及本次进程树；复用 `desktop_acceptance_checks.py` 的外观、几何和键盘检查。输出目录必须全新，日志与数据保留供定位，不自动递归删除。程序必须使用独立应用标识，`--config` 必须对应该程序实际使用的 `desktop.json`；禁止传正式程序或正在使用的调试程序。运行时再次核对实际数据目录，匹配后才建立业务夹具。

先启动本仓库前端开发服务，再运行已安装 Python Playwright 的脚本（不自动构建原生程序或安装依赖）：

```powershell
pnpm --filter @knowrealm/desktop dev --host localhost
# 在另一终端运行；替换为已构建的专用调试程序和对应配置路径。
python -X utf8 scripts/desktop_answer_excerpts_smoke.py --executable <专用程序.exe> --config <专用配置目录/desktop.json> --output .scratch/<任务>/.tmp/native-<本轮编号>
python -X utf8 scripts/test_desktop_acceptance_session.py -v
```

场景脚本的 `--help` 列出前端地址与调试端口参数。脚本通过 SQLite 建立固定聊天夹具（无模型调用），摘录和保存走真实 API，真实鼠标手势验证插入、Esc 取消、只读拒绝、来源保存、无重复普通文本及键盘菜单取消；不代表完整主题、输入法或 Windows 缩放验收。

每轮输出 `result.json`、`environment.json`、原生进程日志及成功/失败截图。结果阶段区分 `environment`（连接与隔离）、`fixture`（测试数据）、`gesture`（原生拖动未触发）、`product`（已触发后的行为），避免把驱动失败当作产品错误。必验项未执行保持 NOT_RUN，失败退出非零；配置变化或进程退出失败不报恢复成功，按 `environment.json` 和原配置备份处理，不换删除方式绕过策略拒绝。

2026-11-07 固化验证：环境恢复6项自检通过；真实 WebView2 场景6项通过、耗时34.67秒，原生进程已退出且专用配置按原字节恢复。证据为 `.scratch/chat-workbench/.tmp/drag-optimization/native-6/{result,environment}.json`。此前驱动准备失败记录保留在同目录 native-1～5，不计为通过；本记录不替代未来工单的实际运行，也不代表安装包、输入法或系统缩放验收。

## 验收证据

开工时在当前工单中明确至少一条完整验证路径：真实生产入口 → 处理/裁剪 → 持久化 → Tool/API 消费 → 模型输入或页面。列出测试数据、替身边界、通过条件和证据位置。优先复用已有夹具及测试；模型/网络替身只替换外部边界，不绕过本票要验证的生产处理。

桌面票同时给出可重复的人工步骤和固定测试数据；每项记录 `PASS / FAIL / NOT_TRIGGERED / NOT_RUN`。大输出、自动压缩等未触发时记 `NOT_TRIGGERED`，模型未实际调用 Tool 时不能证明取回或权限拦截。03 的示例见 [桌面验收步骤](../../.scratch/agent-context/03-desktop-acceptance.md)。

工单清单旁注明证据层级；勾选表示该条声明的范围通过。把尚需真实验证的要求拆成独立未勾选条目，避免统一勾选后仅在末尾补免责声明。示例：

```markdown
- [x] 公开 API、迁移 SQLite 与 Worker 的超限拦截通过（模型替身，记录见 implementation.md）。
- [x] 四主题与窄窗布局通过（浏览器模拟）。
- [ ] 真实 Tauri/WebView2 往返及 Windows 125%/150%/200% 系统缩放，待真实验收。
```

记录实现状态、自动化、模型/网络替身、真实 API/SQLite/Worker、真实模型、真实 Tauri/WebView2 和 Windows 系统缩放，按实际取得的证据填写。浏览器 viewport/DPR/字号不能代替 Windows 缩放；供应商缺 usage 填未知；未实施的后续票不随当前票关闭。

### 桌面通过条件

浏览器与 WebView2 驱动器复用 [desktop_acceptance_checks.py](../../scripts/desktop_acceptance_checks.py)，从仓库 `scripts` 目录导入；只读初始化仍使用前述 `desktop_browser_smoke.py`。几何、键盘、人工视觉分别记录，脚本不默认批准人工视觉。

- **配置生效**：修改外观后，先确认保存接口 HTTP 成功，再调用 `inspect_appearance(page, requested, persisted)`；`requested` 必须是实际发送的原始配置，包含且仅包含 `theme`、`light_theme_id`、`dark_theme_id`、`language`、`font_scale`，`persisted` 为保存接口返回的完整偏好。函数拒绝缺失/错误字段及 API 值不一致，最多等待两秒，核对 `html[data-theme]`、互斥 `.light/.dark`、`html.lang`（zh-CN/en-US）及计算根字号（S=15px、M=16px、L=18px）。SYSTEM 场景先显式设置浏览器系统配色，结果记录实际媒体查询。函数只读，不替调用者修改偏好或修正 DOM；通过后才执行该配置下的布局与截图验收。失败截图仍可保存，但不得标作该配置通过。
- **配置证据**：将返回的 `requested`、`persisted`、`expected`、`observed`、`violations` 和 `status` 写入当前场景结果，并将该状态纳入 `summarize_checks`。外观失败后，其余依赖该配置的必验项保持 NOT_RUN；不能只把成功业务操作汇总为 PASS。只读预检从 GET 偏好建立当前状态期望，并使用同一函数核对页面；它不证明任何未实际请求的主题矩阵。
- **几何**：将动作区滚动到可见位置后，对每个操作按钮调用 `inspect_geometry(button, card)`。函数等待连续两帧几何稳定（两秒内未稳定记 FAIL），检查上下左右视口边界、所属卡片边界、overflow 裁切祖先的可视内边界及按钮自身文字溢出，允许 1 CSS px 测量误差。每项保留矩形、视口与失败原因；逐个自动滚动按钮、`to_be_visible` 或页面 scrollWidth 不能代替此检查。该断言针对轴对齐矩形，不覆盖遮挡、复杂 clip-path 或排版美观，后者另行验收。
- **键盘**：调用 `assert_keyboard_order(page, start, retry, accept)`，start 是动作区外已知的可聚焦控件；实际 Tab 到重试、Tab 到接受、Shift+Tab 返回，每步检查焦点。函数以 80 次 Tab 为查找上限，超限报错。之后用 `page.keyboard.press("Enter")` 激活当前焦点，检查业务状态；切换/刷新后重新验证到达路径。`focus()` 仅用于设定起点，`locator.press()` 不能证明 Tab 可达。
- **视觉**：人工复核当前主题、中英、窄窗与字号组合的截图或实际窗口；确认按钮、文字、焦点标记和主内容可用。几何检查通过不代表视觉通过，未复核保持 `NOT_RUN`。真实系统缩放仍按前述要求单独记录。
- **汇总与退出**：先列出本次范围所有必验项并初始化为 `NOT_RUN`，完成对应断言后再改状态。`summarize_checks` 遇任一 FAIL 返回 FAIL；空集合或含未验、未触发项返回 NOT_RUN；只有全部 PASS 才返回 PASS。异常时保留失败项、截图和错误，先写结果 JSON，再输出最终状态；FAIL/NOT_RUN 返回非零退出码。阶段性功能通过与整个桌面验收通过分别记录，矩阵失败必须进入汇总；原始历史证据另存，不用新版脚本覆盖。

本机固定 HTML 自检（已安装 Python Playwright/Chromium，无需 API、模型或新依赖）：

```powershell
python -X utf8 scripts/test_desktop_acceptance_checks.py -v
```

自检覆盖正常、横向/纵向视口裁切、卡片外溢、祖先裁切、边框可视内边界、文字溢出、隐藏控件、持续变化布局、程序可聚焦但 Tab 不可达的反例、实际键盘激活及结果汇总；无浏览器运行时则记录未执行，不以跳过代替通过。
