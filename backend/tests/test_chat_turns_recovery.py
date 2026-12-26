"""ChatTurn 安全恢复与幂等（票 02）验收：T07～T10、T12、T14、T22 与幂等框架单元。

公开 API + 真实 JobRunner（双 CHAT_TURN 槽）+ 迁移后临时 SQLite；模型用可控
替身，数据库写入 / 领取 / 业务回执 / 效果行不以 mock 替代。崩溃窗口经测试
接缝（prepare_effect / finalize_completed 的调用侧包裹）确定性构造「业务已
提交、checkpoint 未保存」「多结果第三项后」「图完成后、assistant 提交前」
三个故障窗口（规格验收证据要求）。T07 与 T12 见 test_chat_turns.py 的
test_startup_recovery_resumes_running_turn / test_interrupted_turn_resume_and_cancel。
"""

import asyncio
import json
from collections.abc import AsyncGenerator, Callable
from contextlib import asynccontextmanager
from dataclasses import dataclass
from pathlib import Path
from typing import Any, cast
from uuid import uuid4

import aiosqlite
import httpx
import pytest
from fastapi import FastAPI
from langgraph.checkpoint.sqlite.aio import AsyncSqliteSaver
from langgraph.types import Send

from app.db.engine import create_database
from app.db.migrations import run_migrations
from app.main import create_app
from app.modules.agent.graph import CHAT_GRAPH_VERSION
from app.modules.agent.runtime import (
    AgentRuntimeContext,
    bind_agent_runtime_context,
    reset_agent_runtime_context,
)
from app.modules.agent.turns.effects import (
    EffectExecutionError,
    ToolCallIdentity,
    bind_tool_call_identity,
    complete_effect,
    count_turn_effects,
    effect_args_fingerprint,
    prepare_effect,
    reset_tool_call_identity,
)
from app.modules.agent.turns.models import ChatTurnToolEffect
from app.modules.settings.config import grant_llm_consent, save_llm_provider
from app.modules.settings.model_budget import ModelBudgetConfig
from tests.test_chat_turns import (
    STUB_REPLY,
    TOKEN,
    GatedReply,
    StubChatModel,
    StubReply,
    ToolCallReply,
    create_session,
    db_rows,
    snapshot,
    submit,
    wait_running_progress,
    wait_terminal,
)


@pytest.fixture(scope="module")
def anyio_backend() -> str:
    return "asyncio"


@asynccontextmanager
async def recovery_app(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    *,
    replies: list[StubReply] | None = None,
    patches: Callable[[pytest.MonkeyPatch], None] | None = None,
    provider: tuple[str, str, str] | None = None,
    consent: bool = True,
) -> AsyncGenerator[tuple[FastAPI, httpx.AsyncClient, list[list[Any]]], None]:
    """provider=(base_url, api_key, model)：覆盖缺省 stub 供应商（T14 换配置）；
    consent=False 跳过外发同意授予（密钥轮换使指纹失配的现场）。"""
    captured: list[list[Any]] = []
    queue: list[StubReply] = list(replies) if replies is not None else [list(STUB_REPLY)]

    class _StubChatOpenAI(StubChatModel):
        pass

    _StubChatOpenAI.captured = captured
    _StubChatOpenAI.replies = queue
    monkeypatch.setattr("app.modules.llm.service.ChatOpenAI", _StubChatOpenAI)
    base_url, api_key, model = provider or (
        "https://stub.example.com/v1",
        "sk-test",
        "stub-chat-model",
    )
    save_llm_provider(
        tmp_path,
        base_url=base_url,
        api_key=api_key,
        model=model,
        clear_api_key=False,
        model_budget=ModelBudgetConfig(context_window=128000),
    )
    # 外发同意按当前供应商授予（恢复重验前置，票 02 规格 §12）。
    if consent:
        grant_llm_consent(tmp_path)
    if patches is not None:
        patches(monkeypatch)
    app = create_app(data_dir=tmp_path, launch_token=TOKEN)
    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app, raise_app_exceptions=False),
            base_url="http://testserver",
            headers={"X-KnowRealm-Token": TOKEN},
        ) as client:
            yield app, client, captured


async def wait_stable_status(
    client: httpx.AsyncClient, turn_id: str, statuses: tuple[str, ...], timeout: float = 15.0
) -> dict[str, Any]:
    for _ in range(int(timeout / 0.1)):
        body = await snapshot(client, turn_id)
        if body["status"] in statuses:
            return body
        await asyncio.sleep(0.1)
    pytest.fail(f"轮次未达期望状态 {statuses}: {turn_id}")


# ---------------------------------------------------------------------------
# 幂等框架单元：登记 / 复用 / 指纹冲突 / 来源键唯一（迁移库直验）。


