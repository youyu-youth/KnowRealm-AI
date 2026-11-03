"""固定任务/版本延展和旧卡重新预览的公开接口回归。"""

import asyncio
import json
from collections.abc import AsyncIterator
from pathlib import Path
from typing import Any
from uuid import uuid4

import aiosqlite
import pytest
from httpx import AsyncClient
from langchain_core.messages import ToolMessage
from langchain_core.outputs import ChatGenerationChunk
from sqlalchemy import text

from app.modules.agent.runs.schemas import AuthMode
from app.modules.agent.runs.worker import advance_run, advance_step
from app.modules.agent.runtime import (
    AgentRuntimeContext,
    bind_agent_runtime_context,
    reset_agent_runtime_context,
)
from app.modules.agent.tools.plan_batch_operations import plan_batch_operations
from app.modules.jobs.runner import ClaimedJob, JobRunner
from tests.test_plan_editing import plan_app

COURSE = {
    "action": "create_course",
    "name": "Redis",
    "learning_context": "INTEREST",
    "depth": "BEGINNER",
}


@pytest.mark.anyio
@pytest.mark.parametrize("mode", list(AuthMode))
async def test_agent_append_revises_unapproved_plan_without_starting_another_run(
    tmp_path: Path, mode: AuthMode
) -> None:
    async with plan_app(tmp_path) as (client, factory):
        sid = (await client.post("/api/chat-sessions", json={"scope": "FREE"})).json()["id"]
        created = await client.post(
            "/api/proposals",
            json={
                "proposal_type": "OP_BATCH",
                "session_id": sid,
                "payload": {"intent": "NEW", "items": [COURSE]},
            },
        )
        pid = created.json()["id"]
        before = (await client.get(f"/api/proposals/{pid}/batch-draft")).json()
        items = [
            COURSE,
            {
                "action": "add_text_record_to_course",
                "course_id": {"step": 0, "field": "course_id"},
                "content": "追加的 JDBC 事务笔记",
                "depends_on": [0],
            },
        ]
        token = bind_agent_runtime_context(
            AgentRuntimeContext(session_factory=factory, session_id=sid, auth_mode=mode)
        )
        try:
            result = json.loads(
                await plan_batch_operations.ainvoke(
                    {"proposal_id": pid, "base_revision": 1, "items": items}
                )
            )
        finally:
            reset_agent_runtime_context(token)
        assert result["ok"] and result["plan_proposal"]["proposal_id"] == pid, result
        after = (await client.get(f"/api/proposals/{pid}/batch-draft")).json()
        assert after["id"] == before["id"] and after["revision"] == 2
        assert len(after["payload"]["items"]) == 2
        assert after["proposal_status"] == "PENDING"
        assert len((await client.get("/api/proposals", params={"session_id": sid})).json()) == 1
        async with factory() as session:
            assert await session.scalar(text("SELECT COUNT(*) FROM agent_runs")) == 0
            assert await session.scalar(text("SELECT COUNT(*) FROM courses")) == 0
        stale = await client.post(
            f"/api/proposals/{pid}/confirm",
            json={"draft_id": before["id"], "draft_revision": 1},
        )
        assert stale.status_code == 409 and stale.json()["code"] == "BATCH_DRAFT_REVISION_CONFLICT"
        result = await approve(client, pid)
        assert (await approve(client, pid)) == result
        await advance_run(factory, str(result["run_id"]))
        async with factory() as session:
            assert await session.scalar(text("SELECT COUNT(*) FROM agent_runs")) == 1
            assert await session.scalar(text("SELECT COUNT(*) FROM courses")) == 1
            assert await session.scalar(text("SELECT COUNT(*) FROM records")) == 1


