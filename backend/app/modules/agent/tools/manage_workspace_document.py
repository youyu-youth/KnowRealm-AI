import json
from typing import Any

from langchain_core.tools import tool

from app.modules.agent.operations import document_management as document_management
from app.modules.agent.operations.registry import lenient_tool_args_schema, submit_operation
from app.modules.agent.runtime import current_agent_runtime
from app.modules.agent.schemas import AgentId
from app.modules.workspace_document.schemas import (
    DocumentCopy,
    DocumentOperation,
    DocumentRestoreRevision,
)


async def submit(action: str, args: dict[str, Any]) -> str:
    runtime = current_agent_runtime()
    if runtime is None or runtime.agent_id != AgentId.GENERAL:
        return json.dumps({"ok": False, "error": "AGENT_WRITE_FORBIDDEN"})
    result = await submit_operation(
        runtime, action, {k: v for k, v in args.items() if v is not None}
    )
    return json.dumps(result, ensure_ascii=False, separators=(",", ":"))


@tool(args_schema=lenient_tool_args_schema(DocumentCopy))
async def copy_workspace_document(**kwargs: Any) -> str:
    """用户明确另存副本时创建新身份，保留原稿；需当前基础修订及稳定request_id。

    不按打开视图自动复制，不重读关联资料，副本不继承聊天/课程及旧批准。
    """
    return await submit("copy_workspace_document", kwargs)


@tool(args_schema=lenient_tool_args_schema(DocumentOperation))
async def delete_workspace_document(**kwargs: Any) -> str:
    """明确软删除指定工作稿，需当前修订及稳定request_id；不删除来源、资产或执行史。

    默认及帮我批准模式需确认；可从已删除列表恢复。关闭视图不使用本工具。
    """
    return await submit("delete_workspace_document", kwargs)


@tool(args_schema=lenient_tool_args_schema(DocumentOperation))
async def restore_workspace_document(**kwargs: Any) -> str:
    """恢复已删除的明确工作稿，需列表中的实际修订和稳定request_id。

    仅恢复文稿，旧授权、失效来源及原聊天均不会恢复。
    """
    return await submit("restore_workspace_document", kwargs)


@tool(args_schema=lenient_tool_args_schema(DocumentRestoreRevision))
async def restore_workspace_document_revision(**kwargs: Any) -> str:
    """明确恢复历史列表中的修订，写为新当前修订并保留后续历史。

    base_revision为当前稿修订，revision为要恢复的历史；需稳定request_id。
    默认及帮我批准模式先确认，当前稿变化则拒绝覆盖；不恢复旧批准。
    """
    return await submit("restore_workspace_document_revision", kwargs)
