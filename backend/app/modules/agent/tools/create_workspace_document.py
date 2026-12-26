import json
from typing import Any

from langchain_core.tools import tool

from app.modules.agent.operations.document_create import CREATE_DOCUMENT_ACTION
from app.modules.agent.operations.registry import lenient_tool_args_schema, submit_operation
from app.modules.agent.runtime import current_agent_runtime
from app.modules.workspace_document.schemas import WorkspaceDocumentCreate


@tool(args_schema=lenient_tool_args_schema(WorkspaceDocumentCreate))
async def create_workspace_document(**kwargs: Any) -> str:
    """用户明确要求新建独立空白工作稿时使用，不生成正文、不修改已有稿。

    必填 title 和稳定 request_id；相同请求重试保持身份及参数，不能按标题去重。
    course_id、session_id 可省略，不强制归课程或关联聊天，也不按页面焦点补齐。
    只有用户明确要求关联但目标有歧义时才查询澄清。
    走现有授权：待批准时只告知已提交提案；执行成功后返回真实 document_id 与 revision。
    不能通过本工具读取或改写已有稿，不采纳正式学习资产。
    """
    runtime = current_agent_runtime()
    if runtime is None:
        return json.dumps({"ok": False, "error": "AGENT_CONTEXT_UNBOUND"})
    result = await submit_operation(
        runtime,
        CREATE_DOCUMENT_ACTION,
        {key: value for key, value in kwargs.items() if value is not None},
    )
    return json.dumps(result, ensure_ascii=False, separators=(",", ":"))