@pytest.mark.anyio
async def test_pending_plan_query_and_revision_reject_other_sessions_and_stale_writes(
    tmp_path: Path,
) -> None:
    from app.modules.agent.tools.get_batch_plan import get_batch_plan

    async with plan_app(tmp_path) as (client, factory):
        sid = (await client.post("/api/chat-sessions", json={"scope": "FREE"})).json()["id"]
        other = (await client.post("/api/chat-sessions", json={"scope": "FREE"})).json()["id"]
        created = await client.post(
            "/api/proposals",
            json={
                "proposal_type": "OP_BATCH",
                "session_id": sid,
                "payload": {"intent": "NEW", "items": [COURSE]},
            },
        )
        pid = created.json()["id"]
        before = (await client.get(f"/api/proposals/{pid}/batch-draft")).json()
        for session_id in (other, sid):
            runtime = AgentRuntimeContext(session_factory=factory, session_id=session_id)
            token = bind_agent_runtime_context(runtime)
            try:
                query = json.loads(await get_batch_plan.ainvoke({}))
                assert len(query["plans"]) == (1 if session_id == sid else 0)
                read = json.loads(await get_batch_plan.ainvoke({"proposal_id": pid}))
                args = {"proposal_id": pid, "base_revision": 1, "items": [COURSE]}
                result = json.loads(await plan_batch_operations.ainvoke(args))
                if session_id == other:
                    assert read["error"] == result["error"] == "PROPOSAL_NOT_FOUND"
                    assert (await client.get(f"/api/proposals/{pid}/batch-draft")).json() == before
                else:
                    assert read["plans"][0]["revision"] == 1
                    assert result["ok"], result
                    stale = json.loads(await plan_batch_operations.ainvoke(args))
                    assert stale["error"] == "BATCH_DRAFT_REVISION_CONFLICT"
                    unsupported = json.loads(
                        await plan_batch_operations.ainvoke(
                            {**args, "base_revision": 2, "intent": "NEW"}
                        )
                    )
                    assert unsupported["error"] == "PROPOSAL_PAYLOAD_INVALID"
                    after = (await client.get(f"/api/proposals/{pid}/batch-draft")).json()
                    assert after["revision"] == 2
                assert runtime.budget.calls_used == 2 and runtime.budget.chars_fed > 0
            finally:
                reset_agent_runtime_context(token)


@pytest.mark.anyio
async def test_agent_reads_saved_pending_plan_and_appends_in_place(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, hold_background_claims: asyncio.Event
) -> None:
    from app.modules.agent.graph import resolve_agent_config
    from app.modules.agent.schemas import AgentId
    from tests.test_chat_turns import (
        STUB_REPLY,
        StubChatModel,
        StubReply,
        ToolCallReply,
        create_session,
        submit,
        wait_terminal,
    )
    from tests.test_chat_turns_recovery import recovery_app

    revision: dict[str, Any] = {}
    replies: list[StubReply] = [
        ToolCallReply("get_batch_plan", {}, "read-pending"),
        ToolCallReply("plan_batch_operations", revision, "append-pending"),
        STUB_REPLY,
    ]

    class AppendModel(StubChatModel):
        async def _astream(
            self, messages: Any, stop: Any = None, run_manager: Any = None, **kwargs: Any
        ) -> AsyncIterator[ChatGenerationChunk]:
            assert "get_batch_plan" in {tool.name for tool in kwargs["tools"]}
            result = next(
                (m for m in messages if isinstance(m, ToolMessage) and m.name == "get_batch_plan"),
                None,
            )
            if result is not None:
                assert isinstance(result.content, str)
                plans = json.loads(result.content)["plans"]
                assert len(plans) == 1
                saved = plans[0]
                assert saved["payload"]["items"][0]["name"] == "手工修改后的课程"
                revision.update(
                    proposal_id=saved["proposal_id"],
                    base_revision=saved["revision"],
                    items=[*saved["payload"]["items"], {**COURSE, "name": "追加课程"}],
                )
            async for chunk in super()._astream(
                messages, stop=stop, run_manager=run_manager, **kwargs
            ):
                yield chunk

    async with recovery_app(tmp_path, monkeypatch, replies=replies) as (app, client, captured):
        AppendModel.captured = captured
        AppendModel.replies = replies
        monkeypatch.setattr("app.modules.llm.service.ChatOpenAI", AppendModel)
        sid = await create_session(client, scope="FREE")
        created = await client.post(
            "/api/proposals",
            json={
                "proposal_type": "OP_BATCH",
                "session_id": sid,
                "payload": {"intent": "NEW", "items": [COURSE]},
            },
        )
        pid = created.json()["id"]
        changed = await client.put(
            f"/api/proposals/{pid}/batch-draft",
            json={"base_revision": 1, "items": [{**COURSE, "name": "手工修改后的课程"}]},
        )
        assert changed.status_code == 200, changed.text
        hold_background_claims.set()
        submitted = await submit(
            client, sid, "给刚才的待批准计划追加一个课程", request_id="append-pending-plan"
        )
        assert submitted.status_code == 202, submitted.text
        terminal = await wait_terminal(client, submitted.json()["id"])
        assert terminal["status"] == "COMPLETED", terminal
        plans = (await client.get("/api/proposals", params={"session_id": sid})).json()
        assert len(plans) == 1 and plans[0]["id"] == pid
        saved = (await client.get(f"/api/proposals/{pid}/batch-draft")).json()
        assert saved["revision"] == 3 and len(saved["payload"]["items"]) == 2
        async with app.state.session_factory() as session:
            assert await session.scalar(text("SELECT COUNT(*) FROM agent_runs")) == 0
        applied = await approve(client, pid)
        detail: dict[str, Any] = {}
        for _ in range(300):
            detail = (await client.get(f"/api/agent/runs/{applied['run_id']}")).json()
            if detail["status"] == "COMPLETED":
                break
            await asyncio.sleep(0.02)
        assert detail["status"] == "COMPLETED", detail
        assert len(detail["operations"]) == 2
        async with app.state.session_factory() as session:
            assert await session.scalar(text("SELECT COUNT(*) FROM agent_runs")) == 1
            assert await session.scalar(text("SELECT COUNT(*) FROM courses")) == 2
        knowledge = resolve_agent_config(
            retrieval=True, web_search_enabled=False, agent_id=AgentId.KNOWLEDGE
        )
        assert "get_batch_plan" not in {tool.name for tool in knowledge.tools}


