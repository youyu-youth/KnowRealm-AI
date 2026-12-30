# 项目交接

更新：2026-12-30。本文只保留当前状态、未关闭问题、下一步和证据入口。
维护：不超过200行、8000字符；详细实现及测试经过放在对应实施记录，完成或失效的事项及时替换。

## 当前状态

KnowRealm-AI 是本地优先的个人学习与工作 Agent 工作台，桌面端使用 Tauri/React，后端为 FastAPI sidecar，SQLite 是业务事实源。
捕获、转写、学习资产、资料库、搜索、课程概念与掌握度、学习计划、设置和导出等基础链路已实现；具体功能是否完成真实验收，以对应工单为准。

设计方向已选定「编辑式知识工作台」：[DESIGN.md](DESIGN.md)定义页面目标，审查与迁移顺序见[设计审查](.scratch/design-system-review/review.md)。右侧工作台已按该方向局部改进，其余共享主题、组件和页面尚未完成迁移；规范与浏览器截图不作为全站上线或原生验收证据。

| 当前主线 | 已实现范围 | 交付状态与入口 |
| --- | --- | --- |
| 资产库 | 默认列表、等高卡片、来源回溯及待整理筛选。并排详情和窄窗抽屉可拖动左边缘调宽，双击复原，支持 Markdown 预览、提取原文及来源信息切换 | 资产库页面24项通过，六主题中英浏览器拖拽验证使用模拟数据，原生与系统缩放待验 |
| Chat计划工作台01～09 | 多对象布局、持久草稿、人工编辑、绑定追问、AI改稿、生成恢复、批量新建和固定版本延展 | 票面均为 ready-for-human；P0-A尚未关票，见[09实施与验收](.scratch/chat-workbench/implementation-09.md) |
| 右侧工作台界面 | 分组目录与选中标记、紧凑布局操作组、独立正文工作面和文稿标题层级 | 提交前32项定向回归、范围检查与构建通过；六主题/中英窄窗的浏览器证据见[视觉优化记录](.scratch/chat-workbench/workbench-ui-redesign-20261115.md)，本轮原生与系统缩放待验 |
| 文稿工作台10～11 | Plate编辑、手动保存与离开提醒、跨聊天同稿、列表/副本、历史恢复和软删恢复；Agent查询和受控管理，knowledge只读 | 手动保存相关42项回归及独立真实桌面、六主题检查通过；原票仍为 ready-for-human，边界见[手动保存验收](.scratch/chat-workbench/implementation-manual-save.md)、[11管理历史](.scratch/chat-workbench/implementation-11.md) |
| 回答摘录12 | 整条/选区加入工作稿，支持拖放、排序、撤销及回跳；摘录可直接编辑，保留原出处；聊天中新稿默认按对话编号 | ready-for-human；编号和编辑的定向测试及真实 WebView2 保存重开通过，见[12实施记录](.scratch/chat-workbench/implementation-12.md) |
| 业务引用13 | 知识点/习题来源引用、无答案预览、范围校验、拖放排序/撤销与原对象定位 | 3ff76ef实现、29aa6cd修补，ready-for-human；相关后端25项、前端50项及修补后39项/最后2项、规范/类型/契约通过，双轴复核无未解决项；真实桌面六主题中英及窄窗复验通过，全量边界见[13实施记录](.scratch/chat-workbench/implementation-13.md) |
| 文件交换14 | Plate 文稿插入与导出 Markdown、静态引用与未知原文、现有资料捕获/处理回执、完整备份恢复 | ready-for-human；转换、回执、真实 API/Worker 与 WebView2 通过；输入法、资源管理器拖放和系统缩放留人工验收，见[14工单](.scratch/chat-workbench/issues/14-markdown-exchange-and-file-import.md) |
| AI 文稿修改15 | 选区、节点与全文修改，沿用三档授权、建议对比、版本历史及操作回执 | ready-for-human；真实 API/Worker 与 WebView2 使用模型替身通过，真实模型、输入法及用户的系统缩放待验，见[15工单](.scratch/chat-workbench/issues/15-ai-document-editing.md) |
| 对话总结16 | 选择已完成消息生成新稿，明确目标后追加或整理，保留来源、任务和历史 | 真实 DeepSeek、定向回归与 WebView2 主流程通过；Windows 系统缩放由用户验证，见[16工单](.scratch/chat-workbench/issues/16-conversation-digest.md) |
| 通用Agent与后台任务 | 页面和Agent复用领域服务、Operation/确认卡/回执；ChatTurn管一次回答，Run管业务执行，JobRunner调度 | 第一至三阶段已实现，仍有人工验收及文档收口项；见[第二阶段收口](.scratch/general-agent-v2/issues/07-phase2-acceptance-and-docs-closure.md)、[第三阶段收口](.scratch/general-agent-v3/issues/08-recovery-acceptance-docs.md) |
| 会话上下文管理 | 完整输入预算、持久摘要、受限原文/大输出取回、固定/排除/重置及旧历史纳入 | 01～05已实现，06为 ready-for-human，完整真实验收未完成；见[06验收票](.scratch/agent-context/issues/06-upgrade-and-real-runtime-acceptance.md) |
| 多助手协作 | general/knowledge独立入口、共享装配、受限本地知识委派、父子预算与持久恢复 | 01～03已实现，04尚不具备完整通过条件；见[验收与阻塞项](.scratch/multi-agent-refactor/validation.md) |
| 计划项学习闭环 | 资料学习、要求确认、精确题集准备、独立练习、评分恢复及历史 | 01～04已实现，05为 ready-for-human；见[交付验收](.scratch/plan-item-learning-loop/05-implementation.md)、[练习界面复验](.scratch/plan-item-learning-loop/practice-ui-implementation.md) |
| 今日学习轨道 | 本地接口提供音频时长、知识空间掌握度、活跃时段和练习正确率；轨道只显示统计 | 验收范围与记录见[学习轨道工单](.scratch/learning-stats/issues/04-learning-orbit-real-data.md) |
| CI相关快检 | 现有checks包含预算、回答摘录及对象引用回归；仅修改新增引用测试也触发 | 引用/摘录/文稿后端25项通过；范围自检31类路径/3类基点及Git失败传播通过，前端documents已纳入，远端CI未执行；以[工作流](.github/workflows/check.yml)为准 |
| 原生拖放验收复用 | 专用调试程序启动/连接、独立数据、配置恢复、原生文字拖放场景和分阶段失败记录 | 环境自检6项、真实WebView2场景6项通过（34.67秒）；复用现有检查，无新增依赖或产品改动，入口见[验证约定](docs/agents/validation.md#原生摘录与拖放的复用入口) |
| 重复失败专项 | 条件复用旧失败归属证据，修复图标、材料内容块兼容、启动占用检查及测试准备/顺序问题 | 已提交1b5c737；后端102项、前端23项及规范/类型/构建通过，快检接入现有CI；未重跑整仓全量，详见[失败登记与修复](.scratch/validation-reliability/known-failures.md) |
| Windows首发 | v0.1.0使用独立发布基点，已记录打包、安装及后端启动验证 | 该版本不包含后续Chat工作台，不能作为当前分支的验收依据；见[发布记录](.scratch/release-v0.1.0/implementation.md) |

工作台17～20按[工单索引](.scratch/chat-workbench/ticket-breakdown.proposed.md)及各票阻塞关系推进。12～16号人工验收按各票记录，Windows 系统缩放由用户验证。

提交前修复了预览正文对齐、横向目录宽度变化后的选中定位、高对比模式选中轮廓与新增图标按钮命中区。独立文稿页保留文字按钮。

## 已知问题与待验收

- **工单15定向通过，整仓未完成。** 最终业务提交 `4f4ad4a` 定向前端26项、后端37项通过。此前整仓运行跨源码调整后中止，设置和 Todo 失败待归因，见[15工单](.scratch/chat-workbench/issues/15-ai-document-editing.md)。最近一次完整通过为工单14的 `3911d2c`，前端952项、后端1,676项。
- **其他历史失败与时序问题仍保留。** 委派供应商变化恢复和草稿提案可见性时序问题不在本轮关闭范围；修正测试对并发请求顺序的依赖，不代表所有委派竞态已消除。旧失败只有满足验证规范的条件才能复用归属证据，当前测试仍执行、失败仍保持红灯。
- **多助手仍有实际交付缺口。** 供应商变化时子任务恢复竞态、无明确关键词提示时的检索可靠性、窄窗大字号布局未收口；完整供应商故障与原生组合仍待验，详见[04阻塞项](.scratch/multi-agent-refactor/validation.md)。
- **原生、模型和系统缩放分别验收。** 工作台11已有真实模型、WebView2及六主题操作证据；最后列表刷新修复仅补了组件回归。Windows系统缩放由用户验证，中文输入法仍留人工项；其他功能按各票证据判断，不能把一票通过推广到全产品。
- **上下文及练习仍有真实场景缺口。** 上下文06的真实供应商输入超限未触发，完整语义遗漏审计、原生和旧构建真机升级待验；提高验证额度不证明默认额度可靠。计划学习05的真实模型质量、用量及未覆盖原生分支仍待验。
- **部分界面仍有示意内容。** 既有交接记录中的概览统计、推荐及部分工具开关不能直接视为真实后端能力；接手相关页面时先核对接口与对应工单。主题冷启动全矩阵、持续录音/聊天及数据目录切换等边界未全部验收，已有范围见[主题记录](.scratch/desktop-theme-system/validation.md)和[布局记录](.scratch/desktop-layout/validation.md)。
- **旧交接的部分证据文件缺失。** 上下文06详细实施记录、若干今日/界面改版与知识补全记录的旧路径在当前工作区不可用；保留待核验范围，使用现存工单追踪，不把缺失链接当作通过证据。
- **后台与文档债务保留。** 旧交接登记的资料库回填入队/完成写回竞态、任务恢复退避差异尚无本轮关闭证据；见[资料库约定](.scratch/library-rag-v1/contract.md)及[任务循环工单](.scratch/job-runner/issues/01-consolidate-job-loop-skeleton.md)。批量计划内部重构不代表ADR-0027完整升级，见[编译与延展实施](.scratch/agent-plan-compilation/implementation.md)。
- **设计基线与实施存在差异。** 数据模型v3.1不是当前数据库全部实施状态，核对[迁移目录](backend/migrations/)与契约；第三阶段的数据模型升版提案仍待处理。聊天流与迁移规则的已核实差异见[根AGENTS.md](AGENTS.md)，不要从旧描述恢复旧协议。
- **验证资源未全部清理。** 工作台13/12配置已恢复、自启进程已退出，基点登记已移除，但同级`KnowRealm-AI-baseline-ticket13-20261108`部分目录残留；12号`KnowRealm-AI-baseline-ticket12-20261105`删除曾被策略拒绝，未换方式继续删除。工作台11及计划学习05旧残留仍按各票记录；见[13记录](.scratch/chat-workbench/implementation-13.md)、[12记录](.scratch/chat-workbench/implementation-12.md)、[11记录](.scratch/chat-workbench/implementation-11.md)、[05记录](.scratch/plan-item-learning-loop/05-implementation.md)。

## 下一步

1. 如继续工作台开发，先读[当前规格](.scratch/chat-workbench/spec.md)，再从[工单索引](.scratch/chat-workbench/ticket-breakdown.proposed.md)进入对应工单，按各票状态和依赖推进。
2. 接续人工验收时，从各票未勾选项开始，优先工作台09/10/11、多助手04、上下文06和计划学习05；保留真实模型、原生、系统缩放各自的范围。
3. 修复已复现失败时按所属模块处理，优先关注委派恢复问题；时序失败先复现定位，保留原断言与失败记录。
4. 提交并推送CI接线后，确认远端预算快检、后续回归和失败日志保存实际执行；本地通过不代表远端已执行或已设置分支保护。
5. [长总结与质量恢复](.scratch/ai-summary/issues/03-long-summary-quality-recovery.md)仍为 deferred，重新开工先复核票面。[习题黄金样本](docs/evaluation/quiz-groundedness-samples.md)等待用户采集；[聚合导出](.scratch/markdown-export/issues/03-aggregate-export-and-acceptance.md)待用户验收。
6. 新场景包与sqlite-vec不因交接整理而开工；检索仍沿现有FTS/Concept基线，新增方案须有真实样本收益及单独决策。

## 证据与定位入口

- **开发约定与代码导航**：[根AGENTS.md](AGENTS.md)、[后端AGENTS.md](backend/AGENTS.md)、[桌面AGENTS.md](apps/desktop/AGENTS.md)。前后端继续按各自入口定位，不在本文复制目录树和命令清单。
- **需求与领域**：[需求基线](docs/KnowRealm-AI-功能需求基线-v2.8.md)、[扩展设计](docs/knowRealm-AI-功能升级与创新扩展设计.md)、[术语表](GLOSSARY.md)、[ADR目录](docs/adr/)。
- **数据与界面基线**：[数据模型设计](docs/KnowRealm-AI-数据模型-v3.1.md)、[技术栈](docs/技术栈设计与审查-v4.6.md)、[设计规范](DESIGN.md)、[生成契约](packages/api-types/openapi.json)。实际迁移与当前源码优先用于核对实施差异。
- **测试与验收**：[统一验证入口](docs/agents/validation.md)、[工作流](.github/workflows/check.yml)、[聊天/工作台CI接线记录](.scratch/chat-workbench/ci-regressions.md)。测试日志在各实施记录指向的忽略目录中，临时脚本、密钥和业务数据库不纳入提交。
- **工作台细节**：[03字段与约束](.scratch/chat-workbench/implementation-03.md)、[04绑定追问](.scratch/chat-workbench/implementation-04.md)、[05受控改稿](.scratch/chat-workbench/implementation-05.md)、[06生成恢复](.scratch/chat-workbench/implementation-06.md)、[08固定版本延展](.scratch/chat-workbench/implementation-08.md)，验收结果见[各工单](.scratch/chat-workbench/issues/)。
- **学习与资料库**：[计划资料学习](.scratch/plan-item-learning-loop/01-implementation.md)、[题集准备](.scratch/plan-item-learning-loop/02-implementation.md)、[评分恢复](.scratch/plan-item-learning-loop/04-implementation.md)、[资料库与记忆验收票](.scratch/library-rag-v1/issues/07-release-closeout.md)。
- **受控执行与多助手实现**：[Operation整理](.scratch/operation-module-refactor/implementation.md)、[独立身份](.scratch/multi-agent-refactor/01-implementation.md)、[持久委派](.scratch/multi-agent-refactor/02-implementation.md)、[有界并行](.scratch/multi-agent-refactor/03-implementation.md)。

旧版本的逐项实现经过可从Git历史查阅；当前交接不重复复制这些记录，也不保留旧分支领先数、旧测试命令或过时的运行中状态。
