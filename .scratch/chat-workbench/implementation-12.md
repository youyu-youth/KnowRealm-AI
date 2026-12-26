# 工单 12：回答摘录与来源追溯

开工基点：`7f60c7050f14d6cca0bcc46b8cc8cab08f643653`；分支：`feat/extend-dev-10-workbench`。开工时仅 `DESIGN.md` 有用户未提交修改，本票保留且不提交它。

## 实现范围

- 复用 10～11 的 Plate、手动保存、条件修订、历史、副本、工作台目录与打开入口。整条回答和显示选区可以加入明确已有稿或新建稿；插入后显示待保存，沿用保存按钮和 Ctrl+S。
- 迁移 0066 仅新增专用回答摘录快照表。保存消息/聊天/适用轮次身份、回答正文哈希、用户显示选区、各条资料引用与来源身份；无课程稿件不伪造 Source Anchor。请求参数只保留原回答哈希，选区摘录不额外持久复制整条原回答。
- `answer_reference` 是 Plate 只读业务节点，文本与来源快照由服务端校验，移动、删除、撤销只改变稿件。正文保存、历史、副本及整库备份一起保留关系。
- 复用 Pragmatic 4.0 已安装的文本选区适配器；原生拖放默认复制，通过 Plate 命令插入，显示插入位置、拒绝反馈和结果播报，Esc 取消不提交。独立记录拖放来源，阻止编辑器额外插入一份无来源普通文字。
- 回跳前重验当前聊天、回答版本、排除规则及资料读取权限；逐条来源分别判断可用性。失效时保留用户摘录，原回答读取停止。回跳定位具体消息，提供返回工作稿入口，并保留当前进程中的编辑选区及原工作台位置。
- OpenAPI/生成类型及中英界面同步；没有新增依赖、全局索引、模型调用或学习证据写入。

## Agent 接入与验收路径

本票的复制入口是用户明确选择文本的本地编辑动作，不增加会自动改稿的 Agent Tool；已有稿的 AI 节点修改留在 15。新节点的确定性读取复用 `WorkspaceDocumentService.read_selection`，供既有 `read_workspace_document`、本轮材料冻结、完整输入预算和工具历史校验共同消费。knowledge 不新增写权限。

验证路径：聊天整条/选区动作 → 公开摘录 API → 迁移 SQLite 快照 → Plate 节点命令 → 原条件保存 API → 重启/备份回读 → 来源 API 或既有 Agent 文稿读取。来源排除同时检查摘录原会话与消费会话；明确提供的快照不扩大资料检索范围。

测试入口已由用户确认：公开文稿 API 和实际编辑器界面。测试数据库完整执行生产迁移；来源聊天事实由固定夹具建立，模型替身仅用于已有 Agent 消费边界。原生数据和进程均使用 `.scratch/chat-workbench/.tmp/12/`，不改用户数据目录。

## 验证记录