@pytest.fixture
def anyio_backend() -> str:
    return "asyncio"


@pytest.fixture(autouse=True)
def hold_background_claims(monkeypatch: pytest.MonkeyPatch) -> asyncio.Event:
    # 只控制公开领取接缝的调度时机；执行仍由原 advance_run 验证，不替换领域校验。
    claim = JobRunner[object, ClaimedJob, object].claim_one
    gate = asyncio.Event()

    async def gated_claim(self: JobRunner[object, ClaimedJob, object]) -> ClaimedJob | None:
        try:
            await asyncio.wait_for(gate.wait(), timeout=0.02)
        except TimeoutError:
            return None
        return await claim(self)

    monkeypatch.setattr(JobRunner, "claim_one", gated_claim)
    return gate


async def approve(client: AsyncClient, pid: str) -> dict[str, object]:
    draft = (await client.get(f"/api/proposals/{pid}/batch-draft")).json()
    response = await client.post(
        f"/api/proposals/{pid}/confirm",
        json={"draft_id": draft["id"], "draft_revision": draft["revision"]},
    )
    assert response.status_code == 200, response.text
    return response.json()["result"]


@pytest.mark.anyio
@pytest.mark.parametrize("mode", list(AuthMode))
async def test_extension_requires_explicit_run_version_and_approval(
    tmp_path: Path, mode: AuthMode
) -> None:
    async with plan_app(tmp_path) as (client, factory):
        sid = (await client.post("/api/chat-sessions", json={"scope": "FREE"})).json()["id"]
        created = await client.post(
            "/api/proposals",
            json={
                "proposal_type": "OP_BATCH",
                "session_id": sid,
                "payload": {"intent": "NEW", "items": [COURSE]},
            },
        )
        pid = created.json()["id"]
        draft = (await client.get(f"/api/proposals/{pid}/batch-draft")).json()
        applied = await client.post(
            f"/api/proposals/{pid}/confirm",
            json={"draft_id": draft["id"], "draft_revision": draft["revision"]},
        )
        assert applied.status_code == 200, applied.text
        run_id = applied.json()["result"]["run_id"]
        token = bind_agent_runtime_context(
            AgentRuntimeContext(session_factory=factory, session_id=sid, auth_mode=mode)
        )
        try:
            missing = json.loads(
                await plan_batch_operations.ainvoke({"intent": "EXTEND", "items": [COURSE]})
            )
            assert not missing["ok"], missing
            result = json.loads(
                await plan_batch_operations.ainvoke(
                    {
                        "intent": "EXTEND",
                        "run_id": run_id,
                        "base_plan_version": 1,
                        "items": [{**COURSE, "name": "Redis 实践"}],
                    }
                )
            )
        finally:
            reset_agent_runtime_context(token)
        assert result["ok"] and "plan_proposal" in result, result
        extension_id = result["plan_proposal"]["proposal_id"]
        extension = (await client.get(f"/api/proposals/{extension_id}/batch-draft")).json()
        assert extension["payload"]["run_id"] == run_id
        assert extension["payload"]["base_plan_version"] == 1
        assert (await client.post(f"/api/proposals/{extension_id}/confirm")).status_code == 409
        approved = await client.post(
            f"/api/proposals/{extension_id}/confirm",
            json={"draft_id": extension["id"], "draft_revision": extension["revision"]},
        )
        assert approved.status_code == 200, approved.text
        assert approved.json()["result"]["run_id"] == run_id
        assert approved.json()["result"]["plan_version"] == 2


