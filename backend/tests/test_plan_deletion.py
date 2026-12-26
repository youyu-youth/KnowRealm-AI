"""版本删除：公开 API、真实 SQLite 与 Agent 装配/执行，模型边界使用既有替身。"""

import json
from pathlib import Path
from typing import Any
from uuid import uuid4

import pytest
from langchain_core.messages import ToolMessage

from app.modules.agent.runs.schemas import AuthMode
from app.modules.agent.tools.delete_plan import delete_plan
from app.modules.agent.tools.get_plan import get_plan
from app.modules.library.proposals import ProposalService
from app.shared.errors import CodedHTTPException
from tests.test_chat_turns import ToolCallReply, create_session, submit, turns_app, wait_terminal
from tests.test_independent_agents import observe_tools
from tests.test_plan_editing import (
    COURSE_ID,
    GOAL_ID,
    ITEM_ID,
    ITEM_ID_2,
    PLAN_ID,
    UNKNOWN_ID,
    bare_db,
    confirm_plan_via_tool,
    invoke_tool,
    load_item,
    plan_app,
    run_sql,
    scalar,
    seed_full_plan,
    seed_item,
    seed_plan,
    table_count,
)


@pytest.fixture
def anyio_backend() -> str:
    return "asyncio"


@pytest.mark.anyio
@pytest.mark.parametrize("historical", [False, True])
async def test_delete_version_api_preserves_facts_and_hides_execution(
    tmp_path: Path, historical: bool
) -> None:
    async with plan_app(tmp_path) as (client, factory):
        await seed_full_plan(factory)
        base = f"/api/courses/{COURSE_ID}/plans"
        completed = await client.post(f"{base}/{PLAN_ID}/items/{ITEM_ID}/complete")
        assert completed.status_code == 200
        trend_before = (await client.get("/api/today/stats-trend?days=7")).json()
        other_id = str(uuid4())
        await seed_plan(factory, plan_id=other_id, status="SUPERSEDED", plan_version=2)
        target = other_id if historical else PLAN_ID
        if historical:
            await run_sql("UPDATE learning_goals SET status='COMPLETED'", {}, factory)
        wrong_course = await client.delete(f"/api/courses/{UNKNOWN_ID}/plans/{target}")
        assert wrong_course.status_code == 404
        response = await client.delete(f"{base}/{target}")
        assert response.status_code == 200, response.text
        assert response.json()["plan_id"] == target
        versions = (await client.get(base, params={"goal_id": GOAL_ID})).json()
        assert [row["id"] for row in versions] == [PLAN_ID if historical else other_id]
        assert (await client.get(f"{base}/{target}")).status_code == 404
        assert (await client.delete(f"{base}/{target}")).status_code == 404
        assert await table_count(factory, "learning_goals") == 1
        assert await table_count(factory, "records") == 1
        assert await table_count(factory, "learning_plan_items") == 2
        assert (await load_item(factory, ITEM_ID))["status"] == "DONE"
        assert (await client.get("/api/today/stats-trend?days=7")).json() == trend_before
        assert (
            await scalar(
                factory, "SELECT level FROM agent_operations WHERE action='delete_plan'", {}
            )
            == "L3"
        )
        auth = await scalar(
            factory,
            "SELECT authorization_json FROM agent_operations WHERE action='delete_plan'",
            {},
        )
        assert json.loads(auth)["trigger"] == "USER_MANUAL"
        if not historical:
            assert (await client.get("/api/today/plan-items")).json() == []
            assert (await client.get("/api/today/progress")).json()["completed_items"] == []
            unavailable = await client.post(f"{base}/{PLAN_ID}/items/{ITEM_ID_2}/complete")
            assert unavailable.status_code == 404
            assert (await client.get(f"/api/plan-items/{ITEM_ID}/study")).status_code == 404
            result = await invoke_tool(get_plan, factory, {"goal_id": GOAL_ID})
            assert result["plan"] is None
            assert result["versions"][0]["id"] == other_id
            # 删除当前版不会启用旧版，后续生成跳过所有曾使用的版本号。
            new_id = await confirm_plan_via_tool(factory)
            assert (
                await scalar(
                    factory, "SELECT plan_version FROM learning_plans WHERE id=:id", {"id": new_id}
                )
                == 3
            )