| 范围 | 状态 | 证据与边界 |
| --- | --- | --- |
| 新增公开 API、来源隔离、混合资料失效、快照防篡改、排除、重启和备份恢复 | PASS | `test_answer_excerpts.py`；与原文稿、来源读取及归档共跑的记录见下方 |
| 文稿/归档/来源读取相关后端 | FAIL | `.pytest-tmp-runs/20261105T131505Z-ceab0485`：44 通过、3 失败；3 个失败在独立开工基点同形复现，不能标作整组通过 |
| 独立基点对照 | FAIL（复现） | 基点记录 `20261105T132603Z-dd406f8a`：3 个相同失败；独立 frozen 依赖，非当前源码/环境替代。原始记录已校验后保存至 `.tmp/12/baseline-runs/` |
| 前端摘录、聊天、文稿保存/离开/管理、工作台及双语 | PASS | `.pytest-tmp-runs/20261105T142035Z-8709123c`：8 文件、55 项通过；另有原问题的失败记录与修复后定向结果 |
| 浏览器实际文本拖放与真实 API/SQLite | PASS | `.tmp/12/browser-drag-result.json`：插入位置、Esc、唯一插入、只读拒绝、键盘菜单/取消焦点；仅 Tauri IPC 使用官方 mock，不代表 Windows 原生拖放 |
| 真实 WebView2 基础闭环 | PASS | `.tmp/12/native-result.json`：独立目录/API/CORS、同号引用两回答、保存、消息回跳/返回和控件几何；聊天消息来自固定 SQLite 夹具，无真实模型调用 |
| 真实 WebView2 新建目标 | PASS（有限） | `.tmp/12/native_new.py`：原生渲染及真实 API，新建后实际打开；末次使用程序激活按钮，不作鼠标命中验收 |
| 真实原生文本拖放 | PASS | `.tmp/12/native-drag-result.json`：WebView2 实际 dragstart/投放、Esc、唯一插入、只读拒绝、键盘菜单/取消焦点。前期驱动未触发及双重插入失败均保留，末次已通过 |
| 长稿回跳位置 | PASS | `.tmp/12/position-result.json`：工作台偏移约3059px、独立稿件约787px，回跳后实际偏移相同 |
| 六主题、中英与 S/M/L 字号 | PASS | `.tmp/12/appearance-result.json`：8 组实际 WebView2、保存偏好核对、来源按钮几何与截图；原偏好已恢复。8 组截图均已人工复核 |
| 浏览器窄窗 | PASS（浏览器） | `.tmp/12/browser-narrow-result.json`：1024×720 下切换单面，来源动作可用且无横向溢出；截图已复核，不能代替原生窄窗或系统缩放 |
| 原生脚本调整窄窗 | NOT_RUN | Tauri 的 `core:window:allow-set-size` 未开放，测试驱动被拒；未为验收扩大应用权限，不能将此当成已完成窄窗验收 |
| 中文输入法 | NOT_RUN | 未取得真实中文输入法组合态证据 |
| Windows 125% / 150% / 200% | NOT_RUN | 按用户约束，由用户验证 |
| 规范/格式/类型/构建/契约 | PASS | `.tmp/12/check-changed.log`、`contract.log`；范围检查以开工基点运行，API 类型无漂移 |
| 双轴 Code Review | PASS | 规范轴修复重复抢焦点，需求轴修复返回位置，两轴复核和末次拖放入口定向复核均无未解决项 |
| 最终完整测试 | FAIL | 统一 `all` 入口仅运行一次，覆盖功能提交 `150baa1990e35de0653dfaa476580c79ecffdaa7`；`.pytest-tmp-runs/20261105T144842Z-b3550d26`，前端943通过/1失败，后端1666通过/8失败；两套全部收集项均执行结束，本票3项API测试通过 |

上述三项基点失败为 `test_context_retrieval.py` 的 `test_source_scope_shared_ref_version_archive_and_material_budget`、`test_compacted_source_is_read_through_real_framework_tool`、`test_large_output_projection_preserves_snapshot_and_is_readable`，分别是相同终态失败、等待终态超时及大输出终态失败。保留原始失败，不扩大超时或过滤全量。

### 完整测试失败对照

完整测试命令为 `uv run --frozen --directory backend python -m scripts.run_tests all`，两套原生退出码均为 1。基点独立运行相同入口：后端筛选完整测试失败的 8 个节点，前端筛选 `src/features/chat/toolIcons.test.ts`；依赖分别由本 worktree 的 `uv sync --frozen`、`pnpm install --frozen-lockfile` 安装，没有借用当前依赖。基点后端记录 `20261105T155929Z-722dbf45` 为 7 失败/1 通过，前端 `20261105T160323Z-b406315d` 为 1 失败/1 通过。