@pytest.mark.anyio
async def test_stale_extension_repreviews_once_and_never_retargets_finished_run(
    tmp_path: Path,
) -> None:
    async with plan_app(tmp_path) as (client, factory):
        created = await client.post(
            "/api/proposals",
            json={"proposal_type": "OP_BATCH", "payload": {"intent": "NEW", "items": [COURSE]}},
        )
        run_id = (await approve(client, created.json()["id"]))["run_id"]
        extension = {
            "proposal_type": "OP_BATCH",
            "target_type": "agent_run",
            "target_id": run_id,
            "payload": {
                "intent": "EXTEND",
                "run_id": run_id,
                "base_plan_version": 1,
                "plan_version": 2,
                "items": [{**COURSE, "name": "Redis 实践"}],
            },
        }
        a = await client.post("/api/proposals", json=extension)
        b = await client.post("/api/proposals", json=extension)
        assert a.status_code == b.status_code == 201, (a.text, b.text)
        await approve(client, a.json()["id"])
        bid = b.json()["id"]
        draft = (await client.get(f"/api/proposals/{bid}/batch-draft")).json()
        stale = await client.post(
            f"/api/proposals/{bid}/confirm", json={"draft_id": draft["id"], "draft_revision": 1}
        )
        assert stale.status_code == 422, stale.text
        assert (await client.get(f"/api/proposals/{bid}/batch-draft")).json()[
            "error_code"
        ] == "OPERATION_SNAPSHOT_STALE"
        preview = await client.post(
            f"/api/proposals/{bid}/batch-repreview", json={"intent": "EXTEND"}
        )
        assert preview.status_code == 200, preview.text
        assert preview.json()["payload"]["base_plan_version"] == 2
        repeated = await client.post(
            f"/api/proposals/{bid}/batch-repreview", json={"intent": "EXTEND"}
        )
        assert repeated.json()["id"] == preview.json()["id"]
        assert preview.json()["status"] == "PENDING"
        async with factory() as session, session.begin():
            await session.execute(
                text("UPDATE agent_runs SET status='CANCELLED', cancel_requested=1 WHERE id=:id"),
                {"id": run_id},
            )
        pid = preview.json()["id"]
        draft = (await client.get(f"/api/proposals/{pid}/batch-draft")).json()
        cancelled = await client.post(
            f"/api/proposals/{pid}/confirm", json={"draft_id": draft["id"], "draft_revision": 1}
        )
        assert cancelled.status_code == 422, cancelled.text
        blocked = await client.post(
            f"/api/proposals/{pid}/batch-repreview", json={"intent": "EXTEND"}
        )
        assert blocked.status_code == 409 and blocked.json()["code"] == "AGENT_RUN_ALREADY_FINISHED"
        independent = await client.post(
            f"/api/proposals/{pid}/batch-repreview", json={"intent": "NEW"}
        )
        assert independent.status_code == 200, independent.text
        assert independent.json()["target_id"] is None
        new_run = (await approve(client, independent.json()["id"]))["run_id"]
        assert new_run != run_id


@pytest.mark.anyio
async def test_legacy_pending_card_requires_new_preview_without_changing_old_payload(
    tmp_path: Path,
) -> None:
    async with plan_app(tmp_path) as (client, _factory):
        created = await client.post(
            "/api/proposals", json={"proposal_type": "OP_BATCH", "payload": {"items": [COURSE]}}
        )
        assert created.status_code == 201
        pid = created.json()["id"]
        original = created.json()["payload"]
        denied = await client.post(f"/api/proposals/{pid}/confirm")
        assert (
            denied.status_code == 409 and denied.json()["code"] == "BATCH_PLAN_REPREVIEW_REQUIRED"
        )
        preview = await client.post(f"/api/proposals/{pid}/batch-repreview", json={"intent": "NEW"})
        assert preview.status_code == 200, preview.text
        assert preview.json()["id"] != pid
        old = (await client.get("/api/proposals")).json()
        assert next(item for item in old if item["id"] == pid)["payload"] == original
        await approve(client, preview.json()["id"])


