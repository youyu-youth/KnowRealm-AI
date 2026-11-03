"""工作台公开 API：真实 ChatTurn/Worker/SQLite，模型只替换供应商边界。"""

import asyncio
import json
from contextlib import nullcontext
from datetime import timedelta
from pathlib import Path
from typing import Any

import pytest
from langchain_core.messages import ToolMessage
from sqlalchemy import text

from app.modules.learning_plan.scheduling import local_today
from app.modules.llm import service as llm_service
from app.modules.llm.service import OpenAiCompatiblePlanDraftModel, StructuredModelResult
from tests.test_chat_turns import (
    GatedReply,
    StubChatModel,
    ToolCallReply,
    create_session,
    db_rows,
    submit,
    wait_terminal,
)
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
@pytest.mark.parametrize("auth_mode", ["REQUEST_APPROVAL", "AUTO_APPROVE", "FULL_ACCESS"])
@pytest.mark.parametrize(
    "confirmation_change",
    ["omit-limit", "same-limit", "null-limit", "change-limit", "change-content", "invalid-content"],
)
async def test_direct_generation_visible_before_completion_and_after_restart(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, auth_mode: str, confirmation_change: str
) -> None:
    started = asyncio.Event()
    release = asyncio.Event()

    async def model_output(_self: object, **_kwargs: Any) -> StructuredModelResult:
        started.set()
        await release.wait()
        return StructuredModelResult(output=sample_draft().model_dump(mode="json"), token_usage={})

    monkeypatch.setattr(OpenAiCompatiblePlanDraftModel, "generate", model_output)
    confirmation = packed_payload(record_ids=(None, None, None))
    if confirmation_change == "same-limit":
        confirmation["daily_limit_minutes"] = 60
    elif confirmation_change == "null-limit":
        confirmation["daily_limit_minutes"] = None
    if confirmation_change == "change-limit":
        confirmation["daily_limit_minutes"] = 90
    elif confirmation_change == "change-content":
        confirmation["phases"][0]["items"][0]["content"] = "模型改写的任务"
    elif confirmation_change == "invalid-content":
        confirmation["phases"] = []
    async with recovery_app(
        tmp_path,
        monkeypatch,
        replies=[
            ToolCallReply(
                "generate_learning_plan",
                {"goal_id": GOAL_ID, "daily_limit_minutes": 60},
                call_id="generate-plan",
            ),
            ToolCallReply("confirm_plan", confirmation, call_id="confirm-plan"),
            ["草案已生成"],
        ],
    ) as (app, client, captured):
        await seed_course(app.state.session_factory)
        await seed_goal(app.state.session_factory)
        await seed_record(app.state.session_factory)
        assert (
            await client.put("/api/agent/auth-mode", json={"to_mode": auth_mode})
        ).status_code == 200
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
        assert saved["proposal_id"] is not None
        assert (
            await client.get(f"/api/courses/{COURSE_ID}/plans", params={"goal_id": GOAL_ID})
        ).json() == []
        confirmation_result = next(
            message
            for message in reversed(captured[-1])
            if isinstance(message, ToolMessage) and message.name == "confirm_plan"
        )
        result = json.loads(str(confirmation_result.content))
        if confirmation_change in ("omit-limit", "same-limit", "null-limit"):
            assert result["ok"] is True, result
            assert result["proposals"][0]["proposal_id"] == saved["proposal_id"]
        else:
            assert result["ok"] is False
            assert result["error"] == "PLAN_DRAFT_REVISION_CONFLICT"
        assert len([item for item in final["items"] if item["kind"] == "proposal"]) == 1
        repeated = await submit(
            client, session_id, "生成这个目标的学习计划", request_id="workbench-request-1"
        )
        assert repeated.json()["id"] == turn_id
        draft_url = f"/api/proposals/{saved['proposal_id']}/plan-draft"
        draft_response = await client.get(draft_url)
        assert draft_response.status_code == 200
        draft = draft_response.json()
        assert draft["payload"]["daily_limit_minutes"] == 60
        assert draft["proposal_status"] == "PENDING"
        assert (
            await client.get(f"/api/courses/{COURSE_ID}/plans", params={"goal_id": GOAL_ID})
        ).json() == []
        assert draft["id"] == saved["draft_id"]
        assert draft["revision"] == saved["draft_revision"] == 1
        draft["payload"]["phases"][0]["items"][0]["content"] = "人工修改"
        edited = await client.put(draft_url, json={"base_revision": 1, "payload": draft["payload"]})
        assert edited.status_code == 200
        assert not any(item["kind"] == "plan" for item in final["items"])
    async with recovery_app(tmp_path, monkeypatch) as (_app, client, _captured):
        restored = (await client.get(f"/api/chat-sessions/{session_id}/workbench")).json()
        assert next(item for item in restored["items"] if item["kind"] == "generation") == saved
        assert (await client.get(draft_url)).json()["payload"] == edited.json()["payload"]


