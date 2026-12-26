"""结束总结生成。模型提交文本，由轮次收口事务保存。"""

from langchain_core.tools import tool

from app.modules.workspace_document.digest_schemas import DigestOutput
from app.modules.workspace_document.schemas import DocumentTextChange


@tool(args_schema=DigestOutput, return_direct=True)
async def finish_conversation_digest(
    title: str | None = None,
    paragraphs: list[str] | None = None,
    changes: list[DocumentTextChange] | None = None,
) -> str:
    """提交所选消息的总结。按本轮目的提交新稿、追加段落或整理建议。"""
    return DigestOutput(
        title=title, paragraphs=paragraphs or [], changes=changes or []
    ).model_dump_json()