@pytest.mark.anyio
async def test_pending_revision_keeps_identity_dependencies_and_contiguous_append(
    tmp_path: Path,
) -> None:
    async with plan_app(tmp_path) as (client, factory):
        created = await client.post(
            "/api/proposals",
            json={
                "proposal_type": "OP_BATCH",
                "payload": {
                    "intent": "NEW",
                    "items": [
                        COURSE,
                        {
                            "action": "create_goal",
                            "goal_type": "SKILL",
                            "title": "掌握 Redis",
                            "course_id": {"step": 0, "field": "course_id"},
                        },
                    ],
                },
            },
        )
        run_id = (await approve(client, created.json()["id"]))["run_id"]
        before = (await client.get(f"/api/agent/runs/{run_id}")).json()["plan"]["items"]
        revision = {**COURSE, "operation_id": before[0]["operation_id"], "name": "Redis 实践"}
        extension = await client.post(
            "/api/proposals",
            json={
                "proposal_type": "OP_BATCH",
                "target_type": "agent_run",
                "target_id": run_id,
                "payload": {
                    "intent": "EXTEND",
                    "run_id": run_id,
                    "base_plan_version": 1,
                    "plan_version": 2,
                    "items": [revision, {**COURSE, "name": "SQL"}],
                },
            },
        )
        assert extension.status_code == 201, extension.text
        pid = extension.json()["id"]
        bad = await client.put(
            f"/api/proposals/{pid}/batch-draft",
            json={"base_revision": 1, "items": [{**COURSE, "name": "SQL"}, revision]},
        )
        assert bad.status_code == 422, bad.text
        await approve(client, pid)
        detail = (await client.get(f"/api/agent/runs/{run_id}")).json()
        items = detail["plan"]["items"]
        assert [item["index"] for item in items] == [0, 1, 2]
        assert [item["operation_id"] for item in items[:2]] == [
            item["operation_id"] for item in before
        ]
        assert items[1]["depends_on"] == before[1]["depends_on"]
        assert items[0]["params"]["name"] == "Redis 实践"
        assert await advance_run(factory, str(run_id)) == "COMPLETED"
        replay = await approve(client, pid)
        assert replay["run_id"] == run_id
        after = (await client.get(f"/api/agent/runs/{run_id}")).json()
        assert len(after["operations"]) == 3


@pytest.mark.anyio
async def test_revision_that_finished_requires_repreview_and_new_operation(tmp_path: Path) -> None:
    async with plan_app(tmp_path) as (client, factory):
        created = await client.post(
            "/api/proposals",
            json={
                "proposal_type": "OP_BATCH",
                "payload": {"intent": "NEW", "items": [COURSE, {**COURSE, "name": "SQL"}]},
            },
        )
        run_id = (await approve(client, created.json()["id"]))["run_id"]
        before = (await client.get(f"/api/agent/runs/{run_id}")).json()
        identity = before["operations"][0]["id"]
        extension = await client.post(
            "/api/proposals",
            json={
                "proposal_type": "OP_BATCH",
                "target_type": "agent_run",
                "target_id": run_id,
                "payload": {
                    "intent": "EXTEND",
                    "run_id": run_id,
                    "base_plan_version": 1,
                    "plan_version": 2,
                    "items": [{**COURSE, "name": "Redis 实践", "operation_id": identity}],
                },
            },
        )
        assert extension.status_code == 201, extension.text
        assert await advance_step(factory, str(run_id))
        succeeded = (await client.get(f"/api/agent/runs/{run_id}")).json()["operations"][0]
        pid = extension.json()["id"]
        draft = (await client.get(f"/api/proposals/{pid}/batch-draft")).json()
        stale = await client.post(
            f"/api/proposals/{pid}/confirm", json={"draft_id": draft["id"], "draft_revision": 1}
        )
        assert stale.status_code == 422, stale.text
        preview = await client.post(
            f"/api/proposals/{pid}/batch-repreview", json={"intent": "EXTEND"}
        )
        assert preview.status_code == 200, preview.text
        assert preview.json()["payload"]["items"][0].get("operation_id") is None
        await approve(client, preview.json()["id"])
        assert await advance_run(factory, str(run_id)) == "COMPLETED"
        after = (await client.get(f"/api/agent/runs/{run_id}")).json()
        assert len(after["operations"]) == 3
        assert after["operations"][0] == succeeded
        assert after["plan"]["items"][2]["params"]["name"] == "Redis 实践"