| 失败范围 | 当前完整测试 | 独立基点相同节点 |
| --- | --- | --- |
| `toolIcons` 专属图标唯一性 | 60 项仅有 59 个不同图标 | 同形失败 |
| `test_time_tools_share_call_budget` | 预算断言 False | 同形失败 |
| 上述 `context_retrieval` 三项 | 两项终态 FAILED，一项等待终态超时 | 三项同形失败 |
| `test_invalid_summary_never_activates_and_only_safe_input_falls_back[150-COMPLETED]` | 夹具 input=49083，budget=44723，tools=37236，不满足安全回退前提 | 同值、同形失败 |
| `test_reverse_completion_rejects_third_child_and_nested_delegation` | 测试读取 captured[-1] 时没有 ToolMessage，StopIteration | 通过，尚不能认定原因或归属 |
| `test_long_reports_remain_readable_after_budget_projection` | 预期 COMPLETED，实际 FAILED | 同形失败 |
| `test_second_sidecar_cannot_open_locked_data_directory` | 第二 sidecar 超过原 10 秒退出限制 | 同形超时，保留双方启动诊断 JSON |

基点复现只能说明相同失败在开工源码存在，不代表已修复；委派一项基点通过也不能替代当前完整测试失败。未改断言、预算、超时或过滤范围，未开展无关模块修复。

委派单项在当前源码使用统一入口复测也通过，记录 `.pytest-tmp-runs/20261105T160436Z-65bbb3a0`。这表明该失败未稳定复现，根因仍未确认，不能据此把完整测试改为通过。全部基点结果及 sidecar 诊断已按原始文件哈希核对，保存于 `.tmp/12/baseline-runs/`；基点目录清理结果见下方。

评审的两项 P2 均已修复：原消息定位成功后只消费一次请求，新消息刷新不抢焦点；追溯前复用工作台位置记录，独立文稿也在查询就绪后恢复滚动。两处来源消费接线继续复用同一领域校验，未为短接线新增纯转发包装。

拖放验收额外查明 Pragmatic 在 window 捕获 drop，而 Slate 只有收到显式自定义处理结果才跳过默认插入。末次复用 PlateContent 的 onDrop/onDragOver 返回 true，来源标志保留至原生 dragend；实际编辑器回归确认保存后仅有原段落与一个引用节点，无额外普通文本。

## 人工复验步骤

1. 准备两条各含 `[1]` 的回答，分别加入同一工作稿，保存重启后逐一回到原回答/资料；再把选区加入新稿。
2. 选区拖到正文，核对插入标记；松手前按 Esc，确认正文不变；再成功投放并保存，确认仅新增一个带来源的摘录。
3. 预览态和非法选区应拒绝投放；菜单/键盘替代结果一致。移动/删除摘录后撤销，原消息不变。
4. 从原回答返回工作稿，继续原位置编辑；删除或排除一个来源后，已有摘录仍在，原文读取给出不可用结果。
5. 在真实中文输入法及用户负责的 Windows 缩放下复验选区、组合输入、焦点和必要动作。

## 环境恢复

专用 Tauri/sidecar 两轮进程树与本票 Vite 已退出。`ai.knowrealm.document11/desktop.json` 已按开工备份恢复并核对，见 `.tmp/12/config-restored.json`；六主题测试也已恢复实际原偏好。临时驱动、日志、数据库和截图均不加入提交。

基点失败比较结束后，无该路径相关运行进程；原始记录全部复制至 `.tmp/12/baseline-runs/` 并逐文件校验哈希。`git worktree remove --force` 已移除登记，但返回 Directory not empty，残留目录为 `E:/workspace/project/my/KnowRealm-AI-baseline-ticket12-20261105`，含 node_modules、packages、scripts 及少量根文件。核对解析后的绝对路径和非链接属性后，后续 PowerShell 原生删除被自动审批拒绝，原因为 `blocked by policy`；未换其他方式绕过，残留目录仍在。

## 2026-11-08 用户验收：摘录上下移动

