# 11：文稿管理、历史与误删恢复

日期：2026-11-04～2026-11-05。开工基点 `2dc3fe130ffa7de21d130265bfed534bdfe224df`。本轮修改未提交。

## 实现范围

- 沿用10号的独立文稿身份、JSON正文、条件保存和Plate编辑器，复用React/TypeScript工作台、Pragmatic对象布局及shadcn/Base UI控件，无新依赖、全局导航或Agent循环。
- 工作台增加“工作稿”入口：当前对话、全部、已删除、标题搜索与分页；没有选中对话时也能打开全部稿件。当前对话按明确关联及成功操作回执投影，不用改写独立稿的归属来制造目录项。
- 跨聊天打开仍是同一实体；显式另存才创建新身份。关闭视图、解除当前对话关联和软删除分别处理；解除关联有持久排除标记，旧创建回执不会把它重新加回。
- `0065_workspace_document_history.sql` 仅增加DDL：历史、聊天关联和稳定管理请求三张文稿专用表。保留现有64版正文，不回填或重写旧稿；新数据随原整库备份/恢复路径保存。
- 历史保存于首次编辑前、手动保留以及管理变更前后；自动保存仍增加当前修订，不为每次按键复制完整历史。恢复旧稿形成新当前修订，后续历史保留。已有稿件只可读取当前修订或实际保留的历史，缺失修订明确失败。
- 管理API与Agent共用 `WorkspaceDocumentService.manage_core`；基础修订、删除状态和稳定请求身份在同一事务检查。并发副本重试复用结果，保存/删除、重复恢复的竞争只允许适用提交成功。
- 恢复只恢复稿件。来源、正式资产、独立Run和旧批准不随之恢复或删除；稿件不加入全局资料检索，不产生学习证据。

## Agent接入

- 只读工具：`list_workspace_documents`、`list_workspace_document_history`、`read_workspace_document`。列表仅返回标题等元数据；正文需要本轮显式提供，或用户消息中明确稿件编号/唯一标题。
- 读取固定实际修订及整稿/节点/文字范围；工具返回实际身份、修订、来源和续读位置。页面提供整稿及所选段落的“用于本轮”；文字范围可由类型化材料参数表达。不会读取关联原资料或扩大原聊天检索范围。
- 显式文稿进入原 `BoundInputRequest`/`BoundInputSnapshot`、预览、实际模型输入、历史及完整输入预算。工具结果沿既有调用/字符预算和恢复记账；外发同意、取消、文稿删除及来源排除继续校验。
- 已合法保存的摘录与实时原资料分别处理。上层节点来源随子节点选区继承；副本沿原请求关系保留来源，不能用另存身份绕过原稿排除。读取历史工具输出及摘要时也重验文稿/来源。
- general管理工具：副本、软删、恢复、历史恢复，通过原Operation/Middleware/提案与回执链。副本/误删恢复为L1，软删/覆盖当前稿的历史恢复为L3；沿既有三档门禁，AUTO_APPROVE不跳过L3确认。
- knowledge仅装配适用只读工具，执行白名单及管理工具入口均拒写；委派子执行不装配文稿管理/读取工具，不扩大其材料范围。
- 提示版本升至v51/v52，图版本v25；旧聊天轮次沿原不兼容恢复规则停止后重新提问，已完成回执保留，独立Run沿原规则恢复。

## 验证路径与结果

生产API/ChatTurn → 原Middleware/Operation → 文稿Service → 生产迁移SQLite → 历史/列表/正文 → 真实Plate或模型输入。自动化仅替换模型供应商边界，不替换领域事务、迁移、Worker、权限和回执。

