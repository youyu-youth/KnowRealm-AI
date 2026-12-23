---
version: beta
name: KnowRealm-AI Desktop
description: 编辑式知识工作台：暖灰环境、纸白内容、深青操作；本文件定义待实施的设计目标
colors:
  canvas: '#EEEEE8'
  sidebar: '#E7E9E3'
  paper: '#FCFCF9'
  surface-subtle: '#F0F1EB'
  surface-strong: '#E0E5DC'
  surface-raised: '#FFFFFF'
  surface-overlay: '#FFFFFF'
  border-subtle: '#D9DED4'
  border-control: '#778273'
  border-strong: '#A6AFA1'
  ink: '#303730'
  ink-strong: '#202820'
  neutral-foreground: '#495447'
  text-muted: '#626760'
  text-faint: '#898F85'
  focus: '#315DCA'
  learning: '#28665E'
  learning-foreground: '#245B54'
  learning-soft: '#E0EDE6'
  primary: '#28665E'
  primary-foreground: '#FFFFFF'
  primary-hover: '#20574F'
  primary-pressed: '#19483F'
  dialog-button-secondary: '#F0F1EB'
  dialog-button-secondary-hover: '#E0E5DC'
  category-document: '#365F93'
  category-outline: '#63578D'
  category-reference: '#896020'
  category-practice: '#984C68'
  surface-conversation: '#EDF0EA'
  surface-reference: '#F8F0DE'
  reference-foreground: '#66502A'
  info-foreground: '#315F8B'
  info-soft: '#E7EEF5'
  success-foreground: '#36682E'
  success-soft: '#E8F0E1'
  warning-foreground: '#80550E'
  warning-soft: '#F7EDDA'
  danger: '#A43843'
  danger-soft: '#F8E8E9'
  dark-canvas: '#131713'
  dark-sidebar: '#181D18'
  dark-paper: '#1D231E'
  dark-surface-subtle: '#272F28'
  dark-surface-strong: '#344036'
  dark-surface-raised: '#252D26'
  dark-surface-overlay: '#2A342C'
  dark-border-subtle: '#3D493E'
  dark-border-control: '#8B9989'
  dark-border-strong: '#687865'
  dark-ink: '#DCE3D8'
  dark-ink-strong: '#F1F4ED'
  dark-neutral-foreground: '#C0CBBB'
  dark-muted: '#B2BEAC'
  dark-faint: '#7D8B78'
  dark-focus: '#A8C2FF'
  dark-learning: '#9AD4C4'
  dark-learning-foreground: '#B8E3D5'
  dark-learning-soft: '#2B443A'
  dark-primary: '#9AD4C4'
  dark-primary-foreground: '#172D25'
  dark-primary-hover: '#B3E2D4'
  dark-primary-pressed: '#82BEAC'
  dark-dialog-button-secondary: '#272F28'
  dark-dialog-button-secondary-hover: '#344036'
  dark-category-document: '#A8C5EF'
  dark-category-outline: '#C8BAEC'
  dark-category-reference: '#E2C080'
  dark-category-practice: '#E5AEC2'
  dark-surface-conversation: '#29322B'
  dark-surface-reference: '#383325'
  dark-reference-foreground: '#E1D1AC'
  dark-info-foreground: '#A8C5EF'
  dark-info-soft: '#293B4A'
  dark-success-foreground: '#B2D49E'
  dark-success-soft: '#2C3D29'
  dark-warning-foreground: '#EAC184'
  dark-warning-soft: '#413725'
  dark-danger: '#F0ACB5'
  dark-danger-soft: '#452E34'
