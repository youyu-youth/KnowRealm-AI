"""只读文稿工具，显式材料沿现有冻结、排除、外发与工具预算链。"""

import asyncio
import json
from uuid import UUID

from langchain_core.tools import tool
from pydantic import ValidationError
from sqlalchemy import func, select

from app.modules.agent.bound_input import snapshot_for, validate_snapshot
from app.modules.agent.bound_schemas import BoundInputSnapshot
from app.modules.agent.budget.service import budgeted, format_output
from app.modules.agent.models import ChatMessage
from app.modules.agent.runtime import AgentRuntimeContext, current_agent_runtime
from app.modules.agent.tools.context_retrieval import bounded_context_output
from app.modules.agent.turns.models import ChatTurn
from app.modules.settings.config import llm_consent
from app.modules.workspace_document.models import WorkspaceDocument
from app.modules.workspace_document.schemas import (
    DocumentListQuery,
    DocumentReadSelection,
    DocumentReadSnapshot,
)
from app.modules.workspace_document.service import WorkspaceDocumentService
from app.shared.errors import CodedHTTPException


def reject() -> str:
    return json.dumps({"ok": False, "error": "TOOL_CALL_LIMIT"})


def failed(exc: CodedHTTPException | ValidationError) -> str:
    return json.dumps(
        {
            "ok": False,
            "error": exc.code
            if isinstance(exc, CodedHTTPException)
            else "REQUEST_VALIDATION_FAILED",
        }
    )


async def explicit_document(
    runtime: AgentRuntimeContext, document_id: UUID, revision: int
) -> DocumentReadSnapshot:
    if not runtime.turn_id or not runtime.data_dir or runtime.execution_id:
        raise CodedHTTPException(
            code="CONTEXT_SOURCE_UNAVAILABLE", status_code=409, detail="请在本轮明确提供工作稿"
        )
    _, consent = await asyncio.to_thread(llm_consent, runtime.data_dir)
    if not consent:
        raise CodedHTTPException(
            code="AI_CONSENT_REQUIRED", status_code=409, detail="请先同意AI外发"
        )
    async with runtime.session_factory() as session, session.begin():
        if not await runtime.turn_write_allowed(session):
            raise CodedHTTPException(
                code="CHAT_TURN_CANCEL_IN_PROGRESS", status_code=409, detail="本轮已停止"
            )
        turn = await session.get(ChatTurn, runtime.turn_id)
        assert turn is not None
        snapshot = snapshot_for(turn) or BoundInputSnapshot(request_id=turn.request_id)
        for document in snapshot.documents:
            if document.document_id == document_id and document.revision == revision:
                await validate_snapshot(session, runtime.session_id, snapshot)
                runtime.outbound_consent_required = True
                return document
        if snapshot.document_target and snapshot.document_target.document_id == document_id:
            raise CodedHTTPException(
                code="CONTEXT_SOURCE_UNAVAILABLE",
                status_code=409,
                detail="请使用本轮已提供的修改范围，读取整稿需用户另行明确提供",
            )
        if any(document.document_id == document_id for document in snapshot.documents):
            raise CodedHTTPException(
                code="CONTEXT_SOURCE_STALE", status_code=409, detail="修订不在本轮材料内"
            )
        # 模型生成的查询结果、页面打开状态均不授予正文读取权。
        message = await session.get(ChatMessage, runtime.message_id) if runtime.message_id else None
        instruction = message.content if message else runtime.instruction_excerpt or ""
        current = await WorkspaceDocumentService.get(session, str(document_id))
        title_matches = (
            await session.scalar(
                select(func.count())
                .select_from(WorkspaceDocument)
                .where(
                    WorkspaceDocument.title == current.title,
                    WorkspaceDocument.deleted_at.is_(None),
                )
            )
            if current.title in instruction
            else 0
        )
        if str(document_id) not in instruction and title_matches != 1:
            raise CodedHTTPException(
                code="CONTEXT_SOURCE_UNAVAILABLE",
                status_code=409,
                detail="请将工作稿用于本轮，或在指令中明确稿件编号",
            )
        if len(snapshot.documents) >= 8:
            raise CodedHTTPException(
                code="CONTEXT_SOURCE_UNAVAILABLE", status_code=409, detail="本轮工作稿数量已达上限"
            )
        document = await WorkspaceDocumentService.read_selection(
            session,
            DocumentReadSelection(
                document_id=document_id,
                revision=revision,
            ),
        )
        snapshot.documents.append(document)
        await validate_snapshot(session, runtime.session_id, snapshot)
        execution = json.loads(turn.execution_json)
        execution["bound_input"] = snapshot.model_dump(mode="json")
        execution["outbound_consent_required"] = True
        turn.execution_json = json.dumps(execution, ensure_ascii=False)
    runtime.outbound_consent_required = True
    return document


