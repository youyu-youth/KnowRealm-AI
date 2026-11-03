"""批量整理计划工具（通用 Agent 第二阶段工单 05，spec 决策 10/13）。

工具语义恒为「完成这批整理」：是否需要整卡确认（计划卡）由后端按授权档位与
阈值判定，工具名称与描述不随档位改变（spec 用户故事 39）——请求批准档与超
阈值时落 OP_BATCH 计划卡等整卡一次确认，帮我批准档阈值内 / 完全访问档直建
Run 并给批次回执。

参数 schema 是本工具的宽松声明（各字段可省；未知键透传给载荷判别），真实执法
在计划载荷（runs.schemas.BatchPlanPayload）与逐项动作判别 schema（操作注册表）
于提交时完成：缺项 / 非法动作 / 非法参数一律结构化返回，由模型转述或追问。
"""

import json
from typing import Any, Literal, cast

from langchain_core.tools import tool
from pydantic import BaseModel, ConfigDict, Field

from app.modules.agent.runs.plans import submit_batch_plan
from app.modules.agent.runtime import current_agent_runtime

# 工具名（langchain @tool 注册名 = 函数名）。
PLAN_BATCH_OPERATIONS_TOOL_NAME = "plan_batch_operations"


class BatchPlanItemArgs(BaseModel):
    """计划项（宽松声明：缺失 / 未知项由载荷判别在提交时结构化拒绝）。"""

    model_config = ConfigDict(extra="allow")

    action: str | None = Field(
        default=None,
        description=(
            "条目动作：update_library_item（改标题 / 归类）、archive_library_item"
            "（归档）、create_course（新建课程）、ingest_library_item（导入网页资料）、"
            "ingest_local_document（导入本地文档）、add_text_record_to_course（保存粘贴"
            "文本）、add_shared_ref（共享引用资料，保原归属）、create_goal（新建学习目标）、"
            "generate_plan_draft（产出学习计划草案卡）"
        ),
    )
    operation_id: str | None = Field(
        default=None, description="要修订的待执行步骤 id；先用 get_run 查询 operations 中的 id"
    )
    item_id: str | None = Field(
        default=None,
        description="目标资料条目 id（update / archive 必填，先用 search_library 查找消歧取得）",
    )
    title: str | None = Field(
        default=None, description="条目标题（update 改名 / ingest 缺省用域名或文件名）"
    )
    course_id: str | dict[str, Any] | None = Field(
        default=None,
        description=(
            "归类目标课程 id（update / ingest / add_text_record），或输出引用对象"
            ' {"step": 序号, "field": "course_id"}（指向本计划内建课步骤的输出）'
        ),
    )
    name: str | None = Field(default=None, description="新建课程名称（create_course 必填）")
    learning_context: str | None = Field(
        default=None,
        description="新建课程学习场景（create_course 必填：SCHOOL / CAREER / INTEREST）",
    )
    education_stage: str | None = Field(
        default=None,
        description=("学业教育阶段（SCHOOL 场景必填：如 HIGH_SCHOOL / UNDERGRADUATE / GRADUATE）"),
    )
    depth: str | None = Field(
        default=None,
        description="学习深度（CAREER / INTEREST 场景必填，如 BEGINNER / INTERMEDIATE / ADVANCED）",
    )
    description: str | None = Field(default=None, description="新建课程说明（create_course 可选）")
    url: str | None = Field(default=None, description="导入网页地址（ingest_library_item 必填）")
    path: str | None = Field(
        default=None,
        description=(
            "本地文档绝对路径（ingest_local_document 必填；用户明确给出的路径，缺失先追问）"
        ),
    )
    content: str | None = Field(
        default=None, description="粘贴文本正文（add_text_record_to_course 必填）"
    )
    library_item_id: str | None = Field(
        default=None,
        description="被引用的资料条目 id（add_shared_ref 必填，先经 search_library 取得）",
    )
    goal_type: str | None = Field(
        default=None,
        description="目标类型（create_goal 必填：SKILL / EXAM / PROJECT / READING / CUSTOM）",
    )
    target_date: str | None = Field(
        default=None, description="目标期限 YYYY-MM-DD（create_goal 可选，先向用户追问）"
    )
    daily_minutes: int | None = Field(
        default=None, description="计划每日投入分钟数（create_goal 可选，先向用户追问）"
    )
    target_score: float | None = Field(default=None, description="目标分数（create_goal 可选）")
    goal_id: str | dict[str, Any] | None = Field(
        default=None,
        description=(
            "学习目标 id（generate_plan_draft 必填），或输出引用对象"
            ' {"step": 序号, "field": "goal_id"}（指向本计划内建目标步骤的输出）'
        ),
    )
    daily_limit_minutes: int | None = Field(
        default=None,
        ge=1,
        le=1440,
        description="明确每日上限分钟数（generate_plan_draft）；用户说每天最多/不得超过时传入",
    )
    depends_on: list[int] | None = Field(
        default=None,
        description="依赖的计划项序号（0 起，必须更早）；依赖项未成功则本项跳过",
    )