typography:
  brand:
    fontFamily: Noto Sans SC Variable, Geist Variable, sans-serif
    fontSize: 1.125rem
    fontWeight: 650
    lineHeight: 1.4
    letterSpacing: normal
  context:
    fontFamily: Noto Sans SC Variable, Geist Variable, sans-serif
    fontSize: 1.25rem
    fontWeight: 600
    lineHeight: 1.4
    letterSpacing: normal
  content-headline:
    fontFamily: Noto Sans SC Variable, Geist Variable, sans-serif
    fontSize: 1.75rem
    fontWeight: 600
    lineHeight: 1.45
    letterSpacing: normal
  subsection:
    fontFamily: Noto Sans SC Variable, Geist Variable, sans-serif
    fontSize: 1.0625rem
    fontWeight: 600
    lineHeight: 1.45
    letterSpacing: normal
  reading:
    fontFamily: Noto Sans SC Variable, Geist Variable, sans-serif
    fontSize: 1rem
    fontWeight: 450
    lineHeight: 1.8
    letterSpacing: normal
  headline:
    fontFamily: Noto Sans SC Variable, Geist Variable, sans-serif
    fontSize: 1.5rem
    fontWeight: 600
    lineHeight: 1.35
    letterSpacing: normal
  section:
    fontFamily: Noto Sans SC Variable, Geist Variable, sans-serif
    fontSize: 1rem
    fontWeight: 600
    lineHeight: 1.45
    letterSpacing: normal
  body:
    fontFamily: Noto Sans SC Variable, Geist Variable, sans-serif
    fontSize: 0.875rem
    fontWeight: 450
    lineHeight: 1.6
    letterSpacing: normal
  body-dense:
    fontFamily: Noto Sans SC Variable, Geist Variable, sans-serif
    fontSize: 0.8125rem
    fontWeight: 450
    lineHeight: 1.5
    letterSpacing: normal
  label:
    fontFamily: Noto Sans SC Variable, Geist Variable, sans-serif
    fontSize: 0.75rem
    fontWeight: 500
    lineHeight: 1.45
    letterSpacing: normal
rounded:
  xs: 4px
  sm: 6px
  md: 8px
  lg: 10px
  xl: 12px
  full: 9999px
spacing:
  xxs: 2px
  xs: 4px
  sm: 8px
  md: 12px
  lg: 16px
  xl: 24px
  2xl: 32px
  sidebar: 14rem
  titlebar: 2.25rem
  content-gutter: 24px
  control-height: 2rem
  row-height: 2.5rem
components:
  button-primary:
    backgroundColor: '{colors.primary}'
    textColor: '{colors.primary-foreground}'
    typography: '{typography.body}'
    rounded: '{rounded.sm}'
    height: '{spacing.control-height}'
    padding: 0 12px
  button-primary-hover:
    backgroundColor: '{colors.primary-hover}'
    textColor: '{colors.primary-foreground}'
  button-primary-active:
    backgroundColor: '{colors.primary-pressed}'
    textColor: '{colors.primary-foreground}'
  button-secondary:
    backgroundColor: '{colors.surface-subtle}'
    textColor: '{colors.ink}'
    rounded: '{rounded.sm}'
    height: '{spacing.control-height}'
    padding: 0 12px
  button-ghost:
    backgroundColor: transparent
    textColor: '{colors.ink}'
    rounded: '{rounded.sm}'
    height: '{spacing.control-height}'
    padding: 0 8px
  input:
    backgroundColor: '{colors.paper}'
    textColor: '{colors.ink}'
    rounded: '{rounded.sm}'
    height: '{spacing.control-height}'
    padding: 0 10px
  nav-selected:
    backgroundColor: '{colors.learning-soft}'
    textColor: '{colors.learning-foreground}'
    rounded: '{rounded.sm}'
    padding: 8px 12px
  status-success:
    backgroundColor: '{colors.success-soft}'
    textColor: '{colors.success-foreground}'
    typography: '{typography.label}'
    rounded: '{rounded.xs}'
    padding: 2px 6px
  object-card:
    backgroundColor: '{colors.surface-raised}'
    textColor: '{colors.ink}'
    rounded: '{rounded.md}'
    padding: 16px
  context-panel:
    backgroundColor: '{colors.paper}'
    textColor: '{colors.ink}'
    padding: 16px
---

# KnowRealm-AI Desktop 设计规范

## Overview

**Creative North Star: "编辑式知识工作台"**

KnowRealm 是本地优先的个人学习与工作 Agent 工作台。用户在同一窗口捕获材料、阅读来源、整理知识、编辑文稿、练习，并通过对话发起受控任务。设计围绕当前内容安排空间，让任务、来源和下一步动作清楚可见。