@pytest.mark.anyio
async def test_v62_upgrade_keeps_legacy_card_run_and_successful_receipt(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    from app.db import migrations

    historical = tmp_path / "migrations-v62"
    historical.mkdir()
    for path in migrations.MIGRATIONS_DIR.glob("*.sql"):
        if int(path.name[:4]) <= 62:
            (historical / path.name).write_bytes(path.read_bytes())
    directory = tmp_path / "KnowRealm"
    directory.mkdir()
    db = directory / "knowrealm.db"
    with monkeypatch.context() as patch:
        patch.setattr(migrations, "MIGRATIONS_DIR", historical)
        await migrations.run_migrations(db)
    run_id, old_id, succeeded_id, pending_id, course_id = (str(uuid4()) for _ in range(5))
    now = "2026-10-27T00:00:00.000000Z"
    receipt = {"course_id": course_id}
    params = {key: value for key, value in COURSE.items() if key != "action"}
    plan: dict[str, object] = {
        "plan_version": 1,
        "items": [
            {
                "index": index,
                "action": "create_course",
                "item_id": None,
                "params": params,
                "operation_id": identity,
                "depends_on": [],
            }
            for index, identity in enumerate((succeeded_id, pending_id))
        ],
    }
    async with aiosqlite.connect(db) as connection:
        assert await (await connection.execute("PRAGMA user_version")).fetchone() == (62,)
        columns = await (
            await connection.execute("PRAGMA table_info(batch_plan_drafts)")
        ).fetchall()
        assert "source_proposal_id" not in {row[1] for row in columns}
        await connection.execute("PRAGMA foreign_keys=ON")
        await connection.execute(
            "INSERT INTO courses(id,name,learning_context,depth,status,created_at,updated_at) "
            "VALUES (?,'Redis 历史','INTEREST','BEGINNER','ACTIVE',?,?)",
            (course_id, now, now),
        )
        await connection.execute(
            "INSERT INTO agent_runs(id,auth_mode,status,plan_json,created_at,updated_at) "
            "VALUES (?,'FULL_ACCESS','RUNNING',?,?,?)",
            (run_id, json.dumps(plan), now, now),
        )
        for identity, status in ((succeeded_id, "SUCCEEDED"), (pending_id, "PLANNED")):
            await connection.execute(
                "INSERT INTO agent_operations(id,run_id,action,level,payload_json,snapshot_json,"
                "status,result_json,created_at,updated_at) "
                "VALUES (?,?,'create_course','L1',?,'{}',?,?,?,?)",
                (
                    identity,
                    run_id,
                    json.dumps(params),
                    status,
                    json.dumps(receipt) if status == "SUCCEEDED" else None,
                    now,
                    now,
                ),
            )
        await connection.execute(
            "INSERT INTO agent_proposals(id,proposal_type,status,target_type,target_id,"
            "payload_json,created_at) "
            "VALUES (?,'OP_BATCH','PENDING','agent_run',?,?,?)",
            (old_id, run_id, json.dumps({"items": [COURSE], "plan_version": 2}), now),
        )
        await connection.commit()
    async with plan_app(tmp_path) as (client, factory):
        assert (await client.post(f"/api/proposals/{old_id}/confirm")).status_code == 409
        before = (await client.get(f"/api/agent/runs/{run_id}")).json()
        assert before["operations"][0]["id"] == succeeded_id
        assert before["operations"][0]["result"] == receipt
        assert await advance_run(factory, run_id) == "COMPLETED"
        after = (await client.get(f"/api/agent/runs/{run_id}")).json()
        assert [op["id"] for op in after["operations"]] == [succeeded_id, pending_id]
        assert after["operations"][0]["result"] == receipt
        assert after["operations"][0]["attempts"] == 1
        preview = await client.post(
            f"/api/proposals/{old_id}/batch-repreview", json={"intent": "NEW"}
        )
        assert preview.status_code == 200, preview.text
        async with factory() as session:
            assert (
                await session.scalar(text("PRAGMA user_version"))
                == migrations.supported_user_version()
            )


@pytest.mark.anyio
async def test_agent_assembly_produces_bound_extension_without_auto_execution(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, hold_background_claims: asyncio.Event
) -> None:
    from tests.test_chat_turns import (
        STUB_REPLY,
        ToolCallReply,
        create_session,
        submit,
        wait_terminal,
    )
    from tests.test_chat_turns_recovery import recovery_app

    arguments: dict[str, object] = {"intent": "EXTEND", "items": [{**COURSE, "name": "SQL"}]}
    async with recovery_app(
        tmp_path,
        monkeypatch,
        replies=[ToolCallReply("plan_batch_operations", arguments, "extend-08"), STUB_REPLY],
    ) as (app, client, captured):
        sid = await create_session(client, scope="FREE")
        created = await client.post(
            "/api/proposals",
            json={
                "proposal_type": "OP_BATCH",
                "session_id": sid,
                "payload": {"intent": "NEW", "items": [COURSE]},
            },
        )
        run_id = (await approve(client, created.json()["id"]))["run_id"]
        async with app.state.session_factory() as session, session.begin():
            await session.execute(
                text("UPDATE agent_runs SET status='WAITING_USER' WHERE id=:id"), {"id": run_id}
            )
        arguments.update(run_id=run_id, base_plan_version=1)
        hold_background_claims.set()
        submitted = await submit(
            client, sid, "向这个任务追加 SQL 课程", request_id="extension-08-assembly"
        )
        assert submitted.status_code == 202, submitted.text
        terminal = await wait_terminal(client, submitted.json()["id"])
        assert terminal["status"] == "COMPLETED", terminal
        proposals = (await client.get("/api/proposals", params={"session_id": sid})).json()
        extensions = [p for p in proposals if p["payload"].get("intent") == "EXTEND"]
        assert len(extensions) == 1 and extensions[0]["status"] == "PENDING"
        assert extensions[0]["payload"]["run_id"] == run_id
        assert extensions[0]["payload"]["base_plan_version"] == 1
        detail = (await client.get(f"/api/agent/runs/{run_id}")).json()
        assert detail["plan_version"] == 1 and len(detail["operations"]) == 1
        assert any(str(run_id) in str(message.content) for message in captured[0])


@pytest.mark.anyio
async def test_agent_queries_and_revises_pending_course_step(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, hold_background_claims: asyncio.Event
) -> None:
    from tests.test_chat_turns import (
        STUB_REPLY,
        StubChatModel,
        StubReply,
        ToolCallReply,
        create_session,
        submit,
        wait_terminal,
    )
    from tests.test_chat_turns_recovery import recovery_app

    query: dict[str, Any] = {}
    revision: dict[str, Any] = {}
    replies: list[StubReply] = [
        ToolCallReply("get_run", {}, "find-run"),
        ToolCallReply("get_run", query, "read-run"),
        ToolCallReply("plan_batch_operations", revision, "revise-course"),
        STUB_REPLY,
    ]

    class RevisionModel(StubChatModel):
        async def _astream(
            self, messages: Any, stop: Any = None, run_manager: Any = None, **kwargs: Any
        ) -> AsyncIterator[ChatGenerationChunk]:
            assert "get_run" in {tool.name for tool in kwargs["tools"]}
            result = next(
                (
                    m
                    for m in reversed(messages)
                    if isinstance(m, ToolMessage) and m.name == "get_run"
                ),
                None,
            )
            if result is not None:
                assert isinstance(result.content, str)
                lookup = json.loads(result.content)
                if "runs" in lookup:
                    assert len(lookup["runs"]) == 1
                    query["run_id"] = lookup["runs"][0]["id"]
                else:
                    detail = lookup["run"]
                    step = next(op for op in detail["operations"] if op["status"] == "PLANNED")
                    assert step["payload"]["name"] == "Redis"
                    revision.update(
                        intent="EXTEND",
                        run_id=detail["id"],
                        base_plan_version=detail["plan_version"],
                        items=[
                            {
                                **step["payload"],
                                "action": step["action"],
                                "operation_id": step["id"],
                                "name": "Redis 实战",
                            }
                        ],
                    )
            async for chunk in super()._astream(
                messages, stop=stop, run_manager=run_manager, **kwargs
            ):
                yield chunk

    async with recovery_app(
        tmp_path,
        monkeypatch,
        replies=replies,
    ) as (app, client, captured):
        RevisionModel.captured = captured
        RevisionModel.replies = replies
        monkeypatch.setattr("app.modules.llm.service.ChatOpenAI", RevisionModel)
        sid = await create_session(client, scope="FREE")
        created = await client.post(
            "/api/proposals",
            json={
                "proposal_type": "OP_BATCH",
                "session_id": sid,
                "payload": {"intent": "NEW", "items": [COURSE]},
            },
        )
        assert created.status_code == 201, created.text
        run_id = (await approve(client, created.json()["id"]))["run_id"]
        before = (await client.get(f"/api/agent/runs/{run_id}")).json()
        async with app.state.session_factory() as session, session.begin():
            await session.execute(
                text("UPDATE agent_runs SET status='WAITING_USER' WHERE id=:id"), {"id": run_id}
            )
        hold_background_claims.set()
        submitted = await submit(
            client, sid, "把尚未执行的建课步骤改名为 Redis 实战", request_id="revise-step"
        )
        terminal = await wait_terminal(client, submitted.json()["id"])
        assert terminal["status"] == "COMPLETED", terminal
        assert any(isinstance(m, ToolMessage) and m.name == "get_run" for m in captured[1])
        proposals = (await client.get("/api/proposals", params={"session_id": sid})).json()
        extension = next(p for p in proposals if p["payload"].get("intent") == "EXTEND")
        assert extension["status"] == "PENDING"
        assert extension["payload"]["items"][0]["operation_id"] == before["operations"][0]["id"]
        pending = (await client.get(f"/api/agent/runs/{run_id}")).json()
        assert len(pending["operations"]) == 1 and pending["plan_version"] == 1
        assert pending["operations"][0]["payload"]["name"] == "Redis"
        await approve(client, extension["id"])
        after = pending
        for _ in range(100):
            after = (await client.get(f"/api/agent/runs/{run_id}")).json()
            if after["status"] == "COMPLETED":
                break
            await asyncio.sleep(0.1)
        assert after["status"] == "COMPLETED", after
        assert after["plan_version"] == 2 and len(after["operations"]) == 1
        assert after["operations"][0]["id"] == before["operations"][0]["id"]
        assert after["operations"][0]["payload"]["name"] == "Redis 实战"
        assert after["operations"][0]["attempts"] == 1
        async with app.state.session_factory() as session:
            assert (await session.execute(text("SELECT name FROM courses"))).scalars().all() == [
                "Redis 实战"
            ]


@pytest.mark.anyio
async def test_run_query_does_not_expose_other_sessions(tmp_path: Path) -> None:
    from app.modules.agent.tools.get_run import get_run

    async with plan_app(tmp_path) as (client, factory):
        owner = (await client.post("/api/chat-sessions", json={"scope": "FREE"})).json()["id"]
        other = (await client.post("/api/chat-sessions", json={"scope": "FREE"})).json()["id"]
        created = await client.post(
            "/api/proposals",
            json={
                "proposal_type": "OP_BATCH",
                "session_id": owner,
                "payload": {"intent": "NEW", "items": [COURSE]},
            },
        )
        run_id = (await approve(client, created.json()["id"]))["run_id"]
        before = (await client.get(f"/api/agent/runs/{run_id}")).json()
        runtime = AgentRuntimeContext(
            session_factory=factory, session_id=other, auth_mode=AuthMode.REQUEST_APPROVAL
        )
        token = bind_agent_runtime_context(runtime)
        try:
            for target in (run_id, str(uuid4())):
                result = json.loads(await get_run.ainvoke({"run_id": target}))
                assert result == {"ok": False, "error": "AGENT_RUN_NOT_FOUND", "run": None}
            assert runtime.budget.calls_used == 2 and runtime.budget.chars_fed > 0
        finally:
            reset_agent_runtime_context(token)
        assert (await client.get(f"/api/agent/runs/{run_id}")).json() == before


@pytest.mark.anyio
async def test_run_lookup_without_id_reports_real_state_and_preserves_terminal_guard(
    tmp_path: Path,
) -> None:
    from app.modules.agent.tools.get_run import get_run

    async with plan_app(tmp_path) as (client, factory):
        sid = (await client.post("/api/chat-sessions", json={"scope": "FREE"})).json()["id"]
        other = (await client.post("/api/chat-sessions", json={"scope": "FREE"})).json()["id"]
        created = await client.post(
            "/api/proposals",
            json={
                "proposal_type": "OP_BATCH",
                "session_id": sid,
                "payload": {"intent": "NEW", "items": [COURSE]},
            },
        )
        run_id = (await approve(client, created.json()["id"]))["run_id"]
        runtime = AgentRuntimeContext(session_factory=factory, session_id=sid)
        token = bind_agent_runtime_context(runtime)
        try:
            active = json.loads(await get_run.ainvoke({}))
            assert len(active["runs"]) == 1
            assert active["runs"][0]["id"] == run_id
            assert active["runs"][0]["status"] == "RUNNING"
            assert active["runs"][0]["plan_version"] == 1
            assert active["runs"][0]["proposal_id"] == created.json()["id"]
            assert await advance_run(factory, str(run_id)) == "COMPLETED"
            finished = json.loads(await get_run.ainvoke({}))
            assert finished["runs"][0]["status"] == "COMPLETED"
            denied = json.loads(
                await plan_batch_operations.ainvoke(
                    {
                        "intent": "EXTEND",
                        "run_id": finished["runs"][0]["id"],
                        "base_plan_version": finished["runs"][0]["plan_version"],
                        "items": [{**COURSE, "name": "不可自动新建"}],
                    }
                )
            )
            assert denied["error"] == "AGENT_RUN_ALREADY_FINISHED"
            assert runtime.budget.calls_used == 2 and runtime.budget.chars_fed > 0
        finally:
            reset_agent_runtime_context(token)
        token = bind_agent_runtime_context(
            AgentRuntimeContext(session_factory=factory, session_id=other)
        )
        try:
            assert json.loads(await get_run.ainvoke({}))["runs"] == []
        finally:
            reset_agent_runtime_context(token)
        async with factory() as session:
            assert await session.scalar(text("SELECT COUNT(*) FROM agent_runs")) == 1
            assert await session.scalar(text("SELECT COUNT(*) FROM agent_proposals")) == 1