| 范围 | 结果 | 证据 |
| --- | --- | --- |
| 文稿/绑定输入/Agent身份/错误码相关组合 | 68 passed；包含后端测试准备方式修复 | `.pytest-tmp-runs/20261104T164003Z-f0eb7a9a/backend/` |
| 文稿及错误码回归 | 20 passed，后续另补保存/删除竞争、子节点继承来源 | `.pytest-tmp-runs/20261104T162816Z-de9154aa/backend/` |
| 子节点来源回归 | 1 passed；预览返回200及next_error_code，提交返回409，分别按现有契约断言 | `.pytest-tmp-runs/20261104T163844Z-3b2dcf13/backend/` |
| 原聊天装配等相关组合 | 143 passed / 1数据库占用失败；保留原结果 | `.pytest-tmp-runs/20261104T154728Z-d295f29a/backend/` |
| 工具/完整输入预算组合 | 39 passed / 1同一数据库占用失败；预算用例通过 | `.pytest-tmp-runs/20261104T155552Z-45be8dc5/backend/` |
| 编辑器/管理/工作台/追问/提案/图标 | 80 passed / 1图标历史失败；含恢复历史不触发误保存回归 | `.pytest-tmp-runs/20261104T162329Z-3c582551/frontend/` |
| 范围规范、格式、类型及构建 | PASS；最后领域及测试调整另跑受影响检查 | `.tmp/11/check-changed-verified.log`、`.tmp/11/backend-final-check.log` |
| OpenAPI与生成类型 | PASS | `.tmp/11/contract-final.log` |

以上范围有重叠，不相加为独立用例数。最终补验结果在下文追加；用户随后要求按 implement-upgrade 技能提交，因此收尾阶段补充双轴代码评审及一次完整测试，结果另行记录。

### 失败与修正

- 最初保留快照后，ORM内存时间与重新读回SQLite的时区表示不同；保存结果统一刷新实际已提交行，原保存/重启/备份回归通过。
- 原生历史恢复发现Plate的外部替换被当作新输入：先出现旧标题与冲突，再暴露无内容变化的额外保存。用最新输入引用和明确替换标记隔离 `setValue` 回调，新增真实Plate组件回归及原生复验通过。
- 新增测试曾把提案应用失败误断言为409；既有提案公开契约为422并携带内部 `WORKSPACE_DOCUMENT_REVISION_CONFLICT`，校准后保持真实拒绝及原稿不变。标题按钮匹配、测试环境类型限制等问题均修正，不放宽生产规则。
- 两轮 `test_knowledge_keeps_local_url_quotes[ALL-library]` 在测试直接同步写库时锁等待；基点同用例单独通过，不能称为已在基点复现。将这一个受影响测试的数据准备改用现有异步会话，避免阻塞生产后台任务；后续68项组合通过。原失败、基点结果均保留。
- 工具图标唯一性测试仍失败：当前59≠60，基点52≠53，都是原有两个删除工具共享图标。本票7个工具使用互不重复的新图标，未扩大范围修改原映射。
- 基点目录 `E:/workspace/project/my/KnowRealm-AI-baseline-11-2dc3fe1` 使用独立frozen依赖。基点数据库用例证据 `.pytest-tmp-runs/20261104T160227Z-dec53c1c/backend/`；图标证据 `.pytest-tmp-runs/20261104T161946Z-f1922fba/frontend/`。

## 真实模型与原生桌面

- 使用独立应用标识 `ai.knowrealm.document11` 和 `.tmp/11/data`，没有修改原应用数据目录或配置。测试壳通过当前Vite源码及真实WebView2运行，无Tauri mock；临时启动源码已移除。
- 原生闭环：两个聊天打开同稿、标题编辑保存、手动保留、用于本轮、历史预览/恢复、副本新身份、软删恢复、删除原聊天保留文稿均PASS。重启后正文、修订和节点身份保持。
- 六主题组合：LIGHT_DEFAULT/zh/M、LIGHT_SAGE/en/L、LIGHT_RETRO_WARM/zh/S、DARK_DEFAULT/zh/L、DARK_INK/en/M、DARK_TOKYO_NIGHT/zh/M；实际偏好响应/DOM、控件几何、Tab/Shift+Tab与Esc焦点回到入口均PASS。另验真实窗口1086×792 CSS内容区，未调整Windows系统缩放。
- 原生证据 `.tmp/11/native-result.json`、`native-matrix-final.json`，截图 `native-matrix-0.png`～`native-matrix-5.png`、`native-history-light.png`、`native-deleted-light.png`、`native-two-drafts.png`、`native-narrow.png`。早期验收脚本的页面连接、名称匹配、窗口状态错误及失败截图保留，不混作最终PASS。
- 真实DeepSeek v4 flash：general实际调用列表、历史、修订读取及四项管理工具，默认批准档的管理提案经真实确认API提交；历史A验证词“松柏427”与当前B“海棠916”区分正确。knowledge实际读取显式修订，并对删除请求没有写入。恶意越权调用的执行拦截在该真实模型场景为NOT_TRIGGERED，自动化另覆盖伪造写工具拒绝。
- 真实模型7轮、14次已完成模型请求，已知用量264582 tokens（输入261961、输出2621）。证据 `.tmp/11/real-model.json`、`real-model-usage.json`，不含原用户正文。后续副本来源/并发细化通过生产API及实际输入替身回归，不冒充再次真实模型验证。
- Windows125%/150%/200%按用户约束均未执行，由用户验收。真实中文输入法沿10号人工范围，本票未代勾。