默认明亮主题采用暖灰环境、纸白工作面、墨色文字和深青操作色；默认暗黑主题采用略带暖绿的炭灰层次和浅青操作色。温度来自材料与阅读节奏，不来自纸张纹理、装饰网格或仿真书页。导航紧凑，正文舒展，只有需要比较的信息才同时展开。操作区遵循 Operate，长文遵循 Read。

**Key Characteristics:**
- 内容主导：当前文稿、计划或资料获得主要空间，导航与工具退后。
- 颜色有职责：深青表示操作与选择，冷蓝表示键盘焦点，类别与业务状态独立。
- 容器有边界：连续工作面、独立对象卡和临时浮层采用不同结构。
- 精致来自对齐、字重、状态与可发现操作，不增加与任务无关的装饰。

本文件于 2026-11-15 经用户选定方向后重构。frontmatter 是默认明暗主题的**目标配方**，不是当前生产 CSS 的提取结果；`.impeccable/design.json` 是同一目标的工具扩展与组件样例。生产页面尚须逐页迁移，不能据此声称已实现或通过原生验收。

必须遵守业务真实、权限、可访问性和六主题合同；尺寸与布局是默认值，可按任务调整并验证。本次选定的视觉规则优先于 PRODUCT.md 中旧的“内容不可有外框圆角”描述；PRODUCT.md 只用于产品约束，业务事实以当前代码、AGENTS.md 和 PROJECT_PROGRESS.md 为准。旧 `design-workspace-preview.html`、`knowledge-space-preview.html` 尚未迁移，不作为本版目标视图。

