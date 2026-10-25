"""工作台公开 API：真实 ChatTurn/Worker/SQLite，模型只替换供应商边界。"""

import asyncio
import json
from pathlib import Path
from typing import Any

import pytest
from langchain_core.messages import ToolMessage

from app.modules.learning_plan.scheduling import local_today
from app.modules.llm.service import OpenAiCompatiblePlanDraftModel, StructuredModelResult
from tests.test_chat_turns import ToolCallReply, create_session, submit, wait_terminal
from tests.test_chat_turns_recovery import recovery_app
from tests.test_learning_plans import (
    COURSE_ID,
    GOAL_ID,
    RECORD_ID,
    packed_payload,
    plan_app,
    sample_draft,
    seed_course,
    seed_goal,
    seed_record,
)


@pytest.fixture(scope="module")
def anyio_backend() -> str:
    return "asyncio"


@pytest.mark.anyio
async def test_saved_plan_draft_survives_new_messages_and_rejection(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    payload = {
        "goal_id": GOAL_ID,
        "phases": [
            {
                "title": "基础",
                "items": [
                    {
                        "action_type": "CUSTOM",
                        "content": "A",
                        "estimated_minutes": 30,
                        "reason": "学习",
                        "scheduled_date": local_today().isoformat(),
                    }
                ],
            }
        ],
    }
    async with recovery_app(
        tmp_path,
        monkeypatch,
        replies=[ToolCallReply("confirm_plan", payload), ["等待确认"], ["普通回答"]],
    ) as (app, client, _captured):
        await seed_course(app.state.session_factory)
        await seed_goal(app.state.session_factory)
        chat_id = await create_session(client)
        first = await submit(client, chat_id, "制定计划", request_id="durable-first")
        assert first.status_code == 202
        assert (await wait_terminal(client, first.json()["id"]))["status"] == "COMPLETED"
        proposals = (await client.get("/api/proposals", params={"session_id": chat_id})).json()
        proposal = next(p for p in proposals if p["proposal_type"] == "OP_PLAN_CONFIRM")
        url = f"/api/proposals/{proposal['id']}/plan-draft"
        draft = (await client.get(url)).json()
        draft["payload"]["phases"][0]["items"][0]["estimated_minutes"] = 45
        saved = await client.put(url, json={"base_revision": 1, "payload": draft["payload"]})
        assert saved.status_code == 200
        second = await submit(client, chat_id, "聊一点其他内容", request_id="durable-ordinary")
        assert second.status_code == 202
        assert (await wait_terminal(client, second.json()["id"]))["status"] == "COMPLETED"
        after = (await client.get(url)).json()
        assert after["proposal_status"] == "PENDING"
        assert after["payload"] == saved.json()["payload"]
        assert after["revision"] == 2
        rejected = await client.post(
            f"/api/proposals/{proposal['id']}/reject", json={"replaced": True}
        )
        assert rejected.status_code == 200
        historical = (await client.get(url)).json()
        assert historical["decision_reason"] == "REPLACED"
        assert historical["payload"] == after["payload"]
        approval = {"draft_id": draft["id"], "draft_revision": 2}
        assert (
            await client.post(f"/api/proposals/{proposal['id']}/confirm", json=approval)
        ).status_code == 409
        assert (
            await client.post(url + "/restore", json={"base_revision": 2, "restore_revision": 1})
        ).status_code == 409
        assert (
            await client.get(f"/api/courses/{COURSE_ID}/plans", params={"goal_id": GOAL_ID})
        ).json() == []


@pytest.mark.anyio
async def test_agent_reads_saved_pending_draft_without_treating_chat_as_approval(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    async with recovery_app(
        tmp_path,
        monkeypatch,
        replies=[
            ToolCallReply("confirm_plan", packed_payload(record_ids=(None, None, None))),
            ["等待确认"],
            ToolCallReply("get_plan", {"goal_id": GOAL_ID}),
            ["请在工作台审阅后确认"],
            ToolCallReply("get_plan", {"goal_id": GOAL_ID}),
            ["本会话没有待确认稿"],
        ],
    ) as (app, client, captured):
        await seed_course(app.state.session_factory)
        await seed_goal(app.state.session_factory)
        chat_id = await create_session(client)
        first = await submit(client, chat_id, "制定计划", request_id="draft-query-create")
        assert (await wait_terminal(client, first.json()["id"]))["status"] == "COMPLETED"
        proposals = (await client.get("/api/proposals", params={"session_id": chat_id})).json()
        proposal = next(p for p in proposals if p["proposal_type"] == "OP_PLAN_CONFIRM")
        url = f"/api/proposals/{proposal['id']}/plan-draft"
        draft = (await client.get(url)).json()
        draft["payload"]["phases"][0]["items"][0]["estimated_minutes"] = 45
        saved = await client.put(url, json={"base_revision": 1, "payload": draft["payload"]})
        assert saved.status_code == 200
        second = await submit(client, chat_id, "确认", request_id="draft-query-read")
        assert (await wait_terminal(client, second.json()["id"]))["status"] == "COMPLETED"
        tool_result = next(
            message
            for message in reversed(captured[-1])
            if isinstance(message, ToolMessage) and message.name == "get_plan"
        )
        assert isinstance(tool_result.content, str)
        result = json.loads(tool_result.content)
        assert result["plan"] is None
        assert len(result["drafts"]) == 1
        assert result["drafts"][0]["proposal_id"] == proposal["id"]
        assert result["drafts"][0]["draft_id"] == draft["id"]
        assert result["drafts"][0]["draft_revision"] == 2
        assert result["drafts"][0]["payload"] == saved.json()["payload"]
        assert (await client.get(url)).json()["proposal_status"] == "PENDING"
        assert (
            await client.get(f"/api/courses/{COURSE_ID}/plans", params={"goal_id": GOAL_ID})
        ).json() == []
        other_chat = await create_session(client)
        other = await submit(client, other_chat, "查询计划", request_id="draft-query-scope")
        assert (await wait_terminal(client, other.json()["id"]))["status"] == "COMPLETED"
        other_result = next(
            message
            for message in reversed(captured[-1])
            if isinstance(message, ToolMessage) and message.name == "get_plan"
        )
        assert isinstance(other_result.content, str)
        assert json.loads(other_result.content)["drafts"] == []


@pytest.mark.anyio
@pytest.mark.parametrize("scope", ["FREE", "RECORD", "LIBRARY_ITEM", "COURSE", "ALL"])
async def test_catalog_scope_and_unavailable_mount(tmp_path: Path, scope: str) -> None:
    from app.modules.transcript.models import Transcript

    async with plan_app(tmp_path) as (client, factory):
        await seed_course(factory)
        await seed_goal(factory)
        await seed_record(factory)
        async with factory() as session, session.begin():
            session.add(Transcript(record_id=RECORD_ID, language="zh-CN", content="只读局部材料"))
        body = {"scope": scope}
        if scope == "COURSE":
            body["course_id"] = COURSE_ID
        elif scope == "RECORD":
            body["record_id"] = RECORD_ID
        elif scope == "LIBRARY_ITEM":
            ingested = await client.post(
                "/api/library/ingest",
                json={
                    "source": "text",
                    "content": "独立资料的内容",
                    "course_id": COURSE_ID,
                },
            )
            assert ingested.status_code == 202
            body["library_item_id"] = ingested.json()["item"]["id"]
        created = await client.post("/api/chat-sessions", json=body)
        assert created.status_code == 201
        session_id = created.json()["id"]
        response = await client.get(f"/api/chat-sessions/{session_id}/workbench")
        assert response.status_code == 200
        catalog = response.json()
        assert catalog["unavailable"] is False
        assert any(item["id"] == GOAL_ID for item in catalog["items"]) is (scope == "COURSE")
        if scope == "RECORD":
            deleted = await client.delete(f"/api/records/{RECORD_ID}")
            assert deleted.status_code == 204
            unavailable = (await client.get(f"/api/chat-sessions/{session_id}/workbench")).json()
            assert unavailable == {"items": [], "unavailable": True}
        elif scope == "COURSE":
            deleted = await client.delete(f"/api/courses/{COURSE_ID}")
            assert deleted.status_code == 204
            unavailable = (await client.get(f"/api/chat-sessions/{session_id}/workbench")).json()
            assert unavailable == {"items": [], "unavailable": True}


@pytest.mark.anyio
async def test_direct_generation_visible_before_completion_and_after_restart(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    started = asyncio.Event()
    release = asyncio.Event()

    async def model_output(_self: object, **_kwargs: Any) -> StructuredModelResult:
        started.set()
        await release.wait()
        return StructuredModelResult(output=sample_draft().model_dump(mode="json"), token_usage={})

    monkeypatch.setattr(OpenAiCompatiblePlanDraftModel, "generate", model_output)
    async with recovery_app(
        tmp_path,
        monkeypatch,
        replies=[
            ToolCallReply("generate_learning_plan", {"goal_id": GOAL_ID}),
            ["草案已生成"],
        ],
    ) as (app, client, _captured):
        await seed_course(app.state.session_factory)
        await seed_goal(app.state.session_factory)
        await seed_record(app.state.session_factory)
        session_id = await create_session(client)
        submitted = await submit(
            client, session_id, "生成这个目标的学习计划", request_id="workbench-request-1"
        )
        assert submitted.status_code == 202
        turn_id = submitted.json()["id"]
        try:
            await asyncio.wait_for(started.wait(), timeout=15)
            running = (await client.get(f"/api/chat-sessions/{session_id}/workbench")).json()
            generation = next(item for item in running["items"] if item["kind"] == "generation")
            assert generation["status"] == "RUNNING"
            assert generation["goal_id"] == GOAL_ID
            assert generation["turn_id"] == turn_id
        finally:
            release.set()
        completed = await wait_terminal(client, turn_id)
        assert completed["status"] == "COMPLETED"
        final = (await client.get(f"/api/chat-sessions/{session_id}/workbench")).json()
        saved = next(item for item in final["items"] if item["kind"] == "generation")
        assert saved["id"] == generation["id"]
        assert saved["status"] == "SUCCEEDED"
        assert saved["preview"]["phases"][0]["items"][0]["content"] == "任务 1"
        assert saved["message_id"] is not None
        assert not any(item["kind"] == "plan" for item in final["items"])
    async with recovery_app(tmp_path, monkeypatch) as (_app, client, _captured):
        restored = (await client.get(f"/api/chat-sessions/{session_id}/workbench")).json()
        assert next(item for item in restored["items"] if item["kind"] == "generation") == saved


@pytest.mark.anyio
async def test_background_generation_keeps_direct_run_and_messageless_proposal(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    started = asyncio.Event()
    release = asyncio.Event()

    async def model_output(_self: object, **_kwargs: Any) -> StructuredModelResult:
        started.set()
        await release.wait()
        return StructuredModelResult(output=sample_draft().model_dump(mode="json"), token_usage={})

    monkeypatch.setattr(OpenAiCompatiblePlanDraftModel, "generate", model_output)
    async with recovery_app(
        tmp_path,
        monkeypatch,
        replies=[
            ToolCallReply(
                "plan_batch_operations",
                {"items": [{"action": "generate_plan_draft", "goal_id": GOAL_ID}]},
            ),
            ["任务已受理"],
        ],
    ) as (app, client, _captured):
        await seed_course(app.state.session_factory)
        await seed_goal(app.state.session_factory)
        await seed_record(app.state.session_factory)
        changed = await client.put("/api/agent/auth-mode", json={"to_mode": "FULL_ACCESS"})
        assert changed.status_code == 200
        session_id = await create_session(client)
        old_proposal = await client.post(
            "/api/proposals",
            json={
                "proposal_type": "OP_PLAN_CONFIRM",
                "session_id": session_id,
                "payload": packed_payload(),
                "target_type": "goal",
                "target_id": GOAL_ID,
            },
        )
        assert old_proposal.status_code == 201
        submitted = await submit(client, session_id, "生成计划草案", request_id="background-1")
        assert submitted.status_code == 202
        try:
            await asyncio.wait_for(started.wait(), timeout=15)
            running = (await client.get(f"/api/chat-sessions/{session_id}/workbench")).json()
            run = next(item for item in running["items"] if item["kind"] == "run")
            job = next(item for item in running["items"] if item["kind"] == "generation")
            assert run["proposal_id"] is None
            assert job["run_id"] == run["id"]
            assert job["status"] == "RUNNING"
            rejected = await client.post(f"/api/proposals/{old_proposal.json()['id']}/reject")
            assert rejected.status_code == 200
            remaining = (await client.get(f"/api/chat-sessions/{session_id}/workbench")).json()[
                "items"
            ]
            assert (
                next(item for item in remaining if item["id"] == run["id"])["status"] != "CANCELLED"
            )
            assert (
                next(item for item in remaining if item["id"] == job["id"])["status"] == "RUNNING"
            )
        finally:
            release.set()
        final: dict[str, Any] = {}
        generated: dict[str, Any] = {}
        for _ in range(150):
            final = (await client.get(f"/api/chat-sessions/{session_id}/workbench")).json()
            generated = next(item for item in final["items"] if item["id"] == job["id"])
            if generated["status"] == "SUCCEEDED":
                break
            await asyncio.sleep(0.1)
        assert generated["status"] == "SUCCEEDED"
        proposal = next(item for item in final["items"] if item["id"] == generated["proposal_id"])
        assert proposal["kind"] == "proposal"
        assert proposal["message_id"] is None
        assert proposal["status"] == "PENDING"
        assert not any(item["kind"] == "plan" for item in final["items"])
        draft = (await client.get(f"/api/proposals/{proposal['id']}/plan-draft")).json()
        confirmed = await client.post(
            f"/api/proposals/{proposal['id']}/confirm",
            json={"draft_id": draft["id"], "draft_revision": draft["revision"]},
        )
        assert confirmed.status_code == 200
        plan_id = confirmed.json()["result"]["plan_id"]
        applied = (await client.get(f"/api/chat-sessions/{session_id}/workbench")).json()
        assert any(item["kind"] == "plan" and item["id"] == plan_id for item in applied["items"])