@tool
@budgeted(reject)
async def list_workspace_documents(
    scope: str = "CURRENT", query: str = "", offset: int = 0, limit: int = 8
) -> str:
    """按CURRENT当前聊天、ALL全部、DELETED已删除查询工作稿标题，支持标题搜索和分页。

    仅返回身份、实际修订与状态，不外发正文或隐式读取来源。
    全部列表中的稿件须由用户明确提供才可读取。歧义时列候选，不按最近一份猜测。
    """
    runtime = current_agent_runtime()
    if runtime is None:
        return reject()
    try:
        request = DocumentListQuery.model_validate(
            {
                "scope": scope,
                "query": query,
                "offset": offset,
                "limit": limit,
                "session_id": runtime.session_id,
            }
        )
        async with runtime.session_factory() as session:
            result = await WorkspaceDocumentService.list_documents(session, request)
    except (CodedHTTPException, ValidationError) as exc:
        return failed(exc)
    return await format_output(
        lambda budget: bounded_context_output(result.model_dump(mode="json"), budget)
    )


@tool
@budgeted(reject)
async def read_workspace_document(
    document_id: str, revision: int, offset: int = 0, max_chars: int = 1600
) -> str:
    """读取用户本轮明确提供的文稿及指定修订；缺失修订明确失败，不能回退最新。

    只读取本轮冻结的整稿、节点或选区，返回实际身份/修订/允许来源及续读位置。
    offset从0开始，next_offset可继续；不读取未提供的其他稿件或关联原资料。
    """
    runtime = current_agent_runtime()
    if runtime is None:
        return reject()
    try:
        request = DocumentReadSelection(document_id=UUID(document_id), revision=revision)
        if offset < 0 or not 1 <= max_chars <= 2400:
            return json.dumps({"ok": False, "error": "REQUEST_VALIDATION_FAILED"})
        document = await explicit_document(runtime, request.document_id, revision)
    except (CodedHTTPException, ValidationError) as exc:
        return failed(exc)
    except ValueError:
        return json.dumps({"ok": False, "error": "REQUEST_VALIDATION_FAILED"})
    end = min(offset + max_chars, len(document.content))
    result: dict[str, object] = {
        **document.model_dump(mode="json", exclude={"content"}),
        "ok": True,
        "offset": offset,
        "content": document.content[offset:end],
        "next_offset": end if end < len(document.content) else None,
    }
    return await format_output(lambda budget: bounded_context_output(result, budget))


@tool
@budgeted(reject)
async def list_workspace_document_history(document_id: str, offset: int = 0, limit: int = 8) -> str:
    """查询明确文稿已保留的历史修订与标题，返回可读取/恢复的修订；不返回正文。

    当前稿的每次自动保存并不创建完整历史。需要正文时另调用read_workspace_document。
    """
    runtime = current_agent_runtime()
    if runtime is None:
        return reject()
    try:
        identity = str(UUID(document_id))
        if offset < 0 or not 1 <= limit <= 30:
            return json.dumps({"ok": False, "error": "REQUEST_VALIDATION_FAILED"})
        async with runtime.session_factory() as session:
            result = await WorkspaceDocumentService.history(
                session, identity, offset=offset, limit=limit
            )
    except (CodedHTTPException, ValidationError) as exc:
        return failed(exc)
    except ValueError:
        return json.dumps({"ok": False, "error": "REQUEST_VALIDATION_FAILED"})
    body: dict[str, object] = {
        "document_id": identity,
        "items": [v.model_dump(mode="json") for v in result],
    }
    return await format_output(lambda budget: bounded_context_output(body, budget))