@pytest.mark.anyio
async def test_effect_prepare_complete_and_fingerprint_conflict(tmp_path: Path) -> None:
    db_path = tmp_path / "knowrealm.db"
    await run_migrations(db_path)
    _engine, session_factory = create_database(db_path)
    from app.modules.agent.models import ChatMessage, ChatSession
    from app.modules.agent.turns.models import ChatTurn

    async with session_factory() as session, session.begin():
        chat = ChatSession(id=str(uuid4()), mode="ASK", scope="FREE")
        session.add(chat)
        await session.flush()
        user = ChatMessage(id=str(uuid4()), session_id=chat.id, role="USER", content="q")
        session.add(user)
        await session.flush()
        turn = ChatTurn(
            id=str(uuid4()),
            session_id=chat.id,
            user_message_id=user.id,
            request_id="req-eff-0001",
            request_fingerprint="f",
            status="QUEUED",
        )
        session.add(turn)
    runtime = AgentRuntimeContext(
        session_factory=session_factory, session_id=chat.id, turn_id=turn.id, turn_claim_token="c1"
    )
    token = bind_tool_call_identity(
        ToolCallIdentity(namespace=f"chat-turn-{turn.id}", logical_call_id="call-1")
    )
    try:
        # 首次：登记 PLANNED，可执行；非轮次路径的行为由调用方回退直执行。
        preparation = await prepare_effect(runtime, "propose_memory", ["a"])
        assert preparation is not None and preparation.replay is None
        async with session_factory() as session, session.begin():
            await complete_effect(
                session, runtime, "propose_memory", ["a"], result={"ok": True, "proposal_id": "p1"}
            )
        # 重放：命中已成功项，复用原结构化结果（对象 ID 稳定）。
        replay = await prepare_effect(runtime, "propose_memory", ["a"])
        assert replay is not None
        assert replay.replay == {"ok": True, "proposal_id": "p1"}
        # 同身份参数变化：拒绝执行。
        with pytest.raises(EffectExecutionError) as excinfo:
            await prepare_effect(runtime, "propose_memory", ["b"])
        assert excinfo.value.code == "EFFECT_FINGERPRINT_CONFLICT"
        # 多结果逐项：effect_index 区分来源键（第 1 项已成功，第 2 项可执行）。
        second = await prepare_effect(runtime, "propose_ingest", (1, "u1", "t1"), effect_index=1)
        assert second is not None and second.replay is None
    finally:
        reset_tool_call_identity(token)
    async with aiosqlite.connect(db_path) as connection:
        rows = await (
            await connection.execute(
                "SELECT effect_index, status FROM chat_turn_tool_effects ORDER BY effect_index"
            )
        ).fetchall()
    assert rows == [(0, "SUCCEEDED"), (1, "PLANNED")]
    await _engine.dispose()


# ---------------------------------------------------------------------------
# T08：本地业务提交后、调用结果／checkpoint 保存前崩溃 → 复用业务结果。
# 图恢复对 pending 工具调用的重放调度由 LangGraph checkpoint 语义保证（T07
# 集成路径证明图恢复续跑）；本用例在工具接缝验证同 identity 重放的复用行为：
# 效果行已提交（同事务业务）后，重放直接返回原结构化结果，不再写业务。