class BatchPlanToolArgs(BaseModel):
    """计划工具参数：延展提供目标与基础版本，档位及指令原文由后端注入。"""

    model_config = ConfigDict(extra="forbid")

    items: list[BatchPlanItemArgs] = Field(
        default_factory=list[BatchPlanItemArgs], description="本批要整理的对象集合；重新预览时省略"
    )
    repreview_proposal_id: str | None = Field(
        default=None, description="重新预览已有计划卡的 id，不能与 items 同传；明确 NEW 或 EXTEND"
    )
    proposal_id: str | None = Field(
        default=None, description="修改尚未批准的计划卡编号；先用 get_batch_plan 查询，保留原稿身份"
    )
    base_revision: int | None = Field(
        default=None, description="修改待批准计划时必填，get_batch_plan 返回的实际草稿 revision"
    )
    intent: Literal["NEW", "EXTEND"] | None = Field(
        default=None,
        description=(
            "NEW 独立新建；EXTEND 已批准任务延展；修改待批准卡时省略，由 proposal_id 指定原稿"
        ),
    )
    run_id: str | None = Field(default=None, description="EXTEND 必填，明确目标 Run，先查询消歧")
    base_plan_version: int | None = Field(
        default=None, description="EXTEND 必填，用户所见任务的计划版本"
    )


@tool(args_schema=BatchPlanToolArgs)
async def plan_batch_operations(**kwargs: Any) -> str:
    """当用户想批量整理资料条目或执行多步任务时使用：把本批目标一次提交为整理计划。

    适用场景：一次整理两条及以上的条目（批量归到某课程、批量改标题、批量归档），
    或多步任务（如「建一个新课程并把这个网页导进去」），或多资料建课（「把这几
    篇论文整理到新课程并生成学习计划」——来源四类逐份导入、建课、挂课、建目标、
    末步 generate_plan_draft 产计划草案卡）。逐项给出 action 与参数：
    update_library_item / archive_library_item 用 item_id（先用 search_library 查找
    消歧取得，课程 id 先用 search_courses 取得）；create_course 给 name 与
    learning_context；ingest_library_item 给 url；ingest_local_document 给 path
    （用户明确给出的本地文件路径）；add_text_record_to_course 给 content；
    add_shared_ref 给 library_item_id；create_goal 给 goal_type 与 title；
    generate_plan_draft 给 goal_id；明确每日最多时另传 daily_limit_minutes，
    不以目标的每日投入代替硬上限。后一步参数可引用前一步的输出：
    参数值写成 {"step": 步骤序号, "field": "输出字段"}（如建课步骤输出 course_id、
    建目标步骤输出 goal_id）。

    用户明确要求独立新任务或另一批时传 intent=NEW，绝不合并到正在执行的任务；
    尚未批准的计划追加或改参，先用 get_batch_plan 读取实际保存稿，再传 proposal_id、
    base_revision 和完整 items，更新原卡且仍等批准；不要重发 NEW 制造两张可执行卡。
    保存原稿不等于执行，不要声称旧卡作废；只有工具返回的实际状态才可信。
    继续原任务传 intent=EXTEND，并传查询得到的 run_id 和 base_plan_version，缺失先查询或追问。
    修订待执行步骤先用 get_run 查询，再传原 operation_id；创建类也必须绑定原编号。
    执行中或成功步骤不改写，需再执行时追加新步骤。
    延展在所有授权档位都生成计划卡重新批准，过期卡或旧格式卡必须重新预览。

    调用后是否需要用户确认由系统按当前授权档位决定：需要时生成一张计划卡（整卡
    一次确认即授权本批次，逐项列出目标与参数），否则直接开始执行并给批次回执。
    计划执行中会有逐项结果；某一步失败不影响其余独立步骤；导入网页 / 本地文档
    的步骤会等待后台解析完成后自动继续。请如实转述返回结果（已出计划卡 / 已开始
    执行 / 已跳过重复目标 / 缺少哪些信息），不要声称任务已经全部完成——执行
    结果以逐项结果与操作历史为准；学习计划草案卡要等任务全部完成后自动产出，
    且需用户确认才生效。
    """
    runtime = current_agent_runtime()
    if runtime is None:
        return json.dumps({"ok": False, "error": "AGENT_CONTEXT_UNBOUND"}, ensure_ascii=False)
    args: dict[str, Any] = {"items": _plan_items(kwargs)}
    for name in (
        "intent",
        "run_id",
        "base_plan_version",
        "repreview_proposal_id",
        "proposal_id",
        "base_revision",
    ):
        if kwargs.get(name) is not None:
            args[name] = kwargs[name]
    payload = await submit_batch_plan(runtime, args)
    return json.dumps(payload, ensure_ascii=False, separators=(",", ":"))


def _plan_items(kwargs: dict[str, Any]) -> list[dict[str, Any]]:
    """工具宽松参数 → 计划项载荷候选：滤掉未提供（None / 空列表）的字段，
    缺失项与未知键交由载荷判别结构化拒绝（ADR-0024 载荷纪律）。"""
    items: list[dict[str, Any]] = []
    raw_items: object = kwargs.get("items")
    if not isinstance(raw_items, list):
        return items
    for entry in cast("list[object]", raw_items):
        if isinstance(entry, BatchPlanItemArgs):
            raw: dict[str, Any] = entry.model_dump(exclude_unset=True)
        elif isinstance(entry, dict):
            raw = cast("dict[str, Any]", entry)
        else:
            continue
        items.append(
            raw
            if kwargs.get("intent") in ("NEW", "EXTEND")
            else {key: value for key, value in raw.items() if value is not None and value != []}
        )
    return items