@pytest.mark.anyio
@pytest.mark.parametrize("mode", list(AuthMode))
async def test_delete_plan_inherits_authorization_and_receipts(
    tmp_path: Path, mode: AuthMode
) -> None:
    async with bare_db(tmp_path) as factory:
        await seed_full_plan(factory)
        result = await invoke_tool(delete_plan, factory, {"plan_id": PLAN_ID}, auth_mode=mode)
        assert result["ok"] is True, result
        if mode == AuthMode.FULL_ACCESS:
            assert result["executed"]["result"]["plan_id"] == PLAN_ID
        else:
            assert (
                await scalar(
                    factory, "SELECT deleted_at FROM learning_plans WHERE id=:id", {"id": PLAN_ID}
                )
                is None
            )
            pid = result["proposals"][0]["proposal_id"]
            async with factory() as session:
                confirmed = await ProposalService.confirm(session, pid)
            assert confirmed.status.value == "APPLIED"
            assert confirmed.result is not None and confirmed.result["plan_id"] == PLAN_ID
        assert await table_count(factory, "agent_operations") == 1
        assert await scalar(
            factory, "SELECT deleted_at FROM learning_plans WHERE id=:id", {"id": PLAN_ID}
        )
        missing = await invoke_tool(delete_plan, factory, {"plan_id": PLAN_ID})
        assert missing["ok"] is False and missing["error"] == "PLAN_NOT_FOUND"


@pytest.mark.anyio
async def test_delete_confirmation_rejects_changed_items(tmp_path: Path) -> None:
    async with bare_db(tmp_path) as factory:
        await seed_full_plan(factory)
        result = await invoke_tool(delete_plan, factory, {"plan_id": PLAN_ID})
        await seed_item(factory, str(uuid4()), priority=2)
        with pytest.raises(CodedHTTPException) as error:
            async with factory() as session:
                await ProposalService.confirm(session, result["proposals"][0]["proposal_id"])
        assert error.value.code == "PROPOSAL_APPLY_FAILED"
        assert error.value.params == {"errorCode": "OPERATION_SNAPSHOT_STALE"}
        assert (
            await scalar(
                factory, "SELECT deleted_at FROM learning_plans WHERE id=:id", {"id": PLAN_ID}
            )
            is None
        )
        assert await table_count(factory, "agent_operations") == 0


@pytest.mark.anyio
async def test_chat_worker_queries_history_and_submits_delete_then_confirms(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    seen = observe_tools(monkeypatch)
    replies: list[Any] = [
        ToolCallReply("get_plan", {"goal_id": GOAL_ID}),
        ToolCallReply("delete_plan", {"plan_id": PLAN_ID}, "delete-version"),
        ["请核对确认卡后删除此版本。"],
    ]
    async with turns_app(tmp_path, monkeypatch, replies=replies) as (app, client, inputs):
        await seed_full_plan(app.state.session_factory)
        sid = await create_session(client, scope="COURSE", course_id=COURSE_ID)
        created = await submit(
            client, sid, "删除这个课程的第 1 版学习计划", request_id=str(uuid4())
        )
        assert created.status_code == 202, created.text
        done = await wait_terminal(client, created.json()["id"])
        assert done["status"] == "COMPLETED", done
        assert seen and all("delete_plan" in names for names in seen)
        outputs = [message for message in inputs[-1] if isinstance(message, ToolMessage)]
        query = next(
            json.loads(str(message.content)) for message in outputs if message.name == "get_plan"
        )
        assert query["versions"][0]["id"] == PLAN_ID
        deletion = next(
            json.loads(str(message.content)) for message in outputs if message.name == "delete_plan"
        )
        pid = deletion["proposals"][0]["proposal_id"]
        before = (await client.get(f"/api/chat-sessions/{sid}/workbench")).json()
        assert any(item["id"] == PLAN_ID for item in before["items"])
        response = await client.post(f"/api/proposals/{pid}/confirm")
        assert response.status_code == 200, response.text
        assert response.json()["status"] == "APPLIED"
        after = (await client.get(f"/api/chat-sessions/{sid}/workbench")).json()
        assert all(item["id"] != PLAN_ID for item in after["items"])
