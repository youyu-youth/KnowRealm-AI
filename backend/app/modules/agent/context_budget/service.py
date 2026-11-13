import asyncio
import json
from pathlib import Path
from typing import Literal, cast

from langchain_core.messages import (
    AIMessage,
    AnyMessage,
    SystemMessage,
    messages_from_dict,
    messages_to_dict,
)
from sqlalchemy import func, select
from sqlalchemy.dialects.sqlite import insert
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.modules.agent.context import ChatContextTooLargeError
from app.modules.agent.context_budget.models import (
    ChatCompaction,
    ChatContextInput,
    ChatContextState,
    ChatModelRequest,
)
from app.modules.agent.context_budget.policy import estimate_input, policy_for
from app.modules.agent.context_budget.schemas import (
    ContextPinOut,
    ContextPolicy,
    ContextPreviewRequest,
    ContextViewOut,
    ModelRequestOut,
)
from app.modules.agent.session_service import ChatSessionService
from app.modules.agent.turns.models import ChatTurn
from app.modules.settings.config import (
    llm_consent,
    load_llm_provider,
    load_web_search_config,
    memory_outbound_enabled,
    resolve_user_timezone,
)
from app.shared.errors import CodedHTTPException


async def initialize_context(session: AsyncSession, session_id: str) -> ChatContextState:
    await session.execute(
        insert(ChatContextState).values(session_id=session_id).on_conflict_do_nothing()
    )
    state = await session.get(ChatContextState, session_id)
    assert state is not None
    return state


async def bind_context(
    session: AsyncSession,
    turn_id: str,
    session_id: str,
    policy: ContextPolicy,
    *,
    isolated: bool = False,
) -> None:
    state = await initialize_context(session, session_id)
    if state.summary_id and not isolated:
        from app.modules.agent.context_budget.retrieval import validate_compaction_sources

        summary = await session.get(ChatCompaction, state.summary_id)
        if summary:
            try:
                await validate_compaction_sources(session, session_id, summary.plan_json)
            except CodedHTTPException:
                state.summary_id = None
    session.add(
        ChatContextInput(
            turn_id=turn_id,
            context_version=state.version,
            policy_json=policy.model_dump_json(),
            segment=state.segment,
            summary_id=None if isolated else state.summary_id,
            pins_json="[]" if isolated else state.pins_json,
            rules_json=state.rules_json,
        )
    )


async def context_input(
    session_factory: async_sessionmaker[AsyncSession], turn_id: str
) -> ChatContextInput | None:
    async with session_factory() as session:
        return await session.get(ChatContextInput, turn_id)


def restore_messages(snapshot: ChatContextInput) -> list[AnyMessage] | None:
    return (
        cast(list[AnyMessage], messages_from_dict(json.loads(snapshot.messages_json)))
        if snapshot.messages_json
        else None
    )


async def save_messages(
    session: AsyncSession, turn_id: str, messages: list[AnyMessage]
) -> list[AnyMessage]:
    snapshot = await session.get(ChatContextInput, turn_id)
    if snapshot is None:
        raise CodedHTTPException(
            code="MODEL_CONTEXT_INCOMPATIBLE",
            status_code=409,
            detail="原轮次缺少输入快照，请停止后重新提问",
        )
    original = restore_messages(snapshot)
    if original is not None:
        return original
    messages = await apply_history(session, messages, snapshot.summary_id, turn_id=turn_id)
    snapshot.messages_json = json.dumps(messages_to_dict(messages), ensure_ascii=False)
    return messages


async def apply_history(
    session: AsyncSession,
    messages: list[AnyMessage],
    summary_id: str | None,
    *,
    turn_id: str | None = None,
) -> list[AnyMessage]:
    from app.modules.agent.context_budget.compaction import summary_message

    result: list[AnyMessage] = []
    for message in messages:
        if isinstance(message, AIMessage) and message.id:
            turn = await session.scalar(
                select(ChatTurn).where(ChatTurn.final_message_id == message.id)
            )
            if turn:
                request = await session.scalar(
                    select(ChatModelRequest)
                    .where(
                        ChatModelRequest.turn_id == turn.id,
                        ChatModelRequest.purpose == "ANSWER",
                        ChatModelRequest.status == "COMPLETED",
                        ChatModelRequest.messages_json.is_not(None),
                    )
                    .order_by(ChatModelRequest.created_at.desc(), ChatModelRequest.id.desc())
                    .limit(1)
                )
                if request and request.messages_json:
                    saved = cast(
                        list[AnyMessage], messages_from_dict(json.loads(request.messages_json))
                    )
                    start = next(
                        (
                            index
                            for index, item in enumerate(saved)
                            if item.id == turn.user_message_id
                        ),
                        None,
                    )
                    if start is not None:
                        result.extend(saved[start + 1 :])
        result.append(message)
    summary = await session.get(ChatCompaction, summary_id) if summary_id else None
    if summary:
        from app.modules.agent.context_budget.retrieval import validate_compaction_sources

        owner = await session.get(ChatTurn, summary.turn_id)
        if owner:
            try:
                await validate_compaction_sources(
                    session, owner.session_id, summary.plan_json, turn_id=turn_id
                )
            except CodedHTTPException:
                summary = None
    if summary and summary.status == "COMPLETED":
        covered = set(json.loads(summary.covered_json))
        result = [message for message in result if message.id not in covered]
        index = 1 if result and isinstance(result[0], SystemMessage) else 0
        result.insert(index, summary_message(summary))
    return result


