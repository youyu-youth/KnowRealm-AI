# 将 main 首发改动合入工作台分支

- 目标分支：feat/extend-dev-10-workbench，合并前提交 7c05e7d9618235559670eb51cb8619c078669969。
- 合入 main：ba3766600cc9c23ccf09b3263cdc0e128c4f6dd9，包含 a22feb5 的打包连接和 ba37666 的发布验收记录。
- 使用普通合并保留双方提交历史，不修改 v0.1.0 标签或已发布附件。

## 合入内容

- apps/desktop/package.json 新增 prepare:sidecar 和 release:msi，保留工作台已有依赖与命令。
- prepare-sidecar.ps1 与 tauri.release.conf.json 增加后端运行时、迁移和数据文件的发布打包入口，复用现有 FFmpeg 配置。
- sidecar.rs 正式版直接执行后端程序；开发模式保留 python -m app.server。
- backend/pyproject.toml 与 uv.lock 增加 PyInstaller 构建工具，不改变原有业务依赖版本。
- 合入首版发布工单、实施记录和发布说明。
- 唯一冲突为 PROJECT_PROGRESS.md 首行：保留工作台现状与原正文，补充首版发布事实，并区分数据库57的已发布版本与数据库63的开发分支。

## 验证

- PASS：cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml --lib sidecar::tests，4 项通过，开发模式启动路径编译通过。
- PASS：scripts/check-changed.ps1，前端全量 ESLint、源码 Prettier、TypeScript 与生产构建；后端 Ruff、格式、Pyright 均通过。
- PASS：package.json 与发布配置 Prettier、PowerShell 打包脚本语法检查。
- PASS：合并前后前端 dependencies/devDependencies、后端业务依赖列表及所有既有锁定版本一致；仅增加发布命令与构建工具。
- 日志：.scratch/release-v0.1.0/.tmp/merge-validation/，临时日志不提交。
- NOT_RUN：完整业务测试、本分支 MSI 打包及真实桌面/模型/系统缩放。首版旧提交的安装验收不能替代本分支验收。
- 本次仅创建本地合并提交，未推送开发分支；main 仍为 ba37666，v0.1.0 仍指向 a22feb5。
