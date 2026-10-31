<div align="center">
  <img src="apps/desktop/src-tauri/icons/128x128.png" width="88" height="88" alt="KnowRealm 应用图标" />
  <h1>KnowRealm-AI</h1>
  <p><strong>本地优先的个人学习与 AI 工作台</strong></p>
  <p>收集学习材料，整理知识，让 AI 协助完成学习任务。</p>
  <p>
    <a href="#功能概览">功能概览</a> |
    <a href="#界面预览">界面预览</a> |
    <a href="#快速开始">快速开始</a> |
    <a href="#开发指南">开发指南</a>
  </p>
</div>

KnowRealm-AI 面向学生、程序员、职场人士和终身学习者，将录音、音频、文档、网页和随手记录汇集到同一个桌面工作台，转化为可编辑、可追溯的学习内容。你可以按课程组织材料、基于资料提问，也可以通过自然语言让 AI 助手执行任务。

无需注册账号，学习数据保存在本机可查看、可迁移的目录中。当前主要面向 Windows 桌面端，项目仍在持续开发与验收，进展见 [PROJECT_PROGRESS.md](PROJECT_PROGRESS.md)。

## 功能概览

| 功能         | 可以做什么                                                                                                     |
| ------------ | -------------------------------------------------------------------------------------------------------------- |
| 统一捕获     | 课堂录音、导入音频与文档、粘贴文本、闪念速记和网页剪藏                                                         |
| 内容整理     | 将材料转写或解析为正文，生成总结，经确认后形成知识点、习题、待办和复习资料                                     |
| 知识空间     | 按课程和学习场景组织记录，查看课程概念图谱与知识关联                                                           |
| 资产库与搜索 | 集中浏览资料来源、学习记录和已确认资产，筛选、归类并搜索本地内容                                               |
| AI 对话      | 在指定资料范围内提问，查看回答引用并返回来源；可选开启联网搜索                                                 |
| Agent 执行   | 让通用助手查询或创建课程、添加文本记录、制定和调整学习计划，按授权方式执行并返回结果；知识助手专注只读资料问答 |
| 练习与复习   | 生成习题、进行模拟测试、整理复习资料，并跟踪学习证据与概念掌握情况                                             |
| 桌面体验     | 明暗主题、中英文界面、全局搜索、速记快捷键和托盘常驻                                                           |

典型学习流程：**捕获材料 → 转写或解析 → 总结与确认 → 知识点、练习与复习 → 检索和问答**。

## 界面预览

### 知识空间（深色主题）

按职业技能、学业学习和兴趣自学组织课程，支持轨道、列表和卡片视图。

![KnowRealm 知识空间深色主题桌面截图](img/desktop/PixPin_2026-10-30_15-00-47.png)

### 资产库（浅色主题）

在同一工作区浏览文档、音频、学习记录与学习资产，并按课程和类型筛选。

![KnowRealm 资产库浅色主题桌面截图](img/desktop/PixPin_2026-10-30_15-01-41.png)

> [!NOTE]
> 截图中的部分统计、学习进度和音频波形为界面示意，应用内有相应标注。

## 快速开始

以下为 Windows x64 的源码运行方式。

### 1. 准备环境

| 工具                     | 要求                                                                                 |
| ------------------------ | ------------------------------------------------------------------------------------ |
| Git、PowerShell          | 使用 PowerShell 7 执行仓库检查脚本                                                   |
| Node.js、pnpm            | 推荐 Node.js 24 和 pnpm 11.2.2，与当前 CI 保持一致                                   |
| Python、uv               | Python 3.12 及以上，推荐 3.13；使用 uv 管理后端依赖                                  |
| Rust 与 Windows 构建环境 | Rust 稳定版 MSVC 工具链、Visual Studio Build Tools 的 C++ 桌面开发组件及 Windows SDK |
| WebView2 Runtime         | 用于运行 Tauri 桌面界面                                                              |

### 2. 安装并启动

在 PowerShell 中执行：

```powershell
git clone https://github.com/youyu-youth/KnowRealm-AI.git
cd KnowRealm-AI

pnpm install --frozen-lockfile
uv sync --frozen --directory backend

pnpm --filter @knowrealm/desktop tauri dev
```