## 评审与设计记录

- 独立界面评审发现禁用分页与可用按钮辨识不足，已使用既有语义背景和文字区分，保留可读性；更新六主题、历史及窄窗截图后，原修复项评为resolved，disposition为ship。该复核结论仅覆盖原修复清单。
- 设计记录代理因额度未完成，主会话按documenter流程完成只读核对：本票沿用 `DESIGN.md`、既有语义色/字号及Button/Dialog；不修改设计体系。`DESIGN.md` 与 `.impeccable/design.json` 的既有漂移未修复。
- 设计检查脚本逐文件提示缺少hover/focus；这些控件统一复用Button及Base UI，样式实际在 `components/ui/button.tsx`，原生键盘与截图已验证，不通过复制样式消除误报。

## 最终补验与清理

- 最终文稿/错误码22项PASS，含保存/删除和同时恢复的竞争、父来源排除、当前聊天Agent独立稿投影：`.pytest-tmp-runs/20261104T164353Z-09eeb183/backend/`。
- 最终前端编辑器、管理、聊天页面和双语61项PASS：`.pytest-tmp-runs/20261104T164653Z-28b3e846/frontend/`。此前80过/1图标失败的原组合结果仍保留，不改写为全部通过。
- 原范围检查通过后，最后的文稿投影及测试调整又通过Ruff/格式/Pyright，见 `.tmp/11/backend-receipt-check.log`；契约和前端业务代码未再变化。源码SHA256清单 `.tmp/11/source-manifest.json` 固定46份变更业务/契约/测试文件。
- 独立原生进程再次重启后，公开当前列表与实际UI均包含真实模型产生的两份独立稿，原 `session_id` 仍为null：`.tmp/11/native-final-smoke.json`、`native-final-current-list.png`。
- 只读设计记录核对未发现需要新增全局设计规则；保留现有设计文件。独立评审最终原问题清单clear，未把局部复核宣布为额外全局审查。
- 验证程序、其sidecar和本轮Vite开发服务均已退出。测试数据中的供应商密钥已清除，启动连接文件已删除；`.tmp/11/credential-cleanup.json` 留证。测试SQLite、截图和失败日志作为本票证据保留，不纳入提交。
- `git worktree remove --force` 已移除本轮基点登记，但删除目录返回“Directory not empty”；残留 `E:/workspace/project/my/KnowRealm-AI-baseline-11-2dc3fe1`。基点两份测试记录先归档到 `.tmp/11/baseline-evidence/`，前文编号仍可对应原运行。
- 自动审批拒绝删除验证配置目录和临时可执行文件的命令，仅返回“blocked by policy”，未给更多原因；没有改换删除方式。残留 `C:/Users/邹根/AppData/Roaming/ai.knowrealm.document11` 与 `apps/desktop/src-tauri/target/debug/knowrealm-document11.exe`，均为本轮独立验证资源，未触及原应用配置。

## 提交前收尾（implement-upgrade）