async def view_context(
    session_factory: async_sessionmaker[AsyncSession],
    data_dir: Path,
    session_id: str,
    preview: ContextPreviewRequest,
) -> ContextViewOut:
    async with session_factory() as session, session.begin():
        chat = await ChatSessionService.get(session, session_id)
        if chat is None:
            raise CodedHTTPException(
                code="CHAT_SESSION_NOT_FOUND", status_code=404, detail="对话不存在或已删除"
            )
        state = await initialize_context(session, session_id)
        turn_id = (
            str(preview.turn_id)
            if preview.turn_id
            else await session.scalar(
                select(ChatTurn.id)
                .where(ChatTurn.session_id == session_id)
                .order_by(ChatTurn.created_at.desc(), ChatTurn.id.desc())
                .limit(1)
            )
        )
        latest_turn = await session.get(ChatTurn, turn_id) if turn_id else None
        if preview.turn_id and (latest_turn is None or latest_turn.session_id != session_id):
            raise CodedHTTPException(
                code="CHAT_TURN_NOT_FOUND", status_code=404, detail="轮次不存在"
            )
        from app.modules.agent.bound_input import freeze_input, public_snapshot_for

        requests = (
            list(
                (
                    await session.scalars(
                        select(ChatModelRequest)
                        .where(ChatModelRequest.turn_id == turn_id)
                        .order_by(ChatModelRequest.created_at, ChatModelRequest.id)
                    )
                ).all()
            )
            if turn_id
            else []
        )
        bound = await session.get(ChatContextInput, turn_id) if turn_id else None
        result = ContextViewOut(
            session_id=session_id,
            version=state.version,
            segment=state.segment,
            rules=json.loads(state.rules_json),
            actual_rules=json.loads(bound.rules_json) if bound else None,
            actual_segment=bound.segment if bound else None,
            actual_turn_id=turn_id,
            actual=[
                ModelRequestOut(
                    id=row.id,
                    turn_id=row.turn_id,
                    status=row.status,
                    context_version=bound.context_version if bound else None,
                    estimate=json.loads(row.estimate_json),
                    usage=json.loads(row.usage_json) if row.usage_json else None,
                    error_code=row.error_code,
                    created_at=row.created_at,
                    purpose=cast(Literal["ANSWER", "SUMMARY"], row.purpose),
                )
                for row in requests
            ],
            next_estimate=None,
            next_error_code=None,
            actual_bound_input=public_snapshot_for(latest_turn) if latest_turn else None,
        )
        from app.modules.agent.context_budget.pins import resolve_pins
        from app.modules.agent.context_budget.schemas import ContextRules

        result.pins = await resolve_pins(
            session,
            chat,
            state.pins_json,
            state.segment,
            rules=ContextRules.model_validate_json(state.rules_json),
        )
        answer = next((row for row in reversed(requests) if row.purpose == "ANSWER"), None)
        result.actual_pins = (
            [ContextPinOut.model_validate(pin) for pin in json.loads(answer.pins_json)]
            if answer
            else []
        )
        from app.modules.agent.context_budget.compaction import compaction_out

        compactions = (
            list(
                (
                    await session.scalars(
                        select(ChatCompaction)
                        .where(ChatCompaction.turn_id == turn_id)
                        .order_by(ChatCompaction.created_at, ChatCompaction.id)
                    )
                ).all()
            )
            if turn_id
            else []
        )
        turn_requests_used = sum(row.requests_used for row in compactions)
        result.compactions = [
            compaction_out(row, bound.summary_allowance if bound else 4, turn_requests_used)
            for row in compactions
        ]
        latest_turn = await session.get(ChatTurn, turn_id) if turn_id else None
        if latest_turn and latest_turn.status == "CANCELLED":
            for item in result.compactions:
                if item.status != "COMPLETED":
                    item.status = "CANCELLED"
        active = await session.get(ChatCompaction, state.summary_id) if state.summary_id else None
        if active:
            from app.modules.agent.context_budget.retrieval import validate_compaction_sources

            try:
                await validate_compaction_sources(session, session_id, active.plan_json)
            except CodedHTTPException:
                active = None
                state.summary_id = None
        if active:
            active_bound = await session.get(ChatContextInput, active.turn_id)
            active_used = await session.scalar(
                select(func.sum(ChatCompaction.requests_used)).where(
                    ChatCompaction.turn_id == active.turn_id
                )
            )
            result.active_summary = compaction_out(
                active, active_bound.summary_allowance if active_bound else 4, int(active_used or 0)
            )
    provider = await asyncio.to_thread(load_llm_provider, data_dir)
    if provider is None or not provider.api_key:
        result.next_error_code = "LLM_PROVIDER_UNCONFIGURED"
        return result
    # 局部引用打断 service ↔ graph 装配依赖；所有选材仍由既有上下文服务负责。
    from app.modules.agent.graph import DIGEST_AGENT_CONFIG, resolve_agent_config
    from app.modules.agent.message_service import session_context

    try:
        policy = policy_for(provider)
        _, consent = await asyncio.to_thread(llm_consent, data_dir)
        if preview.bound_input and preview.bound_input.digest:
            from langchain_core.messages import HumanMessage

            from app.modules.agent.bound_input import bound_system

            if not consent:
                raise CodedHTTPException(
                    code="AI_CONSENT_REQUIRED", status_code=409, detail="请先同意 AI 外发处理"
                )
            async with session_factory() as session:
                result.next_bound_input = await freeze_input(
                    session, session_id, "preview", preview.bound_input
                )
            result.next_estimate = estimate_input(
                policy,
                [
                    bound_system(None, result.next_bound_input, "preview"),
                    HumanMessage(content="处理已选消息。"),
                ],
                DIGEST_AGENT_CONFIG.tools,
            )
            result.next_error_code = result.next_estimate.error_code
            return result
        allowed = consent and await asyncio.to_thread(memory_outbound_enabled, data_dir)
        web_search = (
            preview.web_search
            and await asyncio.to_thread(load_web_search_config, data_dir) is not None
        )
        context = await session_context(
            session_factory,
            session_id,
            web_search=web_search,
            memory_allowed=allowed,
            preview_content=preview.content,
            page=preview.page,
            user_timezone=await asyncio.to_thread(resolve_user_timezone, data_dir),
        )
        if preview.bound_input:
            async with session_factory() as session:
                result.next_bound_input = await freeze_input(
                    session, session_id, "preview", preview.bound_input
                )
            from app.modules.agent.bound_input import bound_system

            base = context.messages[0]
            context.messages[0] = bound_system(
                base if isinstance(base, SystemMessage) else None,
                result.next_bound_input,
                "00000000-0000-0000-0000-000000000000",
            )
        config = resolve_agent_config(
            agent_id=context.agent_id,
            retrieval=context.scope != "FREE",
            web_search_enabled=web_search,
            research=context.mode == "RESEARCH",
        )
        async with session_factory() as session:
            preview_messages = await apply_history(session, context.messages, state.summary_id)
        from app.modules.agent.context_budget.pins import select_pinned_material
        from app.modules.agent.runtime import AgentRuntimeContext

        system = next((m for m in preview_messages if isinstance(m, SystemMessage)), None)
        history: list[AnyMessage] = [
            m for m in preview_messages if not isinstance(m, SystemMessage)
        ]
        runtime = AgentRuntimeContext(
            agent_id=context.agent_id,
            session_factory=session_factory,
            session_id=session_id,
            scope=context.scope,
            record_id=context.record_id,
            library_item_id=context.library_item_id,
            course_id=context.course_id,
        )
        system, _, result.pins, pin_overflow = await select_pinned_material(
            runtime,
            policy,
            state.pins_json,
            state.segment,
            system,
            history,
            config.tools,
        )
        preview_messages = ([system] if system else []) + history
        result.next_estimate = estimate_input(policy, preview_messages, config.tools)
        result.next_error_code = (
            "CONTEXT_PINS_TOO_LARGE" if pin_overflow else result.next_estimate.error_code
        )
    except CodedHTTPException as exc:
        result.next_error_code = exc.code
    except ChatContextTooLargeError:
        result.next_error_code = "CHAT_CONTEXT_TOO_LARGE"
    return result