@pytest.mark.anyio
async def test_tool_waits_for_call_plan_checkpoint(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    saving = asyncio.Event()
    release = asyncio.Event()
    saved = asyncio.Event()
    tool_started = asyncio.Event()
    call_id = "call-checkpoint-barrier"
    original_aput = AsyncSqliteSaver.aput
    from app.modules.agent.middleware.tool_identity import ToolCallIdentityMiddleware

    original_tool_call = ToolCallIdentityMiddleware.awrap_tool_call

    async def gated_aput(
        saver: AsyncSqliteSaver, config: Any, checkpoint: Any, metadata: Any, new_versions: Any
    ) -> Any:
        has_plan = any(
            isinstance(task, Send)
            and task.node == "tools"
            and any(call["id"] == call_id for call in task.arg)
            for value in checkpoint["channel_values"].values()
            if isinstance(value, list)
            for task in cast(list[object], value)
        )
        if has_plan and not saved.is_set():
            saving.set()
            await release.wait()
            result = await original_aput(saver, config, checkpoint, metadata, new_versions)
            saved.set()
            return result
        return await original_aput(saver, config, checkpoint, metadata, new_versions)

    async def observed_tool_call(middleware: Any, request: Any, handler: Any) -> Any:
        tool_started.set()
        assert saved.is_set(), "工具执行前必须完成调用计划 checkpoint 保存"
        return await original_tool_call(middleware, request, handler)

    monkeypatch.setattr(AsyncSqliteSaver, "aput", gated_aput)
    monkeypatch.setattr(ToolCallIdentityMiddleware, "awrap_tool_call", observed_tool_call)
    async with recovery_app(
        tmp_path,
        monkeypatch,
        replies=[ToolCallReply("propose_memory", {"items": ["先看例题"]}, call_id), STUB_REPLY],
    ) as (_, client, _):
        session_id = await create_session(client)
        accepted = await submit(client, session_id, "记住学习偏好", request_id="req-checkpoint-1")
        assert accepted.status_code == 202
        turn_id = str(accepted.json()["id"])
        try:
            await asyncio.wait_for(saving.wait(), timeout=10)
            with pytest.raises(TimeoutError):
                await asyncio.wait_for(tool_started.wait(), timeout=0.5)
            assert await db_rows(tmp_path, "SELECT COUNT(*) FROM chat_turn_tool_effects") == [(0,)]
        finally:
            release.set()
        assert (await wait_terminal(client, turn_id))["status"] == "COMPLETED"
        assert tool_started.is_set() and saved.is_set()
        assert await db_rows(tmp_path, "SELECT status FROM chat_turn_tool_effects") == [
            ("SUCCEEDED",)
        ]


@dataclass
class _TurnSeed:
    session_id: str
    turn_id: str


async def _seed_turn(session_factory: Any) -> _TurnSeed:
    from app.modules.agent.models import ChatMessage, ChatSession
    from app.modules.agent.turns.models import ChatTurn

    async with session_factory() as session, session.begin():
        chat = ChatSession(id=str(uuid4()), mode="RESEARCH", scope="ALL")
        session.add(chat)
        await session.flush()
        user = ChatMessage(id=str(uuid4()), session_id=chat.id, role="USER", content="q")
        session.add(user)
        await session.flush()
        turn = ChatTurn(
            id=str(uuid4()),
            session_id=chat.id,
            user_message_id=user.id,
            request_id=f"req-{uuid4()}",
            request_fingerprint="f",
            status="RUNNING",
            claim_token="claim-test",
        )
        session.add(turn)
    return _TurnSeed(session_id=chat.id, turn_id=turn.id)


def _runtime_for(session_factory: Any, seed: _TurnSeed) -> AgentRuntimeContext:
    from app.modules.agent.schemas import ChatMode, ChatScope

    return AgentRuntimeContext(
        session_factory=session_factory,
        session_id=seed.session_id,
        mode=ChatMode.RESEARCH,
        scope=ChatScope.ALL,
        turn_id=seed.turn_id,
        turn_claim_token="claim-test",
    )


@pytest.mark.anyio
async def test_t08_business_committed_before_checkpoint_reuses_result(
    tmp_path: Path,
) -> None:
    db_path = tmp_path / "knowrealm.db"
    await run_migrations(db_path)
    _engine, session_factory = create_database(db_path)
    seed = await _seed_turn(session_factory)
    from app.modules.agent.tools.propose_memory import propose_memory

    identity_token = bind_agent_runtime_context(_runtime_for(session_factory, seed))
    tool_token = bind_tool_call_identity(
        ToolCallIdentity(namespace=f"chat-turn-{seed.turn_id}", logical_call_id="call-m1")
    )
    try:
        # 首次执行（业务+效果行同事务提交＝「checkpoint 保存前」的业务事实）。
        first = json.loads(await propose_memory.ainvoke({"items": ["先看例题"]}))
        assert first["ok"] is True
        # 图恢复重放（同 identity）：复用原结构化结果，不再写业务。
        replayed = json.loads(await propose_memory.ainvoke({"items": ["先看例题"]}))
        assert replayed == first
        assert replayed["proposal_id"] == first["proposal_id"]
    finally:
        reset_tool_call_identity(tool_token)
        reset_agent_runtime_context(identity_token)
    proposals = await db_rows(
        db_path.parent, "SELECT COUNT(*) FROM agent_proposals WHERE proposal_type = 'MEMORY'"
    )
    assert proposals[0][0] == 1
    effects = await db_rows(
        db_path.parent,
        "SELECT status FROM chat_turn_tool_effects WHERE turn_id = ?",
        (seed.turn_id,),
    )
    assert effects == [("SUCCEEDED",)]
    await _engine.dispose()


# ---------------------------------------------------------------------------
@pytest.mark.anyio
@pytest.mark.parametrize("direct", [True, False])
async def test_t08_undo_committed_replays_original_receipt(tmp_path: Path, direct: bool) -> None:
    """补偿已提交后重放原调用，复用原补偿或提案 ID；新调用仍拒绝重复撤销。"""
    from app.modules.agent.runs.schemas import AuthMode
    from app.modules.agent.runs.undo import submit_undo
    from app.modules.agent.runtime import MAX_OPERATION_PROPOSALS_PER_TURN
    from app.modules.library.proposals import ProposalService
    from tests.test_agent_undo_retry import (
        bare_db,
        invoke_tool,
        item_id,
        item_row,
        operation_rows,
        seed_item,
        update_library_item,
    )

    async with bare_db(tmp_path) as factory:
        await seed_item(factory, 1)
        receipt = await invoke_tool(
            update_library_item, factory, {"item_id": item_id(1), "title": "新标题"}
        )
        original_id = receipt["executed"]["operation_id"]
        seed = await _seed_turn(factory)
        runtime = AgentRuntimeContext(
            session_factory=factory,
            session_id=seed.session_id,
            auth_mode=AuthMode.FULL_ACCESS if direct else AuthMode.REQUEST_APPROVAL,
            turn_id=seed.turn_id,
            turn_claim_token="claim-test",
        )
        identity = ToolCallIdentity(namespace=f"chat-turn-{seed.turn_id}", logical_call_id="undo-1")
        token = bind_tool_call_identity(identity)
        try:
            first = await submit_undo(runtime, original_id)
            assert first["ok"] is True
            if not direct:
                async with factory() as session:
                    await ProposalService.confirm(session, first["proposals"][0]["proposal_id"])
            rows = await operation_rows(factory)
            assert len(rows) == 2
            assert rows[0]["undone_by"] == rows[1]["id"]
            effects = await db_rows(
                tmp_path,
                "SELECT status FROM chat_turn_tool_effects WHERE turn_id = ?",
                (seed.turn_id,),
            )
            assert effects == [("SUCCEEDED",)]

            # 恢复使用新运行时，但逻辑调用身份不变；业务状态已变也应还原原回执。
            restored = AgentRuntimeContext(
                session_factory=factory,
                session_id=seed.session_id,
                auth_mode=AuthMode.REQUEST_APPROVAL,
                turn_id=seed.turn_id,
                turn_claim_token="claim-test",
            )
            assert await submit_undo(restored, original_id) == first
            # 已提交结果的读取不消耗新写预算，也不能被恢复后的预算上限拦截。
            restored.budget.operations_created = MAX_OPERATION_PROPOSALS_PER_TURN
            assert await submit_undo(restored, original_id) == first
            assert restored.budget.operations_created == MAX_OPERATION_PROPOSALS_PER_TURN
        finally:
            reset_tool_call_identity(token)

        token = bind_tool_call_identity(
            ToolCallIdentity(namespace=identity.namespace, logical_call_id="undo-new")
        )
        try:
            result = await submit_undo(runtime, original_id)
            assert result["error"] == "OPERATION_ALREADY_UNDONE"
        finally:
            reset_tool_call_identity(token)
        assert await operation_rows(factory) == rows
        assert (await item_row(factory, 1))[0] == "条目1"


# ---------------------------------------------------------------------------
# 规格 §9/§10：预算满时重放已提交项必须复用原回执（幂等恢复先于上限执法）；
# 恢复重建的 operations_created 只数递增入口效果行（记忆 / 入库逐项不混入）。


@pytest.mark.anyio
async def test_operation_replay_at_budget_limit_returns_original_receipt(
    tmp_path: Path,
) -> None:
    """第五项操作已提交、checkpoint 未保存：恢复重放返回原回执而非 LIMIT。"""
    from app.modules.agent.operations.registry import submit_operation
    from app.modules.agent.runs.schemas import AuthMode
    from app.modules.agent.runtime import MAX_OPERATION_PROPOSALS_PER_TURN
    from tests.test_agent_undo_retry import (
        bare_db,
        invoke_tool,
        item_id,
        seed_item,
        update_library_item,
    )

    async with bare_db(tmp_path) as factory:
        await seed_item(factory, 1)
        await invoke_tool(update_library_item, factory, {"item_id": item_id(1), "title": "改名"})
        seed = await _seed_turn(factory)
        runtime = AgentRuntimeContext(
            session_factory=factory,
            session_id=seed.session_id,
            auth_mode=AuthMode.FULL_ACCESS,
            turn_id=seed.turn_id,
            turn_claim_token="claim-test",
        )
        token = bind_tool_call_identity(
            ToolCallIdentity(namespace=f"chat-turn-{seed.turn_id}", logical_call_id="call-op-5")
        )
        try:
            args = {"item_id": item_id(1), "title": "第五项修改"}
            first = await submit_operation(runtime, "update_library_item", args)
            assert first["ok"] is True, first
            # 同轮前四项操作已消耗预算 ＝ 恢复 _restore_budget 重建后的现场。
            runtime.budget.operations_created = MAX_OPERATION_PROPOSALS_PER_TURN
            assert await submit_operation(runtime, "update_library_item", args) == first
            assert runtime.budget.operations_created == MAX_OPERATION_PROPOSALS_PER_TURN
            # 预算执法保持：新调用（不同逻辑身份）仍被每轮上限拒绝。
            reset_tool_call_identity(token)
            token = bind_tool_call_identity(
                ToolCallIdentity(namespace=f"chat-turn-{seed.turn_id}", logical_call_id="call-op-6")
            )
            rejected = await submit_operation(
                runtime, "update_library_item", {"item_id": item_id(1), "title": "第六项"}
            )
            assert rejected["error"] == "OPERATION_PROPOSAL_LIMIT"
        finally:
            reset_tool_call_identity(token)


@pytest.mark.anyio
async def test_plan_replay_at_budget_limit_returns_original_receipt(
    tmp_path: Path,
) -> None:
    """plan_batch_operations 已提交后重放：预算满仍返回原 Run 回执。"""
    from app.modules.agent.runs.plans import submit_batch_plan
    from app.modules.agent.runs.schemas import AuthMode
    from app.modules.agent.runtime import MAX_OPERATION_PROPOSALS_PER_TURN

    db_path = tmp_path / "knowrealm.db"
    await run_migrations(db_path)
    _engine, session_factory = create_database(db_path)
    try:
        seed = await _seed_turn(session_factory)
        receipt = {"ok": True, "run": {"run_id": "run-1", "added_item_count": 2}}
        fingerprint = effect_args_fingerprint({"items": ["x"]})
        async with session_factory() as session, session.begin():
            session.add(
                ChatTurnToolEffect(
                    id="seed-plan-effect",
                    turn_id=seed.turn_id,
                    namespace=f"chat-turn-{seed.turn_id}",
                    logical_call_id="call-plan-1",
                    effect_index=0,
                    tool_name="plan_batch_operations",
                    args_fingerprint=fingerprint,
                    status="SUCCEEDED",
                    result_json=json.dumps(receipt, ensure_ascii=False),
                )
            )
        runtime = AgentRuntimeContext(
            session_factory=session_factory,
            session_id=seed.session_id,
            auth_mode=AuthMode.FULL_ACCESS,
            turn_id=seed.turn_id,
            turn_claim_token="claim-test",
        )
        runtime.budget.operations_created = MAX_OPERATION_PROPOSALS_PER_TURN
        token = bind_tool_call_identity(
            ToolCallIdentity(namespace=f"chat-turn-{seed.turn_id}", logical_call_id="call-plan-1")
        )
        try:
            assert await submit_batch_plan(runtime, {"items": ["x"]}) == receipt
            assert runtime.budget.operations_created == MAX_OPERATION_PROPOSALS_PER_TURN
        finally:
            reset_tool_call_identity(token)
    finally:
        await _engine.dispose()


@pytest.mark.anyio
async def test_restore_budget_counts_only_operation_scoped_effects(
    tmp_path: Path,
) -> None:
    """恢复口径：操作预算只数递增入口效果行；全部副作用口径（checkpoint
    缺失分流）保持含记忆与入库逐项行。"""
    from app.modules.agent.operations.registry import budget_counted_effect_tool_names

    db_path = tmp_path / "knowrealm.db"
    await run_migrations(db_path)
    _engine, session_factory = create_database(db_path)
    try:
        seed = await _seed_turn(session_factory)
        rows = [
            ("update_library_item", 0),
            ("plan_batch_operations", 0),
            ("undo_operation", 0),
            ("propose_memory", 0),
            ("propose_ingest", 1),
        ]
        async with session_factory() as session, session.begin():
            for i, (tool, index) in enumerate(rows):
                session.add(
                    ChatTurnToolEffect(
                        id=f"seed-{i}",
                        turn_id=seed.turn_id,
                        namespace=f"chat-turn-{seed.turn_id}",
                        logical_call_id=f"call-{tool}-{i}",
                        effect_index=index,
                        tool_name=tool,
                        args_fingerprint=f"fp-{i}",
                        status="SUCCEEDED",
                        result_json="{}",
                    )
                )
        scoped = budget_counted_effect_tool_names()
        assert {"update_library_item", "plan_batch_operations", "undo_operation"} <= scoped
        assert "propose_memory" not in scoped and "propose_ingest" not in scoped
        async with session_factory() as session:
            operations = await count_turn_effects(session, seed.turn_id, tool_names=scoped)
            total = await count_turn_effects(session, seed.turn_id)
        assert operations == 3
        assert total == 5
    finally:
        await _engine.dispose()


# ---------------------------------------------------------------------------
@pytest.mark.anyio
@pytest.mark.parametrize("status", ["INTERRUPTED", "QUEUED"])
async def test_resume_preserves_output_and_cursor(tmp_path: Path, status: str) -> None:
    """首次继续与排队状态的重复继续都返回正文、过程和游标一致的完整快照。"""
    from app.modules.agent.turns.models import ChatTurn, ChatTurnEvent
    from app.modules.agent.turns.service import ChatTurnService
    from tests.test_agent_undo_retry import bare_db

    async with bare_db(tmp_path) as factory:
        seed = await _seed_turn(factory)
        async with factory() as session, session.begin():
            turn = await session.get(ChatTurn, seed.turn_id)
            assert turn is not None
            turn.status = status
            turn.last_seq = 1
            session.add(
                ChatTurnEvent(
                    turn_id=seed.turn_id,
                    seq=1,
                    attempt=1,
                    output_revision=1,
                    type="token",
                    segment_id="saved-segment",
                    payload_json=json.dumps({"text": "已保存的正文"}, ensure_ascii=False),
                )
            )
        resumed = await ChatTurnService.resume_turn(
            session_factory=factory, data_dir=tmp_path, turn_id=seed.turn_id
        )
        authoritative = await ChatTurnService.get_snapshot(factory, seed.turn_id)
        assert resumed is not None and authoritative is not None
        assert resumed.output_text == "已保存的正文"
        assert resumed.last_seq == 1
        assert resumed.process is not None
        assert resumed == authoritative


@pytest.mark.anyio
@pytest.mark.parametrize("interleaving", ["queued", "next_wait", "cancelled"])
async def test_concurrent_compaction_resume_adds_allowance_once(
    tmp_path: Path, interleaving: str
) -> None:
    from sqlalchemy import func, select
    from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

    from app.db.base import utcnow
    from app.modules.agent.budget.policy import POLICY_VERSION
    from app.modules.agent.context_budget.models import ChatContextInput
    from app.modules.agent.context_budget.policy import policy_for
    from app.modules.agent.context_budget.service import bind_context
    from app.modules.agent.graph import CHAT_GRAPH_VERSION
    from app.modules.agent.turns.models import ChatTurn
    from app.modules.agent.turns.runtime import ActiveTurnRegistry
    from app.modules.agent.turns.schemas import ChatTurnWaitingKind
    from app.modules.agent.turns.service import ChatTurnService, turn_job_input
    from app.modules.jobs.models import ProcessingJob
    from app.modules.settings.config import LlmProviderConfig
    from app.shared.errors import CodedHTTPException
    from tests.test_agent_undo_retry import bare_db

    provider = LlmProviderConfig(
        "https://stub.example.com/v1",
        "sk-test",
        "stub-chat-model",
        ModelBudgetConfig(context_window=128000),
    )
    save_llm_provider(
        tmp_path,
        base_url=provider.base_url,
        api_key=provider.api_key,
        model=provider.model,
        clear_api_key=False,
        model_budget=provider.model_budget,
    )
    grant_llm_consent(tmp_path)
    async with bare_db(tmp_path) as factory:
        seed = await _seed_turn(factory)
        async with factory() as session, session.begin():
            turn = await session.get(ChatTurn, seed.turn_id)
            assert turn is not None
            turn.status = "WAITING_USER"
            turn.waiting_reason = json.dumps(
                {"kind": "CONTEXT_COMPACTION_LIMIT", "detail": "额度耗尽"}
            )
            turn.execution_json = json.dumps(
                {
                    "context_policy_version": 1,
                    "budget_policy_version": POLICY_VERSION,
                    "graph_version": CHAT_GRAPH_VERSION,
                    "provider_base_url": provider.base_url,
                    "provider_model": provider.model,
                }
            )
            await bind_context(session, seed.turn_id, seed.session_id, policy_for(provider))

        first_read = asyncio.Event()
        both_read = asyncio.Event()
        release_second = asyncio.Event()
        reads = 0

        class ReadBarrierSession(AsyncSession):
            async def get(self, entity: Any, ident: Any, **kwargs: Any) -> Any:
                nonlocal reads
                row = await super().get(entity, ident, **kwargs)
                if entity is ChatTurn and ident == seed.turn_id and reads < 2:
                    reads += 1
                    assert row is not None and row.status == "WAITING_USER"
                    if reads == 1:
                        first_read.set()
                        await both_read.wait()
                    else:
                        both_read.set()
                        await release_second.wait()
                return row

        gated_factory: async_sessionmaker[AsyncSession] = async_sessionmaker(
            factory.kw["bind"],
            class_=ReadBarrierSession,
            expire_on_commit=False,
        )
        first_task = asyncio.create_task(
            ChatTurnService.resume_turn(
                session_factory=gated_factory,
                data_dir=tmp_path,
                turn_id=seed.turn_id,
            )
        )
        await asyncio.wait_for(first_read.wait(), timeout=10)
        second_task = asyncio.create_task(
            ChatTurnService.resume_turn(
                session_factory=gated_factory,
                data_dir=tmp_path,
                turn_id=seed.turn_id,
            )
        )
        try:
            first = await asyncio.wait_for(first_task, timeout=10)
            assert first is not None and first.status == "QUEUED"
            if interleaving == "next_wait":
                async with factory() as session, session.begin():
                    turn = await session.get(ChatTurn, seed.turn_id)
                    assert turn is not None
                    turn.status = "RUNNING"
                    turn.updated_at = utcnow()
                    job = await session.scalar(
                        select(ProcessingJob).where(
                            ProcessingJob.input_json == turn_job_input(seed.turn_id)
                        )
                    )
                    assert job is not None
                    job.status = "SUCCEEDED"
                assert await ChatTurnService.finalize_waiting(
                    session_factory=factory,
                    turn_id=seed.turn_id,
                    claim_token="claim-test",
                    kind=ChatTurnWaitingKind.CONTEXT_COMPACTION_LIMIT,
                    detail="额度耗尽",
                )
            elif interleaving == "cancelled":
                cancelled = await ChatTurnService.cancel_turn(
                    session_factory=factory, turn_id=seed.turn_id, active=ActiveTurnRegistry()
                )
                assert cancelled is not None and cancelled.status == "CANCELLED"
            release_second.set()
            second = await asyncio.wait_for(second_task, timeout=10)
            assert (
                second is not None
                and second.status
                == {
                    "queued": "QUEUED",
                    "next_wait": "WAITING_USER",
                    "cancelled": "CANCELLED",
                }[interleaving]
            )
            async with factory() as session:
                bound = await session.get(ChatContextInput, seed.turn_id)
                assert bound is not None and bound.summary_allowance == 8
                jobs = await session.scalar(
                    select(func.count())
                    .select_from(ProcessingJob)
                    .where(
                        ProcessingJob.input_json == turn_job_input(seed.turn_id),
                    )
                )
                assert jobs == 1
            if interleaving == "cancelled":
                with pytest.raises(CodedHTTPException, match="CHAT_TURN_CANCEL_IN_PROGRESS"):
                    await ChatTurnService.resume_turn(
                        session_factory=factory, data_dir=tmp_path, turn_id=seed.turn_id
                    )
            else:
                for _ in range(2):
                    repeated = await ChatTurnService.resume_turn(
                        session_factory=factory, data_dir=tmp_path, turn_id=seed.turn_id
                    )
                    assert repeated is not None and repeated.status == "QUEUED"
                async with factory() as session:
                    bound = await session.get(ChatContextInput, seed.turn_id)
                    assert bound is not None
                    assert bound.summary_allowance == (12 if interleaving == "next_wait" else 8)
        finally:
            release_second.set()
            await asyncio.gather(first_task, second_task, return_exceptions=True)


# ---------------------------------------------------------------------------
# T09：五项工具第三项提交后崩溃 → 只补后两项，五项身份稳定。
# 崩溃现场＝前 3 项效果行已 SUCCEEDED（同事务业务）；恢复重放整工具调用。


@pytest.mark.anyio
async def test_t09_multi_effect_third_committed_only_completes_rest(
    tmp_path: Path,
) -> None:
    db_path = tmp_path / "knowrealm.db"
    await run_migrations(db_path)
    _engine, session_factory = create_database(db_path)
    seed = await _seed_turn(session_factory)
    from app.modules.agent.tools.propose_ingest import (
        PROPOSE_INGEST_TOOL_NAME,
        propose_ingest,
    )
    from app.modules.library.proposals import ProposalService
    from app.modules.library.schemas import ProposalCreateRequest, ProposalType

    sources = [{"url": f"https://s{i}.example.com", "title": f"来源{i}"} for i in range(5)]
    runtime = _runtime_for(session_factory, seed)
    identity_token = bind_agent_runtime_context(runtime)
    tool_token = bind_tool_call_identity(
        ToolCallIdentity(namespace=f"chat-turn-{seed.turn_id}", logical_call_id="call-i1")
    )
    try:
        # 崩溃现场：前 3 项已真实提交（业务+效果行同事务 SUCCEEDED），后 2 项
        # 未达（效果行 PLANNED 计划固定）。
        for index in range(3):
            effect_args = (index, sources[index]["url"], sources[index]["title"])
            preparation = await prepare_effect(
                runtime, PROPOSE_INGEST_TOOL_NAME, effect_args, effect_index=index
            )
            assert preparation is not None and preparation.replay is None
            async with session_factory() as session, session.begin():
                proposal = await ProposalService.create_core(
                    session,
                    ProposalCreateRequest(
                        proposal_type=ProposalType.RESEARCH_INGEST,
                        payload={
                            "url": sources[index]["url"],
                            "title": sources[index]["title"],
                            "course_id": None,
                        },
                        session_id=seed.session_id,
                    ),
                )
                await complete_effect(
                    session,
                    runtime,
                    PROPOSE_INGEST_TOOL_NAME,
                    effect_args,
                    effect_index=index,
                    result={"proposal_id": proposal.id},
                )
        # 恢复重放：同一逻辑调用整体重放——前 3 项命中复用原提案 ID，只补
        # 后 2 项；返回包含原五项身份的完整结果。
        payload = json.loads(await propose_ingest.ainvoke({"sources": sources}))
        assert payload["ok"] is True
        assert len(payload["proposals"]) == 5
        assert [entry["url"] for entry in payload["proposals"]] == [
            f"https://s{i}.example.com" for i in range(5)
        ]
        # 更晚崩溃后的再次重放：全部命中，五项身份与对象不变。
        replayed = json.loads(await propose_ingest.ainvoke({"sources": sources}))
        assert replayed == payload
    finally:
        reset_tool_call_identity(tool_token)
        reset_agent_runtime_context(identity_token)
    proposals = await db_rows(
        db_path.parent,
        "SELECT json_extract(payload_json, '$.url') FROM agent_proposals"
        " WHERE proposal_type = 'RESEARCH_INGEST'"
        " ORDER BY json_extract(payload_json, '$.url')",
    )
    assert [row[0] for row in proposals] == [f"https://s{i}.example.com" for i in range(5)]
    effects = await db_rows(
        db_path.parent,
        "SELECT effect_index, status FROM chat_turn_tool_effects WHERE turn_id = ?"
        " ORDER BY effect_index",
        (seed.turn_id,),
    )
    assert [row[0] for row in effects] == [0, 1, 2, 3, 4]
    assert all(row[1] == "SUCCEEDED" for row in effects)
    await _engine.dispose()


# ---------------------------------------------------------------------------
# T10：图已完成、最终消息未提交时崩溃 → 仅补写消息与终态，模型调用不增加。
# 崩溃现场构造：保留 checkpoint（patch adelete_thread 为 no-op）正常完成一轮，
# 再回退业务侧（assistant / 终态 / done 事件）＝「图完成、业务未提交」。


@pytest.mark.anyio
@pytest.mark.parametrize(
    "stored_graph_version",
    [CHAT_GRAPH_VERSION, "chat-graph-v22", "chat-graph-v21", "chat-graph-v20"],
)
async def test_t10_graph_done_assistant_missing_backfills_without_model(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, stored_graph_version: str | None
) -> None:
    def _keep_checkpoint(mp: pytest.MonkeyPatch) -> None:
        async def _noop_delete_thread(self: Any, _thread_id: str) -> None:
            return None

        mp.setattr(
            "langgraph.checkpoint.sqlite.aio.AsyncSqliteSaver.adelete_thread",
            _noop_delete_thread,
        )

    async with recovery_app(tmp_path, monkeypatch, patches=_keep_checkpoint) as (
        _app,
        client,
        _captured,
    ):
        session_id = await create_session(client)
        submitted = await submit(client, session_id, "图完成问题", request_id="req-t10-0001")
        turn_id = str(submitted.json()["id"])
        final = await wait_terminal(client, turn_id)
        assert final["status"] == "COMPLETED"
        # 回退业务侧＝图完成与业务提交之间的崩溃窗口（checkpoint 完整保留）。
        async with aiosqlite.connect(tmp_path / "knowrealm.db") as connection:
            await connection.execute(
                "DELETE FROM chat_messages WHERE session_id = ? AND role = 'ASSISTANT'",
                (session_id,),
            )
            await connection.execute(
                "UPDATE chat_turns SET status = 'INTERRUPTED', final_message_id = NULL,"
                " finished_at = NULL, last_seq = 0 WHERE id = ?",
                (turn_id,),
            )
            await connection.execute("DELETE FROM chat_turn_events WHERE turn_id = ?", (turn_id,))
            if stored_graph_version is not None:
                await connection.execute(
                    "UPDATE chat_turns SET execution_json = "
                    "json_set(execution_json, '$.graph_version', ?) WHERE id = ?",
                    (stored_graph_version, turn_id),
                )
            await connection.execute(
                "INSERT INTO processing_jobs (id, job_type, status, progress, attempts,"
                " max_attempts, input_json, created_at, updated_at)"
                " VALUES (?, 'CHAT_TURN', 'PENDING', 0, 0, 1, ?, '2026-10-10T00:00:00Z',"
                " '2026-10-10T00:00:00Z')",
                (f"job-t10-{uuid4()}", json.dumps({"turn_id": turn_id}, separators=(",", ":"))),
            )
            await connection.commit()

    async with recovery_app(tmp_path, monkeypatch) as (_app2, client2, captured2):
        resumed = await client2.post(f"/api/chat-turns/{turn_id}/resume", json={})
        assert resumed.status_code == 200
        if stored_graph_version != CHAT_GRAPH_VERSION:
            waiting = await wait_stable_status(client2, turn_id, ("WAITING_USER",))
            assert waiting["waiting_reason"]["kind"] == "GRAPH_INCOMPATIBLE"
            assert captured2 == []
            return
        final = await wait_terminal(client2, turn_id)
        assert final["status"] == "COMPLETED"
        assert final["output_text"] == "回答完成了"
        # 补写路径不调用模型：重启实例模型零调用（模型调用次数不增加）。
        assert captured2 == []
        assistants = await db_rows(
            tmp_path,
            "SELECT COUNT(*) FROM chat_messages WHERE session_id = ? AND role = 'ASSISTANT'",
            (session_id,),
        )
        assert assistants[0][0] == 1


# ---------------------------------------------------------------------------
# T14：供应商身份变化 → 保留输出等待；恢复原配置后 resume 继续。


@pytest.mark.anyio
async def test_t14_provider_change_waits_then_resumes(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    gate = asyncio.Event()
    replies: list[StubReply] = [GatedReply(prefix=("崩溃前",), release=gate)]
    async with recovery_app(tmp_path, monkeypatch, replies=replies) as (_app, client, _captured):
        session_id = await create_session(client)
        submitted = await submit(client, session_id, "供应商问题", request_id="req-t14-0001")
        turn_id = str(submitted.json()["id"])
        await wait_running_progress(client, turn_id, min_seq=1)

    # 崩溃后更换供应商（不同 base_url / model）再重启：恢复条件重验拦截。
    async with recovery_app(
        tmp_path,
        monkeypatch,
        provider=("https://other.example.com/v1", "sk-other", "other-model"),
    ) as (_app2, client2, _captured2):
        state = await wait_stable_status(client2, turn_id, ("WAITING_USER",))
        assert state["waiting_reason"]["kind"] == "PROVIDER_CHANGED"
        assert state["output_text"] == "崩溃前"
        # 条件未恢复：resume 明确拒绝（不静默换服务继续出网）。
        denied = await client2.post(f"/api/chat-turns/{turn_id}/resume", json={})
        assert denied.status_code == 409

    # 恢复原配置后 resume：重新排队并续跑完成（原轮次身份不变）。
    async with recovery_app(tmp_path, monkeypatch) as (_app3, client3, _captured3):
        resumed = await client3.post(f"/api/chat-turns/{turn_id}/resume", json={})
        assert resumed.status_code == 200
        final = await wait_terminal(client3, turn_id)
        assert final["status"] == "COMPLETED"
        turns = await db_rows(
            tmp_path, "SELECT COUNT(*) FROM chat_turns WHERE session_id = ?", (session_id,)
        )
        assert turns[0][0] == 1


# ---------------------------------------------------------------------------
# T14 补充：同服务换密钥使外发同意失效——无记忆轮次恢复同样重验同意
# （规格 §12「密钥或地址变化导致同意失效时，先重新确认」，codex 审查 P1）。


@pytest.mark.anyio
async def test_t14_api_key_rotation_blocks_resume_until_reconsent(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    gate = asyncio.Event()
    replies: list[StubReply] = [GatedReply(prefix=("崩溃前",), release=gate)]
    async with recovery_app(tmp_path, monkeypatch, replies=replies) as (_app, client, _captured):
        session_id = await create_session(client)
        submitted = await submit(client, session_id, "换密钥问题", request_id="req-t14b-0001")
        turn_id = str(submitted.json()["id"])
        await wait_running_progress(client, turn_id, min_seq=1)

    # 崩溃后同地址同模型换密钥、不重新授予同意：地址/模型比对放行，同意
    # 指纹失配必须拦截（凭据不落盘，密钥变化只能经同意指纹检测）。
    async with recovery_app(
        tmp_path,
        monkeypatch,
        provider=("https://stub.example.com/v1", "sk-rotated", "stub-chat-model"),
        consent=False,
    ) as (_app2, client2, _captured2):
        state = await wait_stable_status(client2, turn_id, ("WAITING_USER",))
        assert state["waiting_reason"]["kind"] == "OUTBOUND_CONSENT_REVOKED"
        assert state["output_text"] == "崩溃前"
        # 条件未恢复（同意仍指向旧密钥指纹）：resume 明确拒绝。
        denied = await client2.post(f"/api/chat-turns/{turn_id}/resume", json={})
        assert denied.status_code == 409

    # 重新授予同意（新密钥指纹）后 resume：重新排队并续跑完成。
    async with recovery_app(
        tmp_path,
        monkeypatch,
        provider=("https://stub.example.com/v1", "sk-rotated", "stub-chat-model"),
    ) as (_app3, client3, _captured3):
        resumed = await client3.post(f"/api/chat-turns/{turn_id}/resume", json={})
        assert resumed.status_code == 200
        final = await wait_terminal(client3, turn_id)
        assert final["status"] == "COMPLETED"
        turns = await db_rows(
            tmp_path, "SELECT COUNT(*) FROM chat_turns WHERE session_id = ?", (session_id,)
        )
        assert turns[0][0] == 1


# ---------------------------------------------------------------------------
# T22：预算跨恢复累计——已消耗的检索调用次数不因重启重置。


@pytest.mark.anyio
async def test_t22_budget_accumulates_across_recovery(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    gate = asyncio.Event()
    replies: list[StubReply] = [GatedReply(prefix=("崩溃前",), release=gate)]
    async with recovery_app(tmp_path, monkeypatch, replies=replies) as (_app, client, _captured):
        session_id = await create_session(client, scope="ALL")
        submitted = await submit(client, session_id, "预算问题", request_id="req-t22-0001")
        turn_id = str(submitted.json()["id"])
        await wait_running_progress(client, turn_id, min_seq=1)
        # Q3/Q4：消费事实独立于展示事件；模拟首轮六个已提交准入窗口。
        # 展示事件继续保留以验证恢复投影，但不再用于重建额度。
        async with aiosqlite.connect(tmp_path / "knowrealm.db") as connection:
            for seq in range(2, 8):
                payload = json.dumps(
                    {"tool": "search_library", "query": "q", "tool_call_id": f"call-b{seq}"},
                    ensure_ascii=False,
                    separators=(",", ":"),
                )
                await connection.execute(
                    "INSERT INTO chat_turn_budget_calls"
                    " (id, turn_id, namespace, logical_call_id, tool_name,"
                    " args_fingerprint, policy_version) VALUES (?, ?, ?, ?, ?, ?, 1)",
                    (
                        f"budget-{seq}",
                        turn_id,
                        f"chat-turn-{turn_id}",
                        f"call-b{seq}",
                        "search_library",
                        effect_args_fingerprint({"query": "q"}),
                    ),
                )
                await connection.execute(
                    "INSERT INTO chat_turn_events (turn_id, seq, attempt, output_revision,"
                    " type, tool_call_id, payload_json, created_at)"
                    " VALUES (?, ?, 1, 1, 'tool_call', ?, ?,"
                    " '2026-10-10T00:00:00Z')",
                    (turn_id, seq, f"call-b{seq}", payload),
                )
            await connection.execute("UPDATE chat_turns SET last_seq = 7 WHERE id = ?", (turn_id,))
            await connection.commit()

    async with recovery_app(
        tmp_path,
        monkeypatch,
        replies=[
            ToolCallReply(tool="search_library", args={"query": "再查一次"}, call_id="call-l1"),
            list(STUB_REPLY),
        ],
    ) as (_app2, client2, captured2):
        final = await wait_terminal(client2, turn_id)
        assert final["status"] == "COMPLETED"
        # 预算已恢复累计：续跑后的新检索被拒——预算上限载荷（message 提示）
        # 作为 ToolMessage 进入模型输入（事件载荷只投影 hits/ok，message 在
        # 模型侧可观察），不因重启重置为 0。
        tool_texts = [
            str(getattr(message, "content", ""))
            for messages in captured2
            for message in messages
            if type(message).__name__ == "ToolMessage"
        ]
        assert any("上限" in text for text in tool_texts), f"续跑后的检索未被预算拒绝: {tool_texts}"
