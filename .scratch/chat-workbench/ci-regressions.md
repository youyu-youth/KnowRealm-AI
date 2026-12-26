# 聊天/工作台关键业务回归 CI 接线

日期：2026-10-26；本轮开工提交 `13c2c4200bfccf9b7c8393af7963b0ddd9fe2ae0`，工作区干净。

- 在现有 `.github/workflows/check.yml` 的 `checks` job 中增加路径判断、前后端关键回归和失败日志上传，不添加依赖或业务实现。具体路径与测试文件由工作流维护。
- 复用原 Git 基点、统一测试入口及已有用例，前后端串行；前端失败仍执行后端，任一失败保持 job 红灯。文档改动跳过，删除和重命名保留原路径；Git 收集失败直接失败。
- `scripts/test-ci-chat-regressions.ps1` 直接执行工作流实际判断代码，18 类路径 × 3 类基点及 Git 失败传播，共 55 个判定场景通过。按 Actions 的 PowerShell 退出包装复验通过；自检显式以 0 结束，避免模拟失败残留退出码误伤 CI。
- YAML 解析及接线检查通过：11 个已有测试路径均存在，前后端及诊断步骤顺序正确，失败后继续执行条件和原手动全量入口保留。真实 Git 对本票开工基点前的工作台实现差异判定 `chat=true`。
- 前端按工作流原命令运行：7 文件、109/109 通过；`.pytest-tmp-runs/20261026T035538Z-c2ef29c2/frontend`，`result.json` 为 PASSED。
- 后端按工作流原命令运行：6 文件、95/95 通过；`.pytest-tmp-runs/20261026T035745Z-7081ffe7/backend`，`result.json` 为 PASSED。
- 两套回归总耗时约 5 分钟，不包含 CI 安装和构建时间。范围检查脚本对本轮 YAML/PowerShell/文档改动无适用 TS/Python 文件，未调用业务类型检查器；`git diff --check` 通过。
- 验证仅为本机执行。未 push、未运行远端 Actions、未修改分支保护。未重跑全量；04 实施工单的原全量红灯保持，不能由本次范围回归替代。真实模型、Tauri/WebView2 和系统缩放不在 CI 接线验收范围。
- `docs/agents/validation.md` 与 `PROJECT_PROGRESS.md` 已同步当前接线，临时运行日志不提交。