参考实际工作界面的组织方法：[Linear 视图配置](https://linear.app/docs/display-options)用于列表密度与信息取舍，[Capacities](https://docs.capacities.io/reference/user-interface)用于内容与检查器分工，[Heptabase](https://wiki.heptabase.com/user-interface-logic)用于当前对象与上下文工具的关系。参考核对日期为 2026-11-15；不复制品牌或引入其未实现能力。

## Colors

### 材料、操作与状态

颜色值只定义在 frontmatter。表中角色共同形成一个视觉系统，不要求每屏展示全部色阶。

| 角色 | 使用位置 | 边界 |
| --- | --- | --- |
| canvas / sidebar | 窗口环境 / 导航环境 | 暖灰退后，不给所有区域铺同一种白 |
| paper | 连续阅读、编辑、列表工作面 | 正文主要材料，允许大面积使用 |
| surface-raised / surface-overlay | 独立对象 / 临时浮层 | 区分对象边界与临时层级 |
| surface-subtle / surface-strong | hover、轻工具区 / pressed、分组强调 | 不替代 selected，不给静态卡片添加 hover |
| ink-strong / ink / text-muted | 标题 / 正文 / 必要元数据和 placeholder | 不通过整组 opacity 制造层级 |
| primary / primary-foreground | 当前任务的最高权重动作 | 默认深青实底，不把所有工具按钮染青 |
| learning-soft / learning-foreground | 持续选中的背景和文字 | 同时以字重或选中标记表达，移开鼠标后保留 |
| focus | 键盘焦点环 | 独立冷蓝，不用于完成状态或类别 |
| category-document / outline / reference / practice | 文稿蓝 / 计划紫灰 / 引用赭色 / 练习莓色 | 仅小图标、类型文字、图例；不染整张内容卡 |
| info / success / warning / danger | 处理中 / 完成 / 待确认 / 失败 | 同时提供文字与图标；不改变业务生命周期 |

`learning` 保留既有命名，表示选择与操作强调，不表示掌握度；无需为换名增加一层变量。进度数值与成功勾选使用真实状态色，当前对象使用轻选择面，焦点叠加冷蓝轮廓，三者可同时出现。类别色允许与状态色并存，但不能仅靠色相区分含义。

用户消息使用 `surface-conversation` 与 `ink`；来源示例使用 `surface-reference` 与 `reference-foreground`。引用链接保留下划线或明确的链接外观。`text-faint` 仅用于非必要装饰，不承载说明、时间、placeholder 或状态。

`border-subtle` 用于结构分隔；`border-control` 用于必须靠轮廓识别的输入和控件。普通文字及状态文字至少 4.5:1，大文字和必要图形至少 3:1；控件轮廓相对相邻材料至少 3:1。focus 为 2px 实色轮廓，offset 2px，选中和实色按钮周围仍清楚；不得降低焦点透明度。

默认状态软底采用 frontmatter 的实色配方，不再以统一百分比机械混色。状态文字在 soft、paper、raised、overlay 上均需合格。禁用采用 `surface-subtle` 与可读的 `text-muted`，去掉主动作强调，不整体降低 opacity；需要理解的原因在附近或可访问提示中提供。

### 六主题与实现映射

保留 LIGHT、DARK、SYSTEM，以及 LIGHT_DEFAULT、LIGHT_SAGE、LIGHT_RETRO_WARM、DARK_DEFAULT、DARK_INK、DARK_TOKYO_NIGHT 六个主题 ID。SYSTEM 跟随系统，各模式记忆自己的主题。默认两主题采用本版配方；青灰、暖黄、墨蓝、Tokyo Night 保留自身色相与材料气质，只对齐角色、状态和对比度，不硬套深青色值。

所有主题覆盖默认、hover、pressed、selected、focus、disabled、loading、error、浮层、图表和拖放。切换立即完成，不重挂载页面、不清空输入、不白闪；保存失败回到最后确认的偏好并提供重试。Windows forced-colors 尊重系统色，保留焦点、选中与错误轮廓，不全局禁用系统颜色调整。

| 目标角色 | 现有实现入口 | 迁移方式 |
| --- | --- | --- |
| canvas、paper、surface-*、border-subtle/strong、ink、ink-strong | `styles/theme.css` 同名变量 | 在六主题中分别核对；全局背景仍映射 paper |
| primary、primary-hover、primary-foreground | `--primary`、`--primary-hover`、`--primary-foreground` | 复用 Button；pressed 按本版配方补齐，禁止业务组件硬编码 |
| neutral-foreground、text-muted、text-faint | `--ink-neutral`、`--ink-muted` / `--muted-foreground`、`--ink-faint` | 统一实际文字用途，不另造页面灰色 |
| border-control、focus | `--input`、`--focus` / `--ring` | 修正轮廓与焦点，不加深所有装饰边框 |
| learning、learning-soft、learning-foreground | `--learning`、`--learning-soft`；选中文字按用途补映射 | 选中背景与文字成对，不复用主按钮白字 |
| danger、info/success/warning-* | `--destructive` 与既有同语义变量 | 状态前景和软底成对，缺少角色才补变量 |
| 类别、对话、引用材料 | 现有 `library-format-*`、`chat-*` 等领域变量 | 保留有业务意义的分类，通用材料逐步映射，不能借机改类型含义 |
| 工作台选择与环境 | `workbench-*` | 环境映射 canvas，选中映射 learning；取消整条深绿卡头的默认选中配方 |
| 字体、间距、圆角 | `styles/tokens.css` 的 `@theme` | 使用 rem 和现有命名；当前 xl 为 10px，目标 xl 为 12px，需显式迁移 |

`theme.css` 定义主题值，`tokens.css` 定义设计令牌与映射，`globals.css` 负责基础样式，`animations.css` 负责 keyframes。局部 today、course、library、inbox 配方逐步归并共享角色，不一次重写全产品。frontmatter 的 `dark-*` 是对应默认暗色值；`dark-muted` 与 `dark-faint` 分别对应 text-muted 与 text-faint。

## Typography

沿用打包的 Noto Sans SC Variable 与 Geist Variable，通过 `--font-sans` 使用，不新增在线字体。中文字距为 normal，普通界面不用展示衬线或等宽字体；代码、公式、文稿内容按其语义排版。以下 px 以根字号 16px 为参考，实现采用 rem 并跟随应用字号。

| 用途 | 字号 / 字重 | 行高 |
| --- | --- | --- |
| 页面标题 / 紧凑工作台标题 | 24px / 600；20px / 600 | 1.35；1.4 |
| 内容标题 / 分区标题 | 28px / 600；16–17px / 600 | 1.45 |
| 常规操作 / 密集列表 | 14px / 450；13px / 450 | 1.6；1.5 |
| 长文、题干、回答 | 16–18px / 400–450 | 1.7–1.8 |
| 元数据、快捷键 | 12px / 500 | 1.45 |

正文约 32–42 个汉字或 60–75 个拉丁字符宽，工作面外框与表格不限于正文宽度。标题上方留白大于下方，正文靠位置、字重和段间距建立层次。每个对象只有一个主标题；目录名称是定位标签，不能再在卡头、输入框、检查器重复同一醒目标题。

数字列、时间与比例用 tabular nums 并对齐，成绩附单位和分母。长标题优先两行，完整名称可在详情或 Tooltip 查看；正文、题干、错误和授权后果不得截断。不要缩字号补救面板过窄。

## Layout

### 主任务优先

沿用 AppShell 的侧栏或顶部导航、36px 标题栏、全局搜索、捕获入口与窗口控制。侧栏基线 224px，现有 64–360px 调宽范围保留；不承诺未实现的跨重启恢复。禁止同时叠加两套全局导航或重复捕获工具条。

内容边距默认 24px，紧凑工具区 12–16px，窄窗 16px；大屏最多常用 32px，不随屏幕无限放大。紧凑工具高 28–32px，标准控件 32–36px，列表行 36–44px，阅读面内边距 24–32px。视觉小控件的命中区仍至少 32×32px。

| 当前任务 | 主内容与辅助内容 | 优先收纳 |
| --- | --- | --- |
| AI 对话 | 连续消息流；有实际来源或授权任务时展开检查器 | 无内容检查器、低频工具说明；会话目录可收起 |
| 聚焦文稿编辑 | 单个连续编辑面；对话或来源只保留当前需要的一侧 | 会话历史目录、无内容检查器、其次对象目录；正文获得腾出的宽度 |
| 多对象浏览与计划比较 | 一个对象目录与可移动对象工作面；卡片按内容高度组织 | 会话目录、低频属性；打开单稿时可切回聚焦编辑 |
| 资产库 | 高频字段对齐的列表，或真实媒体预览网格；选中后就地预览 | 空预览、次要列、分类说明；不做同尺寸文字卡片墙 |
| 知识画布 | 真实关系与空间位置为主体，工具按需出现 | 属性检查器、辅助目录；只有实际画布才用定位网格 |
| 阅读与练习 | 连续正文或当前题目；来源、要求和匹配明细为辅助 | 历史轮次、过程明细；结果突出真实成绩和当前下一步 |
| 今日、知识空间、课程概览 | 行动或内容目录为主，概览为辅；允许约 2:1 分区 | 非必要统计与空概览，不以假数据填空 |
| 设置 | 分类导航与连续配置组 | 低频说明；不为每个字段包卡片 |

工作面宽度由当前任务决定，不将全局导航、会话目录、对象目录、编辑器、检查器五栏全部常驻。编辑时正文净宽以约 480px 为收纳检查线，长文优先争取 560–720px；该数值不是强制最小窗口尺寸。字号增大、英文长文本或工具换行时提前收纳。文稿仍可滚动，不能为保持首屏完整挤压内容。

| CSS 窗口宽度检查点 | 预期行为 |
| --- | --- |
| ≥1440px | 主任务加一个有用辅助区；确需比较且正文足够宽才增加一栏 |
| 1100–1439px | 优先收会话目录或无内容检查器，不先压缩编辑区 |
| 900–1099px | 导航图标化，目录按需打开；正文不足时改单任务视图 |
| <900px / 低高度 / 大字号 | 单主任务，明确切换对话、文稿、来源；工具低频项进入菜单 |

这些是检查点，不是仅靠 viewport 决定栏数的硬断点；以扣除导航后的容器宽度和实际内容判断。用户手动打开的面板在空间允许时保留；自动收纳不丢草稿、筛选、选中项和滚动位置，也不构成保存。收起面板后入口仍明确可达。

### 滚动与连续性

应用壳不滚动，工作区可收缩。阅读、设置与概览各有一个清楚的主滚动区；列表和预览确需独立浏览时才分别滚动，不给每张卡片制造内滚动。宽表格可局部横向滚动，窗口壳不得横向溢出。固定工具不遮挡焦点或引用定位目标。

返回按既有契约恢复筛选、位置与焦点；路由、服务数据和临时布局仍由现有层负责。新持久化、多窗口或自由画布能力须另立需求，设计规范不自动授权开发。

## Elevation & Depth

优先以材料、对齐和间距区分层次，再使用必要边界；阴影只表达浮起或拖动。阅读面保持安静，不铺纹理和点阵。

| 层级 | 配方 | 用途 |
| --- | --- | --- |
| 连续工作面 | paper，无闭合外框、无阴影；分栏可有单侧细线 | 文稿、设置、列表、上下文分组 |
| 独立对象 | surface-raised，1px border-subtle，8px 圆角，16px 内距 | 可移动计划、独立资产预览；内部不再嵌套同重量卡片 |
| 临时浮层 | surface-overlay，12px 圆角，对应浮层阴影 | 菜单、Popover、Dialog；暗色必要时加细边界 |
| 拖动预览 | 独立对象材料与浮层阴影，显示对象名和数量 | 仅拖动期间；静态对象不悬浮 |

亮色浮层阴影：`0 12px 32px rgba(24, 36, 28, 0.14), 0 2px 6px rgba(24, 36, 28, 0.08)`。暗色浮层阴影：`0 16px 40px rgba(0, 0, 0, 0.36), 0 2px 8px rgba(0, 0, 0, 0.24)`。常驻导航、检查器和连续工作面不加投影，不用发光、玻璃模糊或渐变装饰制造质感。

真实知识画布的网格仅用于位置判断，图谱线只表示真实关系；工作稿堆叠与普通阅读不铺网格。封面、缩略图、波形来自真实内容，不伪造材料或业务状态。

## Shapes

采用 4px 间距网格，2px 用于光学校正。按钮和输入 6px 圆角，独立对象 8px，较大预览和浮层 12px；连续分栏直角衔接。不要在嵌套层逐层加大圆角。状态标签 4px，头像与短筛选可全圆角，普通按钮不做长胶囊。

图标沿用 Lucide，普通 16px / 1.5px stroke，较大操作 18–20px；状态可用 16–18px / 2px。类型图标直接服务识别，不重复加彩色方形底座。装饰边界 1px，同一边界不叠双线、描边和阴影。

## Components

### 组件配方与状态

复用 Button、Input、Dialog、Sheet、DropdownMenu、AppTooltip、appToast、MarkdownContent 等已有组件；frontmatter 只规定目标材料与尺寸，不能直接当作生产组件已经支持的变体。侧车样例为纯 HTML/CSS 的设计预览，不提供真实业务行为。

| 组件 | 默认与状态配方 |
| --- | --- |
| 主按钮 | primary / primary-foreground，32px 高、6px 圆角；hover 与 pressed 分别使用对应色值，焦点独立；当前任务只保留一个最高权重动作 |
| 次按钮 / 工具按钮 | 次按钮默认 surface-subtle / ink，hover 与 pressed 为 surface-strong；Ghost 默认透明，hover 为 surface-subtle、pressed 为 surface-strong；Outline 只在轮廓有辨识作用时使用 |
| 输入框 | paper / ink，1px border-control，6px 圆角；持久标签，placeholder 用 text-muted；错误边界 danger，文字关联字段；focus 不改变尺寸 |
| 导航 / 列表选中 | learning-soft / learning-foreground，600 字重或明确标记；hover 为中性轻底，选中不变成整条深青标题；focus 可叠加 |
| 对象卡 / 检查器 | 对象卡单层闭合；检查器用连续标题与间距，不每组套卡；无内容时收纳，不常驻“即将支持”占位 |
| 浮层 / 菜单 | overlay 材料，贴近触发对象并避让边缘；关闭回到触发点；Popover 不冒充阻塞 Dialog |
| 状态标签 | 对应前景 / soft、12–13px、500 字重，短词与图标；不整卡染色，不用状态色装饰普通说明 |

| 状态 | 必须表达的反馈 |
| --- | --- |
| Hover / Pressed | 局部材料变化，无缩放或布局位移；静态对象不伪装可点击 |
| Selected / Focus | 持续选择与临时键盘焦点分开；Tab 顺序和视觉顺序一致 |
| Disabled / Loading | 禁用原因可理解；加载保持宽度，只禁用冲突操作，停止和返回仍可达 |
| Error / Partial | 就地说明影响与恢复，保留输入和已完成成果，不只发短暂 Toast |
| Drop allowed / denied | 合法位置显示插入线或目标轮廓与对象关系；非法位置显示不可投放及原因，不只用红绿区别 |

可点击控件用 pointer，编辑用 text，拖动用 grab/grabbing，调宽用 col-resize。正文保持可选中，只有应用工具区使用 user-select: none。图标按钮有可访问名称与 AppTooltip，hover 350–500ms 出现，键盘可发现；主要操作不藏在 hover 中。

### 工具、面板与弹窗

文稿管理（保存、历史、导出）与正文编辑（标题、列表、引用）分组；工具尽量一行，低频动作进入已有菜单，窄窗不堆多层大工具栏。当前对象只保留一个醒目标题，名称编辑与标题展示按状态切换。保存显示真实未保存、保存中、已保存、失败状态。

Dialog 仅用于需要阻塞判断或保护焦点的任务；标题、正文和操作区默认同一材料，24px 内距，窄窗16px。普通短弹窗用留白分组；长表单、固定操作区或明显语义转折可用必要的 1px 分隔。主按钮用实色，取消可用 Secondary/Outline，关闭用 Ghost；不要求所有按钮同重量。危险实色仅用于最终不可逆确认。

模态约束焦点，非模态按组件语义处理；Esc 关闭最上层可关闭浮层，不丢弃草稿。不可逆确认初始焦点放在安全动作，Enter 不意外执行破坏。菜单按查看、编辑、复制/导出、危险操作分组，只显示真实可用能力。

右键、行尾菜单和工具栏复用同一动作与权限；Shift+F10、菜单键或更多按钮提供等价入口。菜单不能被滚动容器裁切；关闭回原对象，删除后移到相邻项或集合标题。阅读与编辑保留复制、粘贴及原生文本菜单。

### 列表、拖拽与键盘

高频比较字段按列对齐，数字右对齐。打开与选择分开表达，双击只作加速路径。已有批量能力的集合支持 Ctrl 点选、Shift 范围选中与已选数量；Ctrl+A 限当前焦点集合，不截获文本全选。跨页或筛选变化明确范围，不默认“全部结果”。

拖拽只用于已有排序、移动和投放能力，提供抓手、对象预览、Esc 取消和键盘替代动作。松手仍走真实授权与确认，不在拖动过程中写入持久数据；取消、失焦、指针丢失或卸载清理临时反馈。必要时边缘自动滚动；分栏抓手支持键盘调宽、当前值和范围，沿用 SidebarResizeHandle 行为。

保留 Ctrl+K 与原生编辑快捷键、输入法组合行为；全局快捷键不覆盖输入编辑。列表箭头导航、Enter 打开，Space 的选择或预览含义按集合统一。所有主要动作键盘可达，快捷键在菜单或 Tooltip 就地显示；不为每个微操作新增命令。Tauri 标题栏、拖窗、窗口控制与退出保护沿用原生能力。

### Agent、异步与文案

Agent 与手动操作复用领域 Service 和受控执行入口，遵循 ADR-0026 与现有授权机制。确认呈现动作、目标、数量/范围、关键参数、改动和风险；页面选中、当前路由和模型推断不构成授权。已有授权覆盖时按真实合同执行，不为统一视觉增删确认。信息缺失先澄清，回执区分完成、跳过和失败并直达产物。

学习资产审核、Agent 授权、Run/Job 执行按各自生命周期呈现，不套统一四态。长任务区分已受理、执行中与终态；未知进度不编百分比，保存与完成必须有事实。切换聊天只关闭订阅，不等于取消；停止显示正在停止直至真实终态。流式回答按稳定块追加，上翻阅读不强拉到底，提供新内容入口。

来源、引用、时间和版本在用户判断时可见；真实成绩附评分分母，练习明确本轮要求与下轮修订。撤销、历史、恢复、跨重启布局只按已实现范围提供。纯视觉、导航、面板调宽不新建 Agent Tool；新增业务流程必须写明 Tool/API、参数、范围、权限和失败路径。

首次加载可局部骨架，刷新保留内容；本地操作即时给受理反馈，不能把“已受理”写成“已完成”。空态给当前范围与一个下一步，无筛选结果可清除筛选。复用 appToast，完成不抢焦点，错误和重要结果在原位可查，撤销期限以实际合同为准。

文案用具体动词和现有领域术语，无中点分隔、冗余解释、虚构统计或技术字段堆砌；必要说明就近、低频帮助按需。修改文案同步 zh.json 与 en.json，错误码仍按项目登记。时间采用当前语言和本地时区，详情提供完整时间，技术标识可复制并进入详情。

### 动效

高频输入、列表选择、窗口缩放、主题切换即时响应；hover/pressed 120–160ms，面板和浮层 160–220ms，退出可更短，缓动 `cubic-bezier(0.16, 1, 0.3, 1)`。动效只解释对象位置或状态变化，不做全页入场、逐字表演、庆祝或循环装饰。

简单反馈用 CSS，复杂布局或手势沿用已有 Motion；不为规范新增库。主要动画 transform/opacity，避免大面积滤镜、布局属性动画及常驻 will-change；操作可随时打断。`prefers-reduced-motion: reduce` 下取消位移、循环和重排动画，改即时或短透明度反馈。Motion 使用 reducedMotion="user"，CSS 自行适配；状态与焦点不能只靠动效传达。

## Do's and Don'ts

### Do

- 先确定当前对象、主要动作和必须并排看的材料，再分配宽度。
- 以相同颜色职责、字号、控件和状态连接各页面，允许内容布局不同。
- 保留来源、草稿、授权与错误恢复；让已有 Agent 和手动路径得到一致反馈。
- 先迁移一个真实工作台场景，验证共享变量与组件，再按功能闭环逐页推广。
- 将目标规范、生产实现、浏览器样例和原生验收分别记录。

### Don't

- 不以更多卡片、彩色底板、过度圆角、发光、纸张纹理或点阵填补设计缺口。
- 不让目录、重复标题、工具栏和空检查器挤占当前正文。
- 不把每页做成同尺寸网格，也不把所有页面限制为居中窄列。
- 不用低对比文字、缩字号、隐藏错误或只在 hover 出现的主动作换取整洁。
- 不将颜色、页面上下文或拖拽动作视为授权，不虚构保存、撤销、模型结果或后台执行能力。

### 验收与推广

| 范围 | 检查要求 |
| --- | --- |
| 文档与工具 | YAML 引用有效，八节顺序保留，侧车与 frontmatter 同步；目标值与现状明确分开 |
| 视觉与空间 | 同数据、窗口、主题对照；当前内容清楚，单稿与多对象模式分工明确，无嵌套同重量卡片 |
| 主题与对比 | 六主题及关键状态；普通文字 4.5:1、必要控件/焦点 3:1，按实际合成背景测量；高对比模式可用 |
| 窗口与字号 | 1440×900、1280×800、1099×720、900px附近、低高度和应用各字号；正文不被目录挤成窄条 |
| 内容极值 | 空、单条、长中英文、缺字段、大列表、局部失败；确认后果与正文不可裁切 |
| 操作 | 键盘主流程、hover/selected/focus、菜单避让、拖放取消与替代路径、输入法、焦点恢复 |
| 业务状态 | 受理、执行、终态、授权与回执、保存失败和停止；不靠静态截图推断可靠性 |
| 动效与原生 | 减少动态、快速打断、窗口控制、退出保护；真实 Windows 支持范围的系统缩放分别验证 |

图表提供文本或等价数据入口，非文本控件有可访问名称，错误关联字段，aria-live 不逐 token 打断阅读。测试按改动影响选范围：局部改动验证相关状态，共享主题验证代表页面与六主题，发布再做完整矩阵。

证据注明 CSS viewport、DPR、应用字号、语言、主题、系统缩放和运行方式。自动化测试、网络/IPC 替身、真实 API/SQLite/Worker、真实模型、真实 Tauri/WebView2 分别列出已验与未验；浏览器模拟和样例截图不能替代 Windows 系统缩放或真实业务验收。本次仅重构规范与设计快照，生产页面、业务逻辑和权限机制未修改。
