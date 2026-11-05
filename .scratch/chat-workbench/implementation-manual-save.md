# 工作稿手动保存与离开保护

日期：2026-11-05。依据用户确认的“工作稿手动保存与离开提醒”方案实施；本记录替代10、11号记录中关于工作稿自动保存的旧行为说明，不改变两票其他验收结论。

## 当前行为

- 工作台及独立文稿页的标题、正文仅通过“保存”、编辑器内Ctrl+S或离开弹窗显式保存；新建仍创建空白工作稿。
- 显示未保存、保存中、已保存、保存失败；输入、失焦、预览、折叠和隐藏不提交。恢复到保存前内容会清除修改标记，保存中的新输入继续保留为未保存。
- 单稿关闭提供保存并关闭、不保存、取消；换稿、切换聊天或页面及退出应用对全部未保存稿合并提醒。Esc、弹窗关闭及取消均中止离开；保存失败或仍有修改时停留，多稿部分成功不重复提交已成功稿件。
- 不保存清理共享未保存缓存，重新打开显示已保存版本。取消保存中的离开请求时，不再提交后续稿件；已经发出的保存请求仍会完成，但不会继续离开。
- 复用文稿保存API、修订检查及缓存刷新；通用草稿逻辑默认为原有自动保存模式，计划草稿和批量草稿不变。录音、速记退出保护继续生效，收起到托盘不触发保存提醒。
- 没有后端、数据库或Agent Tool改动。此次调整只涉及人工编辑输入的保存时机；Agent继续使用既有受控业务入口，不读取前端未保存缓存。

## 验证

- 开工基点：`4d241e66fda33b53132c60b31ecb1e166e1952f9`，未提交工作区。开工已有的前后端AGENTS.md改动未修改。
- 最终相关回归：`uv run --frozen --directory backend python -m scripts.run_tests frontend src/features/documents/DocumentLeave.test.tsx src/features/documents/DocumentEditor.test.tsx src/features/workbench/ChatWorkbench.test.tsx src/features/workbench/DurablePlanDraft.test.tsx src/features/workbench/DurableBatchDraft.test.tsx src/components/layout/AppShell.lifecycle.test.tsx src/i18n/locales.test.ts`。7文件42项通过，报告位于根目录`.pytest-tmp-runs/20261105T042553Z-c6b21329/frontend/`。
- 覆盖未触发保存、手动保存、保存中输入、双视图同步、恢复原内容、500/409失败保留与重试、关闭/取消/Esc/弹窗关闭、放弃后重开、多稿部分失败、保存期间取消、真实路由换稿与离开、桌面退出及原有录音/速记保护；HTTP和桌面事件在组件测试中使用替身，不代表真实供应商。
- `pwsh -NoProfile -File scripts/check-changed.ps1`通过：改动范围ESLint、Prettier、两份TypeScript检查和Vite构建。日志`.tmp/manual-save/check-changed.log`；构建仍提示大包体积，本次不做无关拆包。
- 单独检查交接文档时，PROJECT_PROGRESS.md的Prettier检查提示表格格式；开工基点原文在相同检查中同样退出1，证据`.tmp/manual-save/progress-format-baseline.log`。本次只改对应进度行，不重排无关表格；新增实施记录的格式检查通过。
- 真实API、SQLite及Tauri/WebView2：复用11号独立debug壳并加载当前Vite源码，使用本轮独立数据目录`.tmp/manual-save/data`，无Tauri或HTTP替身。标题/正文不自动提交、Ctrl+S、关闭取消与放弃后重开、页面切换取消与保存、真实窗口关闭取消及保存后退出均通过。
- 六主题及中英、S/M/L字号组合：外观核对、弹窗按钮几何、截图复核通过；实际Tab、Esc、初始焦点和取消后焦点返回通过。报告`.tmp/manual-save/native-result.json`，截图`theme-0.png`至`theme-5.png`。保存结果通过公开API核对。
- 复验曾在启动导航时发生一次10秒超时，截图显示“正在打开工作区”；确认独立窗口和sidecar就绪后同脚本重跑通过。原失败保留于`.tmp/manual-save/native-startup-failure.json`及`failure.png`，未增加等待上限或修改业务代码绕过。
- 测试窗口已正常退出，独立测试应用的desktop.json已恢复并按字节核对，临时连接令牌文件已删除；见`.tmp/manual-save/cleanup.json`。日常应用和其数据未切换。测试脚本、数据库、截图及日志保留在忽略目录，不纳入提交。

## 验证边界

- 没有运行完整前后端测试，不改变项目交接中已登记的历史失败结论。
- 未重新打包安装版，未做Windows系统缩放、中文输入法及强制结束进程恢复验收；未保存内容仅在当前进程内，崩溃或强制结束后无法恢复。
- 无需模型调用，没有进行真实模型验收。共享草稿缓存和保存动作的改动以本轮相关回归为准，证据源码摘要见`.tmp/manual-save/source-manifest.json`。