首次启动会自动下载并校验音频处理工具 FFmpeg，需要网络连接。启动命令会同时拉起桌面窗口、前端界面和本地后端，无需单独部署服务器。

### 3. 配置需要的 AI 服务

完成首次启动向导后，在设置中按需配置：

| 服务           | 配置内容                                | 用途                                      |
| -------------- | --------------------------------------- | ----------------------------------------- |
| 大语言模型     | OpenAI 兼容接口地址、模型名称和 API Key | AI 对话、总结、知识点、习题及学习计划生成 |
| 腾讯云语音识别 | SecretId、SecretKey 等凭据              | 录音和导入音频转文字                      |
| Tavily（可选） | API Key                                 | AI 对话中的联网搜索                       |

可以先导入 TXT、Markdown、PDF 或 DOCX 文档，或粘贴一段文本，再尝试生成总结和基于资料提问。扫描版 PDF 的文字识别（OCR）暂不支持。

> [!IMPORTANT]
> 本地优先指学习数据存储在本机。使用在线 AI、语音识别或联网搜索时，相应内容会发送至所配置的服务商，并可能产生服务费用，请按应用提示确认外部处理。

## 数据存储

默认数据目录为 `%USERPROFILE%\KnowRealm`，可在应用设置中打开或迁移，也可使用数据导出与恢复功能。

```text
KnowRealm/
├── knowrealm.db     学习记录、资产与任务数据
├── files/           原始材料及业务文件
├── config/          应用设置与服务商配置
├── cache/           处理缓存
├── exports/         导出文件
└── backups/         备份文件
```

## 开发指南

### 技术与目录

| 部分       | 主要技术                                                       |
| ---------- | -------------------------------------------------------------- |
| 桌面界面   | Tauri 2、React 19、TypeScript、Vite、Tailwind CSS 4、shadcn/ui |
| 本地后端   | Python、FastAPI、SQLAlchemy、SQLite                            |
| AI 与任务  | LangChain、LangGraph、Deep Agents，以及本地持久化任务队列      |
| 检索与解析 | SQLite FTS5、jieba、PyMuPDF、python-docx、FFmpeg               |

桌面应用负责启动和管理本地后端；页面与 Agent 共用业务服务和受控操作入口，数据统一写入本地目录。

```text
KnowRealm-AI/
├── apps/desktop/       桌面界面与 Tauri 原生功能
├── backend/            本地 API、AI 能力与后台任务
├── packages/api-types/ 前后端共享的接口类型
├── scripts/            仓库检查与验证脚本
├── docs/               需求、数据模型、技术方案与架构决策
└── img/desktop/        README 桌面应用截图
```

### 常用命令

以下命令均在仓库根目录执行：

```powershell
# 启动完整桌面应用
pnpm --filter @knowrealm/desktop tauri dev

# 检查并构建前端
pnpm --filter @knowrealm/desktop build

# 运行当前改动对应的代码规范与类型检查
pwsh -NoProfile -File scripts/check-changed.ps1

# 顺序运行前后端全量测试
uv run --frozen --directory backend python -m scripts.run_tests all

# 后端接口变更后重新生成共享类型
pnpm --filter @knowrealm/api-types generate

# 检查接口类型是否与后端一致
pnpm --filter @knowrealm/api-types check
```

更多验证要求见 [验证与基点复测](docs/agents/validation.md)，分模块说明见 [桌面端开发说明](apps/desktop/AGENTS.md) 与 [后端开发说明](backend/AGENTS.md)。

## 项目文档

- [项目进度与已知问题](PROJECT_PROGRESS.md)
- [功能需求基线](docs/KnowRealm-AI-功能需求基线-v2.8.md)
- [功能升级与扩展设计](docs/knowRealm-AI-功能升级与创新扩展设计.md)
- [技术栈与项目结构](docs/技术栈设计与审查-v4.6.md)
- [数据模型](docs/KnowRealm-AI-数据模型-v3.1.md)
- [领域术语](GLOSSARY.md)
- [架构决策记录](docs/adr/)