- 用户反馈两段摘录点击上下箭头只抖动，无法交换。修复起点 `6748435`，开工仅 `DESIGN.md` 有用户改动，未编辑或提交它。
- 两个原因：元素移动后按钮没有订阅新位置，继续操作仍使用旧路径；两段摘录之间的空白段落会占用一次移动，视觉上只越过空行。现复用 Plate `useEditorSelector` 跟踪当前位置，移动目标跳过空白正文段落；保留这些段落，遇到有内容的正文仍按正文顺序移动。移动、删除、保存与撤销继续使用现有编辑器命令，无新增依赖、接口或文案。
- 在实际编辑器测试补直接相邻、空行分隔两种情况，覆盖连续上下移动、按钮边界、撤销/重做、保存内容与出处身份、空白段落保留，以及重新挂载后的顺序。初始失败记录 `20261108T074641Z-52079ca4` 在连续操作的上移环节失败；最终统一前端入口记录 `.pytest-tmp-runs/20261108T075316Z-c51c4bb3`，摘录/文稿编辑/离开三文件17项全部通过。
- 原生 WebView2 定向排序验收 `.tmp/12-sort-20261108/native-sort-focused/result.json`：独立数据、生产摘录与保存 API，固定聊天事实不调用模型；上下交换、撤销重做、保存后页面重开均 PASS，无页面异常。成功截图已复核，专用进程已退出、配置已恢复（同目录 `environment.json`）。不代表安装包升级或系统缩放验收。
- 保留两轮早期原生记录：`native-pass` 复现空行导致排序未交换；`native-fixed` 在菜单选区准备环节失败，排序尚未执行，不作为排序通过证据。最终定向验收直接准备相同生产格式的含空行稿件，通过实际按钮完成上述操作。
- `scripts/check-changed.ps1` 通过，包含相关 ESLint、格式、双 TypeScript 检查及 Vite 构建，日志 `.tmp/12-sort-20261108/check-changed.log`。本次未重跑整仓全量或 Windows 缩放，先前未验的输入法等项目不代勾。前端1420服务为原有进程，未关闭；尝试另启因端口占用结束，没有遗留新服务。

## 2026-12-23 摘录正文编辑

- 工作稿将回答正文交给现有编辑器处理，整条回答沿用 Markdown 转换，文字选区按段落插入。旧摘录打开时可直接编辑，保存后记录编辑后的正文和独立的原始来源快照。
- 页面保存和 Agent 读取使用现有文稿入口。读取摘录中的选区时继续校验原出处；导出使用修改后的文字。复用已有文稿工具和授权路径。
- 定向回归前端 12 项、后端 39 项通过，改动范围检查及构建通过。真实 WebView2 验证菜单加入、鼠标选字、替换、换行及保存重开，覆盖新增与已保存的摘录；结果见 `.tmp/editable-excerpt/native-edit-2/result.json`。专用配置已恢复。整仓测试、真实输入法和系统缩放未验。
- 原生拖放、取消、预览拒绝和键盘菜单复验见 `.tmp/editable-excerpt/native-drag-2/result.json`。首轮在键盘聚焦后丢失测试选区，复测在激活按钮前重新准备选区。
- 后续反馈“加入后直接保存”报参数校验失败。开发窗口加载了新版编辑器，后台进程仍在使用修复前的校验。用同一份含列表、粗体和行内代码的正文对照，旧校验返回 422，当前保存接口返回 200。真实桌面重新启动后台后，在新稿和已有稿中均通过直接保存及重开检查，结果见 `.tmp/editable-excerpt/native-save-new-draft-red-2/result.json` 和 `.tmp/editable-excerpt/native-save-existing-draft/result.json`。按用户选择保留正在使用的窗口与未保存内容。
- 聊天里的空白新稿与摘录新稿共用默认编号。从当前对话的工作稿数加一开始，同名则顺延。沿用现有文稿创建接口，用户手填标题和 Agent 按意图创建的标题照常保存。定向前端 17 项通过；真实 WebView2 验证了连续编号、保存重开及自定义标题，结果见 `.tmp/editable-excerpt/native-numbered-title-final/result.json`。
