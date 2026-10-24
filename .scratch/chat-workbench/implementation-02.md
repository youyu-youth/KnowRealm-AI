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

统一入口：`uv run --frozen --directory backend python -m scripts.run_tests ...`。以下目录相对仓库根，均不提交临时文件。

| 范围 | 状态 | 证据 |
| --- | --- | --- |
| A/B/C 重排、删 B、API 新增 D、不复用身份、保存幂等、旧修订写拒绝、重启恢复、并发批准与正式条目关联 | PASS | `backend/tests/test_plan_editing.py`，首次 RED `.pytest-tmp-runs/20261024T061158Z-6d1146eb/backend`；首次 GREEN `.pytest-tmp-runs/20261024T061449Z-4d4d40eb/backend` |
| 计划编辑、学习计划、工作台、批量执行及错误码相关 72 项 | PASS | `.pytest-tmp-runs/20261024T064414Z-a0564786/backend`，含真实 API/生产迁移 SQLite、实际 ChatTurn Worker、历史恢复、旧提案、备份导出导入与非空库保护；模型仅在供应商边界替换 |
| 保存失败保留及重挂载重试、迟到旧读取、重载期间新输入、外部窗口批准四项 | PASS | `.pytest-tmp-runs/20261024T064955Z-6e5c4e39/frontend`；jsdom + MSW，不代表原生桌面 |
| 范围 ESLint、Prettier、双 TypeScript、构建、Ruff 与 Pyright | PASS | `.tmp/02/check-changed-final.log`；最终源码再次检查见 `.tmp/02/check-changed-stable.log` |
| 契约一致性 | PASS | `pnpm --filter @knowrealm/api-types check` |
| 最终前后端全量 | NOT_RUN | 评审修复后按统一 `all` 入口执行，结果在收尾时补齐 |

原先确认时编辑载荷的回归已适配为真实保存后绑定修订确认，未移除其日期、目标和引用校验断言。批量执行夹具只适配学习计划确认接缝，不改变其他提案的确认方式。

## 代码评审

按 `code-review` 技能，以开工基点分别进行 Standards 与 Spec 评审。Standards 最初发现重载新输入被清除、迟到 GET 覆盖保存、惰性创建伪称原稿三项；Spec 发现未打开的新提案可绕过修订确认一项。均已修复并补对应回归。额外复核的外部窗口批准展示已补重取、匹配状态后展示及组件回归。两轴复核均已闭合，无已知未修复阻塞项。

## 隔离浏览器及原生验收

- 使用本票独立数据目录 `.tmp/02/review/data`、API `43138` 和前端 `1438`。Browser Use doctor 显示 daemon/连接不可用，使用本机已安装的 Playwright 独立无头 Chromium；官方 Tauri mock 只替换 IPC/窗口外壳，不替换业务 API。
- 服务端测试数据经生产课程/目标 API、`confirm_plan` Tool 与领域提案入口创建，浏览器操作真实保存 API/SQLite，未配置或调用真实模型。原目录和设置不改动。
- 浏览器预检 PASS：`.tmp/02/review/preflight/result.json`。编辑 C/A/B 后删 B、改日期与时长、切换对话及刷新恢复 PASS：`.tmp/02/review/edit-result.json`；固定身份与修订见同目录 `seed.json` / `expected.json`。
- API 进程重启、四主题各三组中英/字号/窄窗组合、所有对象操作按钮几何、末项操作到确认的实际 Tab/Shift+Tab、键盘批准及重复确认全部 PASS，15 项结果见 `.tmp/02/review/resume-result.json`，截图同目录。已人工复核亮色宽窗和暗墨英文窄窗截图，控件与焦点可达；其余矩阵以几何和截图留证，不能代替全部组合的人工视觉复核。末次移除了旧“确认后才保存”提示，保存/批准状态保持明确。
- 与构建并行时曾出现页面 load 30 秒超时，失败证据保留于 `.tmp/02/review/resource-contention-resume.json` / `.png`；隔离重跑前显式恢复夹具语言，另一轮定位器失败保留于 `language-fixture-resume.json` / `.png`。最终独立复跑沿用原超时并通过，未放宽时限或把失败记录改为通过。
- 真实 Worker 的 RUNNING 阶段明确拒绝另一份旧草稿，独立 Run 未取消且生成 Job 继续执行并生成可确认的新草稿：`.pytest-tmp-runs/20261024T065441Z-9965f4dd/backend`，模型仅替换供应商输出。
- 真实模型：NOT_RUN。真实 Tauri/WebView2：NOT_RUN。Windows 125%、150%、200% 系统缩放：分别 NOT_RUN；浏览器视口/字号不替代系统缩放。

人工原生步骤：在独立数据目录生成 A/B/C，记录 API 条目身份；界面重排为 C/A/B、删 B、改日期和时长，确认保存状态后发送无关消息、切换、关闭、重启；确认 A/C 身份及关联不变，批准并重试取得同一计划。在第二窗口保存新修订，旧窗口保存/批准应拒绝覆盖；分别验证明确放弃、另做方案和历史恢复。各主题、中英、字号、窄窗及实际 Tab 路径独立观察，125%/150%/200% 分开留证。新增 D 的本票验收通过公开 API 完成，界面新增不作为本票前置。

## 环境清理

本票 API `43138` 和前端 `1438` 已关闭，端口无监听；保留失败和成功证据，不提交临时脚本、日志、数据库或截图。未更改日常数据目录、供应商预算或系统缩放。