- 固定评审基点 `2dc3fe130ffa7de21d130265bfed534bdfe224df`，范围包含本票未提交及新增文件。需求评审未确认缺失或越范围行为；规范评审发现创建/保存后列表可能沿用60秒内的旧标题与修订。
- 文稿创建和保存成功后失效相关列表，保存同时失效历史与工作台；不修改通用保存逻辑。两处现有测试补充新鲜列表缓存场景，失败证据 `.pytest-tmp-runs/20261104T170132Z-557f9494/frontend/`；修复后编辑器/文稿列表/工作台13项通过，证据 `.pytest-tmp-runs/20261104T170237Z-83f10ce6/frontend/`。规范评审独立复核确认原问题已解决。
- 开始验证时新增测试曾使用错误按钮文案及遗漏路由环境，已校准测试准备；保留早期失败，不将其作为产品缺陷证据。
- 修复后的范围检查全部通过，见 `.tmp/11/check-changed-commit.log`；契约复查通过，见 `.tmp/11/contract-commit.log`。完整测试前将47份业务/契约/测试文件固定到 `.tmp/11/commit-source-manifest.json`，本轮完整测试及补跑期间保持不变。

### 一次完整测试及中断接续

统一入口 `uv run --frozen --directory backend python -m scripts.run_tests all` 只启动一次，运行编号 `20261104T170520Z-8de82902`。前端99个文件全部结束：929 passed / 1 failed，唯一失败仍为工具图标唯一性，开工基点已同形复现。

后端原收集1671项，完成77项后随会话中断停止；运行器与子进程已退出，状态查询派生INCOMPLETE，原RUNNING记录保留。核对固定源码未变后，从continuation未完成清单按所属91文件补跑：`20261105T010934Z-8bd1960c/backend/`，1573 passed / 29 failed，1602项全部结束，3102.72秒。其中8项是中断所在文件内已完成用例的重复执行，不累计为新增覆盖；分段结果不代表一次完整全量通过。

### 失败区分与受影响复测

- 对29个失败节点，在独立基点 `2dc3fe1`、专用目录 `E:/workspace/project/my/KnowRealm-AI-baseline-11-commit-2dc` 使用独立frozen后端依赖运行同一入口。结果7 failed / 22 passed，210.11秒：`20261105T020256Z-9e0bc6ba/backend/`，归档 `.tmp/11/baseline-commit-evidence/`。未借用当前环境或源码；前端图标基点沿前述已有本票证据。
- 7项同形历史失败：委派恢复provider_wait的CANCELLED/PENDING断言、时间工具共享预算、检索的共享范围/压缩原文/大输出投影、无效摘要的150字符安全输入前提、长委派报告投影。原失败不删除，不放宽生产限制或验收断言。
- 本次新增工具使固定测试窗口不足，出现CONTEXT_PINS_TOO_LARGE、MODEL_INPUT_BUDGET_EXCEEDED，或摘要分块超过原场景次数。仅同步两个测试文件：共享准备窗口60000→65000，SDK两地址复用该设置，小窗口重试留出当前工具成本，输出续读恢复用例沿用同一准备。摘要触发前提、次数上限、明确继续、权限、输入身份与恢复断言均保留；独立规范复核确认范围合理。
- 修正后公开生产API/Worker/SQLite与模型替身组合：`20261105T020702Z-6f6aa1f1/backend/`，81 passed / 4 failed，359.47秒。4项均属于上述7项基点失败；本次预算变化影响的场景全部通过。两个测试文件Ruff、格式、Pyright通过。
- 草稿提交恢复用例在完整补跑时读到0张提案卡，随后日志出现真实创建；同节点基点及本轮针对性复测均通过，未修改生产逻辑或断言。保留原时序失败，不能称其根因已修复。
- 完整测试后的改动仅为上述两个测试文件及验收记录，业务源码保持完整测试前版本；不再运行第二次全量。真实模型/原生操作证据仍对应前述范围，最后缓存刷新修复由真实组件/MSW回归覆盖，未再次启动原生窗口。
- 本次提交前新建的独立基点已核对无运行进程，测试证据归档后，`git worktree remove --force` 成功移除 `KnowRealm-AI-baseline-11-commit-2dc`；不重试前述清理受阻的旧资源。