@pytest.mark.anyio
async def test_background_generation_keeps_direct_run_and_messageless_proposal(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    started = asyncio.Event()
    release = asyncio.Event()
    original_bind_tools = StubChatModel.bind_tools
    declared_limits: list[dict[str, Any]] = []

    def bind_tools(model: StubChatModel, tools: Any, **kwargs: Any) -> Any:
        for tool in tools:
            if getattr(tool, "name", None) == "plan_batch_operations":
                schema = tool.get_input_schema().model_json_schema()
                limit = schema["$defs"]["BatchPlanItemArgs"]["properties"]["daily_limit_minutes"]
                assert {"type": "integer", "minimum": 1, "maximum": 1440} in limit["anyOf"]
                declared_limits.append(limit)
        return original_bind_tools(model, tools, **kwargs)

    monkeypatch.setattr(StubChatModel, "bind_tools", bind_tools)

    async def model_output(_self: object, **_kwargs: Any) -> StructuredModelResult:
        started.set()
        await release.wait()
        return StructuredModelResult(output=sample_draft().model_dump(mode="json"), token_usage={})

    monkeypatch.setattr(OpenAiCompatiblePlanDraftModel, "generate", model_output)
    async with recovery_app(
        tmp_path,
        monkeypatch,
        replies=[
            reply
            for index in range(2)
            for reply in (
                ToolCallReply(
                    "plan_batch_operations",
                    {
                        "items": [
                            {
                                "action": "generate_plan_draft",
                                "goal_id": GOAL_ID,
                                "daily_limit_minutes": 60,
                            }
                        ]
                    },
                    call_id=f"background-call-{index}",
                ),
                ["任务已受理"],
            )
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
        old_url = f"/api/proposals/{old_proposal.json()['id']}/plan-draft"
        old_draft = (await client.get(old_url)).json()
        submitted = await submit(client, session_id, "生成计划草案", request_id="background-1")
        assert submitted.status_code == 202
        try:
            await asyncio.wait_for(started.wait(), timeout=15)
            assert declared_limits
            running = (await client.get(f"/api/chat-sessions/{session_id}/workbench")).json()
            run = next(item for item in running["items"] if item["kind"] == "run")
            job = next(item for item in running["items"] if item["kind"] == "generation")
            assert run["proposal_id"] is None
            assert job["run_id"] == run["id"]
            assert job["status"] == "RUNNING"
            old_draft["payload"]["phases"][0]["items"][0]["content"] = "保留我的手改"
            assert (
                await client.put(
                    old_url, json={"base_revision": 1, "payload": old_draft["payload"]}
                )
            ).status_code == 200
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
        turn = await wait_terminal(client, submitted.json()["id"])
        assert turn["status"] == "COMPLETED"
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
        assert generated["turn_id"] == proposal["turn_id"] == turn["id"]
        assert generated["message_id"] == proposal["message_id"] == turn["final_message_id"]
        assert turn["final_message_id"] is not None
        proposals = (await client.get("/api/proposals", params={"session_id": session_id})).json()
        assert (
            next(item for item in proposals if item["id"] == proposal["id"])["message_id"] is None
        )
        assert proposal["status"] == "PENDING"
        assert proposal["id"] != old_proposal.json()["id"]
        after_old = (await client.get(old_url)).json()
        assert after_old["proposal_status"] == "REJECTED"
        assert after_old["revision"] == 2
        assert after_old["payload"]["phases"][0]["items"][0]["content"] == "保留我的手改"
        assert not any(item["kind"] == "plan" for item in final["items"])
        draft = (await client.get(f"/api/proposals/{proposal['id']}/plan-draft")).json()
        assert draft["id"] == generated["draft_id"]
        assert draft["payload"]["daily_limit_minutes"] == 60
        assert draft["revision"] == generated["draft_revision"] == 1
        second = await submit(client, session_id, "再生成一份计划草案", request_id="background-2")
        assert second.status_code == 202
        second_turn = await wait_terminal(client, second.json()["id"])
        assert second_turn["status"] == "COMPLETED"
        items: list[dict[str, Any]] = []
        second_jobs: list[dict[str, Any]] = []
        for _ in range(150):
            items = (await client.get(f"/api/chat-sessions/{session_id}/workbench")).json()["items"]
            second_jobs = [
                item
                for item in items
                if item["kind"] == "generation" and item["turn_id"] == second_turn["id"]
            ]
            if second_jobs and second_jobs[0]["status"] == "SUCCEEDED":
                break
            await asyncio.sleep(0.1)
        assert len(second_jobs) == 1 and second_jobs[0]["status"] == "SUCCEEDED"
        assert second_jobs[0]["proposal_id"] != proposal["id"]
        expected_origins = {
            generated["id"]: (turn["id"], turn["final_message_id"]),
            proposal["id"]: (turn["id"], turn["final_message_id"]),
            second_jobs[0]["id"]: (second_turn["id"], second_turn["final_message_id"]),
            second_jobs[0]["proposal_id"]: (second_turn["id"], second_turn["final_message_id"]),
        }
        assert turn["final_message_id"] != second_turn["final_message_id"]
        for item in items:
            if item["id"] in expected_origins:
                assert (item["turn_id"], item["message_id"]) == expected_origins[item["id"]]
        confirmed = await client.post(
            f"/api/proposals/{proposal['id']}/confirm",
            json={"draft_id": draft["id"], "draft_revision": draft["revision"]},
        )
        assert confirmed.status_code == 200
        plan_id = confirmed.json()["result"]["plan_id"]
        applied = (await client.get(f"/api/chat-sessions/{session_id}/workbench")).json()
        assert any(item["kind"] == "plan" and item["id"] == plan_id for item in applied["items"])

    async with recovery_app(tmp_path, monkeypatch) as (_app, client, _captured):
        restored = (await client.get(f"/api/chat-sessions/{session_id}/workbench")).json()["items"]
        for item_id, origin in expected_origins.items():
            item = next(item for item in restored if item["id"] == item_id)
            assert (item["turn_id"], item["message_id"]) == origin
        proposals = (await client.get("/api/proposals", params={"session_id": session_id})).json()
        assert all(
            item["message_id"] is None for item in proposals if item["id"] in expected_origins
        )


@pytest.mark.anyio
async def test_generated_draft_survives_restart_before_chat_finishes_without_regeneration(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    calls = 0

    async def model_output(_self: object, **_kwargs: Any) -> StructuredModelResult:
        nonlocal calls
        calls += 1
        return StructuredModelResult(output=sample_draft().model_dump(mode="json"), token_usage={})

    monkeypatch.setattr(OpenAiCompatiblePlanDraftModel, "generate", model_output)
    async with recovery_app(
        tmp_path,
        monkeypatch,
        replies=[
            ToolCallReply("generate_learning_plan", {"goal_id": GOAL_ID}),
            GatedReply(prefix=("已经生成",), release=asyncio.Event()),
        ],
    ) as (app, client, captured):
        await seed_course(app.state.session_factory)
        await seed_goal(app.state.session_factory)
        await seed_record(app.state.session_factory)
        chat_id = await create_session(client)
        response = await submit(client, chat_id, "生成计划", request_id="generated-before-restart")
        turn_id = response.json()["id"]
        results: list[dict[str, Any]] = []
        for _ in range(150):
            catalog = (await client.get(f"/api/chat-sessions/{chat_id}/workbench")).json()
            results = [i for i in catalog["items"] if i["kind"] == "generation"]
            if results and results[0]["status"] == "SUCCEEDED" and len(captured) >= 2:
                break
            await asyncio.sleep(0.1)
        assert results[0]["status"] == "SUCCEEDED"
        generation = results[0]
        draft_url = f"/api/proposals/{generation['proposal_id']}/plan-draft"
        draft = (await client.get(draft_url)).json()
        draft["payload"]["phases"][0]["items"][0]["content"] = "重启前的手改"
        saved = await client.put(draft_url, json={"base_revision": 1, "payload": draft["payload"]})
        assert saved.status_code == 200
    async with recovery_app(tmp_path, monkeypatch, replies=[["生成完成，请在工作台查看"]]) as (
        _app,
        client,
        _,
    ):
        completed = await wait_terminal(client, turn_id)
        assert completed["status"] == "COMPLETED"
        restored = (await client.get(f"/api/chat-sessions/{chat_id}/workbench")).json()["items"]
        generated = next(i for i in restored if i["kind"] == "generation")
        assert generated["id"] == generation["id"]
        assert generated["proposal_id"] == generation["proposal_id"]
        assert generated["draft_id"] == generation["draft_id"]
        assert len([i for i in restored if i["kind"] == "proposal"]) == 1
        assert (await client.get(draft_url)).json()["payload"] == saved.json()["payload"]
        assert calls == 1
        usage = await db_rows(
            tmp_path, "SELECT COUNT(*) FROM llm_call_logs WHERE graph_name = 'learning-plan'"
        )
        assert usage[0][0] == 1


@pytest.mark.anyio
@pytest.mark.parametrize("action", ["cancel", "goal-change", "provider-failure"])
async def test_direct_generation_preserves_failure_and_cancel_facts(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, action: str
) -> None:
    started = asyncio.Event()
    release = asyncio.Event()

    async def model_output(_self: object, **_kwargs: Any) -> StructuredModelResult:
        started.set()
        await release.wait()
        if action == "provider-failure":
            raise RuntimeError("provider offline")
        return StructuredModelResult(output=sample_draft().model_dump(mode="json"), token_usage={})

    monkeypatch.setattr(OpenAiCompatiblePlanDraftModel, "generate", model_output)
    async with recovery_app(
        tmp_path,
        monkeypatch,
        replies=[
            ToolCallReply("generate_learning_plan", {"goal_id": GOAL_ID}),
            ["请处理后重试"],
        ],
    ) as (app, client, _):
        await seed_course(app.state.session_factory)
        await seed_goal(app.state.session_factory)
        await seed_record(app.state.session_factory)
        chat_id = await create_session(client)
        submitted = await submit(client, chat_id, "生成计划", request_id="generation-control")
        turn_id = submitted.json()["id"]
        try:
            await asyncio.wait_for(started.wait(), timeout=15)
            if action == "cancel":
                assert (await client.post(f"/api/chat-turns/{turn_id}/cancel")).status_code == 200
            elif action == "goal-change":
                assert (
                    await client.patch(
                        f"/api/courses/{COURSE_ID}/goals/{GOAL_ID}",
                        json={"title": "已改变的学习目标"},
                    )
                ).status_code == 200
        finally:
            release.set()
        await wait_terminal(client, turn_id)
        items = (await client.get(f"/api/chat-sessions/{chat_id}/workbench")).json()["items"]
        generation = next(i for i in items if i["kind"] == "generation")
        assert generation["goal_id"] == GOAL_ID
        assert generation["status"] == ("CANCELLED" if action == "cancel" else "FAILED")
        if action != "cancel":
            assert generation["error_code"] == (
                "OPERATION_SNAPSHOT_STALE" if action == "goal-change" else "PROVIDER_REQUEST_FAILED"
            )
        else:
            usage = await db_rows(
                tmp_path, "SELECT COUNT(*) FROM llm_call_logs WHERE graph_name = 'learning-plan'"
            )
            assert usage[0][0] == 0
        assert generation["proposal_id"] is None
        assert not any(i["kind"] in ("proposal", "plan") for i in items)


@pytest.mark.anyio
@pytest.mark.parametrize("background", [False, True])
async def test_restart_between_model_accounting_and_draft_commit_reuses_output(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, background: bool
) -> None:
    accounted = asyncio.Event()
    calls = 0
    original_log = llm_service.write_llm_call_log

    class SimulatedProcessExit(BaseException):
        pass

    async def model_output(_self: object, **_kwargs: Any) -> StructuredModelResult:
        nonlocal calls
        calls += 1
        return StructuredModelResult(output=sample_draft().model_dump(mode="json"), token_usage={})

    async def pause_after_accounting(**kwargs: Any) -> None:
        await original_log(**kwargs)
        if kwargs["graph_name"] == "learning-plan":
            accounted.set()
            if background:
                raise SimulatedProcessExit()
            await asyncio.Event().wait()

    monkeypatch.setattr(OpenAiCompatiblePlanDraftModel, "generate", model_output)
    monkeypatch.setattr(llm_service, "write_llm_call_log", pause_after_accounting)
    tool = (
        ToolCallReply(
            "plan_batch_operations",
            {"items": [{"action": "generate_plan_draft", "goal_id": GOAL_ID}]},
        )
        if background
        else ToolCallReply("generate_learning_plan", {"goal_id": GOAL_ID})
    )
    with pytest.raises(SimulatedProcessExit) if background else nullcontext():
        async with recovery_app(tmp_path, monkeypatch, replies=[tool, ["任务已受理"]]) as (
            app,
            client,
            _,
        ):
            await seed_course(app.state.session_factory)
            await seed_goal(app.state.session_factory)
            await seed_record(app.state.session_factory)
            await client.put("/api/agent/auth-mode", json={"to_mode": "FULL_ACCESS"})
            sid = await create_session(client)
            submitted = await submit(client, sid, "生成计划", request_id="restart-after-accounting")
            tid = submitted.json()["id"]
            await asyncio.wait_for(accounted.wait(), timeout=15)
            before = (await client.get(f"/api/chat-sessions/{sid}/workbench")).json()["items"]
            generation = next(i for i in before if i["kind"] == "generation")
            assert generation["status"] == "RUNNING"
            assert generation["proposal_id"] is None
    monkeypatch.setattr(llm_service, "write_llm_call_log", original_log)
    async with recovery_app(tmp_path, monkeypatch, replies=[["草稿已保存"]]) as (_app, client, _):
        final: list[dict[str, Any]] = []
        result: dict[str, Any] = {}
        for _ in range(200):
            final = (await client.get(f"/api/chat-sessions/{sid}/workbench")).json()["items"]
            result = next(i for i in final if i["id"] == generation["id"])
            if result["status"] == "SUCCEEDED":
                break
            await asyncio.sleep(0.1)
        assert result["status"] == "SUCCEEDED"
        assert result["draft_id"] is not None
        assert len([i for i in final if i["kind"] == "proposal"]) == 1
        assert calls == 1
        usage = await db_rows(
            tmp_path, "SELECT COUNT(*) FROM llm_call_logs WHERE graph_name = 'learning-plan'"
        )
        assert usage[0][0] == 1
        assert (await wait_terminal(client, tid))["status"] == "COMPLETED"


@pytest.mark.anyio
async def test_retry_generation_restores_hard_limit_and_reuses_successful_retry(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    calls = 0
    retry_args: dict[str, Any] = {}
    conflict_args: dict[str, Any] = {}

    async def model_output(_self: object, **_kwargs: Any) -> StructuredModelResult:
        nonlocal calls
        calls += 1
        if calls <= 2:
            raise RuntimeError("provider offline")
        return StructuredModelResult(
            output=sample_draft(minutes=(10, 10, 10)).model_dump(mode="json"), token_usage={}
        )

    monkeypatch.setattr(OpenAiCompatiblePlanDraftModel, "generate", model_output)
    async with recovery_app(
        tmp_path,
        monkeypatch,
        replies=[
            ToolCallReply(
                "generate_learning_plan", {"goal_id": GOAL_ID, "daily_limit_minutes": 20}
            ),
            ["请重试"],
            ToolCallReply("generate_learning_plan", retry_args),
            ["已重试"],
            ToolCallReply("generate_learning_plan", retry_args),
            ["已有结果"],
            ToolCallReply("generate_learning_plan", retry_args),
            ["祖先已有结果"],
            ToolCallReply("generate_learning_plan", conflict_args),
            ["参数冲突"],
        ],
    ) as (app, client, captured):
        await seed_course(app.state.session_factory)
        await seed_goal(app.state.session_factory)
        await seed_record(app.state.session_factory)
        sid = await create_session(client)
        first = await submit(client, sid, "每天最多20分钟，生成计划", request_id="retry-original")
        await wait_terminal(client, first.json()["id"])
        items = (await client.get(f"/api/chat-sessions/{sid}/workbench")).json()["items"]
        failed = next(i for i in items if i["kind"] == "generation")
        assert failed["status"] == "FAILED"
        assert failed["retry_generation_id"] == failed["id"]
        retry_args["retry_generation_id"] = failed["id"]
        for index, request_id in enumerate(("retry-fails", "retry-once", "retry-ancestor")):
            retried = await submit(client, sid, "重试这个请求", request_id=request_id)
            assert (await wait_terminal(client, retried.json()["id"]))["status"] == "COMPLETED"
            attempts = (await client.get(f"/api/chat-sessions/{sid}/workbench")).json()["items"]
            if index == 0:
                second_failure = [i for i in attempts if i["kind"] == "generation"][-1]
                assert second_failure["status"] == "FAILED"
                assert second_failure["retry_generation_id"] == failed["id"]
                retry_args["retry_generation_id"] = second_failure["id"]
            else:
                retry_args["retry_generation_id"] = failed["id"]
        conflict_args.update(retry_generation_id=failed["id"], daily_limit_minutes=30)
        conflict = await submit(client, sid, "重试但修改上限", request_id="retry-conflict")
        await wait_terminal(client, conflict.json()["id"])
        tool_result = next(
            m
            for m in reversed(captured[-1])
            if isinstance(m, ToolMessage) and m.name == "generate_learning_plan"
        )
        assert json.loads(str(tool_result.content))["error"] == "EFFECT_FINGERPRINT_CONFLICT"
        final = (await client.get(f"/api/chat-sessions/{sid}/workbench")).json()["items"]
        proposals = [i for i in final if i["kind"] == "proposal"]
        assert len(proposals) == 1
        draft = (await client.get(f"/api/proposals/{proposals[0]['id']}/plan-draft")).json()
        assert draft["payload"]["daily_limit_minutes"] == 20
        assert calls == 3


@pytest.mark.anyio
@pytest.mark.parametrize("change", ["daily_minutes", "target_date", "day", "legacy"])
async def test_retry_generation_keeps_original_goal_basis_and_start_date_after_restart(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, change: str
) -> None:
    calls = 0
    start_date = local_today()
    original_args = {"goal_id": GOAL_ID, "daily_limit_minutes": 20}

    async def model_output(_self: object, **_kwargs: Any) -> StructuredModelResult:
        nonlocal calls
        calls += 1
        if calls == 1:
            raise RuntimeError("provider offline")
        return StructuredModelResult(
            output=sample_draft(minutes=(10, 10, 10)).model_dump(mode="json"), token_usage={}
        )

    monkeypatch.setattr(OpenAiCompatiblePlanDraftModel, "generate", model_output)
    async with recovery_app(
        tmp_path,
        monkeypatch,
        replies=[
            ToolCallReply("generate_learning_plan", original_args),
            ["请重试"],
        ],
    ) as (app, client, _):
        await seed_course(app.state.session_factory)
        await seed_goal(app.state.session_factory)
        await seed_record(app.state.session_factory)
        sid = await create_session(client)
        first = await submit(client, sid, "每天最多20分钟，生成计划", request_id="basis-original")
        await wait_terminal(client, first.json()["id"])
        items = (await client.get(f"/api/chat-sessions/{sid}/workbench")).json()["items"]
        failed = next(i for i in items if i["kind"] == "generation")
        assert failed["status"] == "FAILED"
        if change == "legacy":
            async with app.state.session_factory() as session, session.begin():
                await session.execute(
                    text(
                        "UPDATE chat_turn_tool_effects SET result_json = json_remove(result_json, "
                        "'$.request.goal_updated_at', '$.request.start_date') WHERE id = :id"
                    ),
                    {"id": failed["id"]},
                )
        elif change != "day":
            updated = await client.patch(
                f"/api/courses/{COURSE_ID}/goals/{GOAL_ID}",
                json={
                    change: 90
                    if change == "daily_minutes"
                    else (start_date + timedelta(days=35)).isoformat()
                },
            )
            assert updated.status_code == 200
    if change == "day":
        # 只推进新请求读取日期的时钟，领域验证日期保持不变，观察是否偷换排期起点。
        monkeypatch.setattr(
            "app.modules.agent.tools.generate_learning_plan.local_today",
            lambda: start_date + timedelta(days=1),
        )
    async with recovery_app(
        tmp_path,
        monkeypatch,
        replies=[
            ToolCallReply("generate_learning_plan", {"retry_generation_id": failed["id"]}),
            ["已处理重试"],
            ToolCallReply("generate_learning_plan", original_args),
            ["新的请求"],
        ],
    ) as (_app, client, captured):
        retried = await submit(client, sid, "沿用原参数重试", request_id="basis-retry")
        assert (await wait_terminal(client, retried.json()["id"]))["status"] == "COMPLETED"
        tool_result = next(
            m
            for m in reversed(captured[-1])
            if isinstance(m, ToolMessage) and m.name == "generate_learning_plan"
        )
        result = json.loads(str(tool_result.content))
        if change == "day":
            assert result["ok"] is True
            assert (
                result["plan"]["phases"][0]["items"][0]["scheduled_date"] == start_date.isoformat()
            )
        else:
            assert result["ok"] is False
            assert result["error"] == "OPERATION_SNAPSHOT_STALE"
            assert calls == 1
            items = (await client.get(f"/api/chat-sessions/{sid}/workbench")).json()["items"]
            assert not any(i["kind"] == "proposal" for i in items)
            fresh = await submit(client, sid, "按新的目标条件重新生成", request_id="basis-fresh")
            await wait_terminal(client, fresh.json()["id"])
            fresh_result = next(
                m
                for m in reversed(captured[-1])
                if isinstance(m, ToolMessage) and m.name == "generate_learning_plan"
            )
            assert json.loads(str(fresh_result.content))["ok"] is True
        assert calls == 2
        if change != "legacy":
            assert result["request"]["start_date"] == start_date.isoformat()
            assert result["request"]["goal_updated_at"] is not None
