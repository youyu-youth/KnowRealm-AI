"""AI 草稿修改：公开 ChatTurn/API、生产 Worker/SQLite，供应商边界替身。"""

from pathlib import Path
from typing import Any, cast
from uuid import uuid4

import pytest

from tests.test_bound_input import draft_fixture
from tests.test_chat_turns import (
    StubChatModel,
    ToolCallReply,
    create_session,
    turns_app,
    wait_terminal,
)


@pytest.fixture
def anyio_backend() -> str:
    return "asyncio"


@pytest.mark.anyio
async def test_selected_change_requires_review_and_duplicate_confirmation_reuses_receipt(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    async with turns_app(tmp_path, monkeypatch, replies=[]) as (app, client, inputs):
        from app.modules.llm import service as llm_service

        draft = await draft_fixture(app, client)
        item = draft["payload"]["phases"][0]["items"][1]
        cast(type[StubChatModel], llm_service.ChatOpenAI).replies.extend(
            [
                ToolCallReply(
                    "update_plan_draft",
                    {
                        "changes": [
                            {"draft_item_id": item["draft_item_id"], "content": "人工稿上的调整"}
                        ]
                    },
                ),
                ["请审阅修改建议"],
            ]
        )
        sid = await create_session(client)
        accepted = await client.post(
            f"/api/chat-sessions/{sid}/turns",
            json={
                "request_id": str(uuid4()),
                "content": "只修改所选任务的内容",
                "bound_input": {
                    "target": {
                        "object_id": draft["id"],
                        "revision": 1,
                        "item_ids": [item["draft_item_id"]],
                    }
                },
            },
        )
        assert accepted.status_code == 202, accepted.text
        done = await wait_terminal(client, accepted.json()["id"])
        assert done["status"] == "COMPLETED", done
        proposals = (await client.get("/api/proposals", params={"session_id": sid})).json()
        assert len(proposals) == 1, proposals
        suggestion = proposals[0]
        assert suggestion["proposal_type"] == "OP_PLAN_DRAFT_UPDATE"
        path = f"/api/proposals/{draft['proposal_id']}/plan-draft"
        assert (await client.get(path)).json()["revision"] == 1
        applied = await client.post(f"/api/proposals/{suggestion['id']}/confirm")
        assert applied.status_code == 200, applied.text
        assert applied.json()["result"]["revision"] == 2
        replay = await client.post(f"/api/proposals/{suggestion['id']}/confirm")
        assert replay.status_code == 200 and replay.json()["result"] == applied.json()["result"]
        current = (await client.get(path)).json()
        assert current["revision"] == 2 and current["proposal_status"] == "PENDING"
        assert current["payload"]["phases"][0]["items"][1]["content"] == "人工稿上的调整"
        assert (await client.get(path + "/revisions/1")).json()["payload"] == draft["payload"]
        restored = await client.post(
            path + "/restore", json={"base_revision": 2, "restore_revision": 1}
        )
        assert restored.status_code == 200, restored.text
        assert restored.json()["revision"] == 3 and restored.json()["payload"] == draft["payload"]
        assert (await client.get(path + "/revisions/2")).json()["payload"]["phases"][0]["items"][1][
            "content"
        ] == "人工稿上的调整"
        assert len(inputs) == 2


@pytest.mark.anyio
@pytest.mark.parametrize("mode", ["REQUEST_APPROVAL", "AUTO_APPROVE", "FULL_ACCESS"])
@pytest.mark.parametrize("rewrite", [False, True])
async def test_authorization_matrix_and_request_replay(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, mode: str, rewrite: bool
) -> None:
    from app.modules.llm import service as llm_service

    async with turns_app(tmp_path, monkeypatch, replies=[]) as (app, client, inputs):
        draft = await draft_fixture(app, client)
        item = draft["payload"]["phases"][0]["items"][1]
        if rewrite:
            draft["payload"]["phases"][0]["items"][1]["content"] = "整稿重写后的任务"
            args = {"payload": draft["payload"]}
        else:
            args = {"changes": [{"draft_item_id": item["draft_item_id"], "content": "只改任务B"}]}
        repeat = mode == "FULL_ACCESS" and not rewrite
        cast(type[StubChatModel], llm_service.ChatOpenAI).replies.extend(
            [
                ToolCallReply("rewrite_plan_draft" if rewrite else "update_plan_draft", args),
                *([ToolCallReply("update_plan_draft", args)] if repeat else []),
                ["完成"],
            ]
        )
        sid = await create_session(client)
        body = {
            "request_id": str(uuid4()),
            "content": "重写整稿" if rewrite else "修改所选任务",
            "auth_mode": mode,
            "bound_input": {
                "target": {
                    "object_id": draft["id"],
                    "revision": 1,
                    "item_ids": [] if rewrite else [item["draft_item_id"]],
                }
            },
        }
        accepted = await client.post(f"/api/chat-sessions/{sid}/turns", json=body)
        assert accepted.status_code == 202, accepted.text
        tid = accepted.json()["id"]
        done = await wait_terminal(client, tid)
        assert done["status"] == "COMPLETED", done
        proposals = (await client.get("/api/proposals", params={"session_id": sid})).json()
        assert len(proposals) == 1, proposals
        applied = mode == "FULL_ACCESS" or (mode == "AUTO_APPROVE" and not rewrite)
        assert proposals[0]["status"] == ("APPLIED" if applied else "PENDING"), proposals
        path = f"/api/proposals/{draft['proposal_id']}/plan-draft"
        current = (await client.get(path)).json()
        assert current["revision"] == (2 if applied else 1)
        assert current["proposal_status"] == "PENDING"
        replay = await client.post(f"/api/chat-sessions/{sid}/turns", json=body)
        assert replay.status_code == 202 and replay.json()["id"] == tid
        assert (await client.get(path)).json()["revision"] == current["revision"]
        operations = (await client.get("/api/agent/operations", params={"session_id": sid})).json()
        assert len(operations) == int(applied), operations
        if applied:
            assert operations[0]["authorization"]["auth_mode"] == mode
            assert operations[0]["authorization"]["trigger"] == "AUTO_EXECUTED"
        change = await client.get(
            f"/api/chat-sessions/{sid}/workbench/plan-draft-changes/{proposals[0]['id']}"
        )
        assert change.status_code == 200, change.text
        assert change.json()["change"]["base_revision"] == 1
        assert change.json()["base"]["phases"][0]["items"][1]["content"] == "独立材料B"
        catalog = (await client.get(f"/api/chat-sessions/{sid}/workbench")).json()["items"]
        assert {draft["proposal_id"], proposals[0]["id"]}.issubset(
            {entry["id"] for entry in catalog if entry["kind"] == "proposal"}
        )
        assert len(inputs) == (3 if repeat else 2)
        if not rewrite:
            tool_text = next(m.text for m in inputs[-1] if m.type == "tool")
            assert "独立材料A" not in tool_text and "独立材料C" not in tool_text


@pytest.mark.anyio
@pytest.mark.parametrize("rewrite", [False, True])
async def test_applied_change_replay_after_downgrade_returns_original_receipt(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, rewrite: bool
) -> None:
    import asyncio

    from sqlalchemy import select

    from app.modules.agent.operations.content_changes import submit_content_change
    from app.modules.agent.runs.schemas import AuthMode
    from app.modules.agent.runtime import AgentRuntimeContext
    from app.modules.agent.turns.effects import (
        ToolCallIdentity,
        bind_tool_call_identity,
        reset_tool_call_identity,
    )
    from app.modules.agent.turns.models import ChatTurn, ChatTurnToolEffect
    from app.modules.learning_plan.draft_schemas import PlanDraftChangePayload
    from app.modules.llm import service as llm_service
    from tests.test_chat_turns import GatedReply

    release = asyncio.Event()
    async with turns_app(tmp_path, monkeypatch, replies=[]) as (app, client, inputs):
        draft = await draft_fixture(app, client)
        item = draft["payload"]["phases"][0]["items"][1]
        action = "rewrite_plan_draft" if rewrite else "update_plan_draft"
        if rewrite:
            item["content"] = "整稿修改只应用一次"
            args = {"payload": draft["payload"]}
        else:
            args = {"changes": [{"draft_item_id": item["draft_item_id"], "content": "只改任务B"}]}
        cast(type[StubChatModel], llm_service.ChatOpenAI).replies.extend(
            [ToolCallReply(action, args), GatedReply(("修改已保存",), release)]
        )
        sid = await create_session(client)
        accepted = await client.post(
            f"/api/chat-sessions/{sid}/turns",
            json={
                "request_id": str(uuid4()),
                "content": "重写整稿" if rewrite else "修改所选任务B",
                "auth_mode": "FULL_ACCESS",
                "bound_input": {
                    "target": {
                        "object_id": draft["id"],
                        "revision": 1,
                        "item_ids": [] if rewrite else [item["draft_item_id"]],
                    }
                },
            },
        )
        assert accepted.status_code == 202, accepted.text
        tid = accepted.json()["id"]
        try:
            proposals: list[dict[str, Any]] = []
            for _ in range(100):
                proposals = (await client.get("/api/proposals", params={"session_id": sid})).json()
                if proposals and proposals[0]["status"] == "APPLIED":
                    break
                await asyncio.sleep(0.1)
            assert len(proposals) == 1 and proposals[0]["status"] == "APPLIED", proposals
            operations = (
                await client.get("/api/agent/operations", params={"session_id": sid})
            ).json()
            assert len(operations) == 1
            async with app.state.session_factory() as session:
                turn = await session.get(ChatTurn, tid)
                effect = await session.scalar(
                    select(ChatTurnToolEffect).where(
                        ChatTurnToolEffect.turn_id == tid, ChatTurnToolEffect.tool_name == action
                    )
                )
                assert turn is not None and effect is not None
            # 复用已提交效果身份，以恢复后收紧的运行时重放，不经过已完成工具结果缓存。
            runtime = AgentRuntimeContext(
                session_factory=app.state.session_factory,
                session_id=sid,
                turn_id=tid,
                turn_claim_token=turn.claim_token,
                auth_mode=AuthMode.REQUEST_APPROVAL,
            )
            identity_token = bind_tool_call_identity(
                ToolCallIdentity(namespace=effect.namespace, logical_call_id=effect.logical_call_id)
            )
            try:
                replayed = await submit_content_change(
                    runtime, action, PlanDraftChangePayload.model_validate(proposals[0]["payload"])
                )
            finally:
                reset_tool_call_identity(identity_token)
            assert replayed.get("ok") is True, replayed
            assert replayed["proposals"][0]["status"] == "APPLIED", replayed
            assert replayed["proposals"][0]["proposal_id"] == proposals[0]["id"]
            assert replayed["result"] == proposals[0]["result"]
            assert replayed["operation_id"] == operations[0]["id"]
            path = f"/api/proposals/{draft['proposal_id']}/plan-draft"
            assert (await client.get(path)).json()["revision"] == 2
            assert (
                await client.get("/api/proposals", params={"session_id": sid})
            ).json() == proposals
            assert (
                await client.get("/api/agent/operations", params={"session_id": sid})
            ).json() == operations
        finally:
            release.set()
        assert (await wait_terminal(client, tid))["status"] == "COMPLETED"
        assert len(inputs) == 2


@pytest.mark.anyio
@pytest.mark.parametrize("mode", ["REQUEST_APPROVAL", "AUTO_APPROVE", "FULL_ACCESS"])
async def test_followup_resolves_saved_draft_without_manual_binding(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, mode: str
) -> None:
    import json

    from app.modules.llm import service as llm_service

    async with turns_app(tmp_path, monkeypatch, replies=[["已解释所选任务"]]) as (
        app,
        client,
        inputs,
    ):
        draft = await draft_fixture(app, client)
        item_id = draft["payload"]["phases"][0]["items"][1]["draft_item_id"]
        sid = await create_session(client)
        first = await client.post(
            f"/api/chat-sessions/{sid}/turns",
            json={
                "request_id": str(uuid4()),
                "content": "解释任务B",
                "bound_input": {
                    "target": {"object_id": draft["id"], "revision": 1, "item_ids": [item_id]}
                },
            },
        )
        assert first.status_code == 202, first.text
        assert (await wait_terminal(client, first.json()["id"]))["status"] == "COMPLETED"
        item = draft["payload"]["phases"][0]["items"][1]
        item["content"] = "人工保存的新内容B"
        path = f"/api/proposals/{draft['proposal_id']}/plan-draft"
        saved = await client.put(path, json={"base_revision": 1, "payload": draft["payload"]})
        assert saved.status_code == 200, saved.text
        cast(type[StubChatModel], llm_service.ChatOpenAI).replies.extend(
            [
                ToolCallReply(
                    "get_plan",
                    {"goal_id": draft["goal_id"], "bind_draft": True, "item_ids": [item_id]},
                    "bind-draft",
                ),
                ToolCallReply(
                    "update_plan_draft",
                    {"changes": [{"draft_item_id": item_id, "estimated_minutes": 30}]},
                    "update-draft",
                ),
                ["已按原稿调整任务B"],
            ]
        )
        accepted = await client.post(
            f"/api/chat-sessions/{sid}/turns",
            json={
                "request_id": str(uuid4()),
                "content": "继续把刚才草稿的任务B调为30分钟",
                "auth_mode": mode,
            },
        )
        assert accepted.status_code == 202, accepted.text
        done = await wait_terminal(client, accepted.json()["id"])
        assert done["status"] == "COMPLETED", done
        current = (await client.get(path)).json()
        applied = mode != "REQUEST_APPROVAL"
        assert current["revision"] == (3 if applied else 2), current
        assert current["payload"]["phases"][0]["items"][1]["estimated_minutes"] == (
            30 if applied else 20
        )
        proposals = (await client.get("/api/proposals", params={"session_id": sid})).json()
        assert len(proposals) == 1
        assert proposals[0]["status"] == ("APPLIED" if applied else "PENDING")
        assert current["payload"]["phases"][0]["items"][1]["content"] == "人工保存的新内容B"
        assert current["proposal_status"] == "PENDING"
        assert done["bound_input"]["target"] == {
            "object_type": "PLAN_DRAFT",
            "object_id": draft["id"],
            "revision": 2,
            "item_ids": [item_id],
        }
        assert "人工保存的新内容B" in json.dumps(done["bound_input"], ensure_ascii=False)
        assert "独立材料A" not in json.dumps(done["bound_input"], ensure_ascii=False)
        assert "独立材料C" not in json.dumps(done["bound_input"], ensure_ascii=False)
        bound_reply = json.loads(
            next(m.text for m in inputs[-2] if m.type == "tool" and m.name == "get_plan")
        )
        assert bound_reply["bound_input"] == done["bound_input"]
        assert "人工保存的新内容B" in inputs[-2][0].text
        assert len(inputs) == 4


@pytest.mark.anyio
async def test_followup_ambiguous_drafts_require_explicit_identity(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    import json

    from app.modules.agent.tools.confirm_plan import confirm_plan
    from app.modules.llm import service as llm_service
    from tests.test_plan_editing import TODAY, invoke_tool

    async with turns_app(tmp_path, monkeypatch, replies=[]) as (app, client, inputs):
        draft = await draft_fixture(app, client)
        result = await invoke_tool(
            confirm_plan,
            app.state.session_factory,
            {
                "goal_id": draft["goal_id"],
                "phases": [
                    {
                        "title": "另一方案",
                        "items": [
                            {
                                "action_type": "CUSTOM",
                                "content": "另一稿任务",
                                "title": "另一稿",
                                "estimated_minutes": 20,
                                "reason": "对比",
                                "scheduled_date": TODAY.isoformat(),
                            }
                        ],
                    }
                ],
            },
        )
        assert result["ok"], result
        other = await client.get(
            f"/api/proposals/{result['proposals'][0]['proposal_id']}/plan-draft"
        )
        assert other.status_code == 200, other.text
        sid = await create_session(client)
        replies = cast(type[StubChatModel], llm_service.ChatOpenAI).replies
        replies.extend(
            [
                ToolCallReply("get_plan", {"goal_id": draft["goal_id"], "bind_draft": True}),
                ["请明确使用哪一稿"],
            ]
        )
        response = await client.post(
            f"/api/chat-sessions/{sid}/turns",
            json={
                "request_id": str(uuid4()),
                "content": "调整草稿",
            },
        )
        done = await wait_terminal(client, response.json()["id"])
        assert done["status"] == "COMPLETED", done
        assert done["bound_input"] is None
        error = json.loads(next(m.text for m in inputs[-1] if m.type == "tool"))
        assert error["ok"] is False and error["error"] == "PLAN_DRAFT_INVALID"
        assert draft["id"] in error["params"]["draftIds"]
        assert other.json()["id"] in error["params"]["draftIds"]
        replies.extend(
            [
                ToolCallReply(
                    "get_plan",
                    {
                        "goal_id": draft["goal_id"],
                        "draft_id": draft["id"],
                        "bind_draft": True,
                    },
                ),
                ["已读取明确指定的原稿"],
            ]
        )
        response = await client.post(
            f"/api/chat-sessions/{sid}/turns",
            json={
                "request_id": str(uuid4()),
                "content": "使用第一稿",
            },
        )
        done = await wait_terminal(client, response.json()["id"])
        assert done["status"] == "COMPLETED", done
        assert done["bound_input"]["target"]["object_id"] == draft["id"]
        assert done["bound_input"]["target"]["revision"] == 1
        assert (await client.get("/api/proposals", params={"session_id": sid})).json() == []


@pytest.mark.anyio
async def test_followup_keeps_frozen_scope_and_conflicts_with_later_manual_save(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    import asyncio
    import json
    from collections.abc import AsyncIterator

    from app.modules.llm import service as llm_service

    async with turns_app(tmp_path, monkeypatch, replies=[]) as (app, client, inputs):
        draft = await draft_fixture(app, client)
        item_id = draft["payload"]["phases"][0]["items"][1]["draft_item_id"]
        binding = {"goal_id": draft["goal_id"], "bind_draft": True, "item_ids": [item_id]}
        cast(type[StubChatModel], llm_service.ChatOpenAI).replies.extend(
            [
                ToolCallReply("get_plan", binding, "initial-binding"),
                ToolCallReply("get_plan", {**binding, "item_ids": []}, "scope-expansion"),
                ToolCallReply("get_plan", binding, "same-binding"),
                ToolCallReply(
                    "update_plan_draft",
                    {"changes": [{"draft_item_id": item_id, "estimated_minutes": 30}]},
                ),
                ["修订冲突，请审阅建议"],
            ]
        )
        original = llm_service.ChatOpenAI._astream  # pyright: ignore[reportPrivateUsage]
        entered, release = asyncio.Event(), asyncio.Event()

        async def gated(self: Any, messages: Any, **kwargs: Any) -> AsyncIterator[Any]:
            if any(m.type == "tool" for m in messages) and not entered.is_set():
                entered.set()
                await release.wait()
            async for chunk in original(self, messages, **kwargs):
                yield chunk

        monkeypatch.setattr(llm_service.ChatOpenAI, "_astream", gated)
        sid = await create_session(client)
        response = await client.post(
            f"/api/chat-sessions/{sid}/turns",
            json={
                "request_id": str(uuid4()),
                "content": "继续调整原稿任务B",
                "auth_mode": "FULL_ACCESS",
            },
        )
        assert response.status_code == 202, response.text
        try:
            await asyncio.wait_for(entered.wait(), 10)
            frozen = (await client.get(f"/api/chat-turns/{response.json()['id']}")).json()[
                "bound_input"
            ]
            assert frozen["target"]["revision"] == 1
            draft["payload"]["phases"][0]["items"][1]["content"] = "读取后人工保存"
            path = f"/api/proposals/{draft['proposal_id']}/plan-draft"
            saved = await client.put(path, json={"base_revision": 1, "payload": draft["payload"]})
            assert saved.status_code == 200, saved.text
        finally:
            release.set()
        done = await wait_terminal(client, response.json()["id"])
        assert done["status"] == "COMPLETED", done
        assert done["bound_input"] == frozen
        tool_results = [json.loads(m.text) for m in inputs[-1] if m.type == "tool"]
        assert tool_results[1]["error"] == "PLAN_DRAFT_INVALID"
        assert tool_results[2]["bound_input"] == frozen
        proposals = (await client.get("/api/proposals", params={"session_id": sid})).json()
        assert len(proposals) == 1 and proposals[0]["status"] == "FAILED", proposals
        assert proposals[0]["payload"]["base_revision"] == 1
        assert (await client.get(path)).json()["payload"] == saved.json()["payload"]
        assert (await client.get(path)).json()["revision"] == 2


@pytest.mark.anyio
@pytest.mark.parametrize("mode", ["REQUEST_APPROVAL", "AUTO_APPROVE", "FULL_ACCESS"])
@pytest.mark.parametrize("mutation", ["reorder", "delete", "replace"])
async def test_late_suggestions_preserve_current_draft_without_mapping_positions(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, mode: str, mutation: str
) -> None:
    import asyncio
    from collections.abc import AsyncIterator

    from app.modules.llm import service as llm_service

    async with turns_app(tmp_path, monkeypatch, replies=[]) as (app, client, _inputs):
        draft = await draft_fixture(app, client)
        item_id = draft["payload"]["phases"][0]["items"][0]["draft_item_id"]
        cast(type[StubChatModel], llm_service.ChatOpenAI).replies.extend(
            [
                ToolCallReply(
                    "update_plan_draft",
                    {"changes": [{"draft_item_id": item_id, "content": "迟到的修改不能覆盖"}]},
                ),
                ["完成"],
            ]
        )
        entered, release = asyncio.Event(), asyncio.Event()
        original = llm_service.ChatOpenAI._astream  # pyright: ignore[reportPrivateUsage]

        async def gated(self: Any, messages: Any, **kwargs: Any) -> AsyncIterator[Any]:
            if not entered.is_set():
                entered.set()
                await release.wait()
            async for chunk in original(self, messages, **kwargs):
                yield chunk

        monkeypatch.setattr(llm_service.ChatOpenAI, "_astream", gated)
        sid = await create_session(client)
        accepted = await client.post(
            f"/api/chat-sessions/{sid}/turns",
            json={
                "request_id": str(uuid4()),
                "content": "修改任务A",
                "auth_mode": mode,
                "bound_input": {
                    "target": {"object_id": draft["id"], "revision": 1, "item_ids": [item_id]}
                },
            },
        )
        assert accepted.status_code == 202, accepted.text
        await asyncio.wait_for(entered.wait(), 10)
        items = draft["payload"]["phases"][0]["items"]
        if mutation == "reorder":
            items.reverse()
        else:
            items.pop(0)
            if mutation == "replace":
                items.insert(
                    0,
                    {
                        **items[0],
                        "draft_item_id": None,
                        "client_item_id": str(uuid4()),
                        "content": "替代任务D",
                        "title": "任务D",
                    },
                )
        path = f"/api/proposals/{draft['proposal_id']}/plan-draft"
        saved = await client.put(path, json={"base_revision": 1, "payload": draft["payload"]})
        assert saved.status_code == 200, saved.text
        release.set()
        assert (await wait_terminal(client, accepted.json()["id"]))["status"] == "COMPLETED"
        proposals = (await client.get("/api/proposals", params={"session_id": sid})).json()
        assert len(proposals) == 1, proposals
        assert proposals[0]["status"] == ("PENDING" if mode == "REQUEST_APPROVAL" else "FAILED")
        assert (await client.get(path)).json()["payload"] == saved.json()["payload"]
        assert (await client.get(path)).json()["revision"] == 2
        confirmed = await client.post(f"/api/proposals/{proposals[0]['id']}/confirm")
        assert confirmed.status_code == 422, confirmed.text
        assert confirmed.json()["params"]["errorCode"] == "PLAN_DRAFT_REVISION_CONFLICT"
        suggestion = (
            await client.get(
                f"/api/chat-sessions/{sid}/workbench/plan-draft-changes/{proposals[0]['id']}"
            )
        ).json()
        assert (
            suggestion["change"]["payload"]["phases"][0]["items"][0]["content"]
            == "迟到的修改不能覆盖"
        )
        assert suggestion["current"]["revision"] == 2


@pytest.mark.anyio
@pytest.mark.parametrize("constraint", ["locked", "limit", "outside", "noop"])
async def test_domain_rejects_preservation_limit_and_scope_violations(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, constraint: str
) -> None:
    from app.modules.llm import service as llm_service

    async with turns_app(tmp_path, monkeypatch, replies=[]) as (app, client, _inputs):
        draft = await draft_fixture(app, client)
        items = draft["payload"]["phases"][0]["items"]
        if constraint == "locked":
            items[0]["user_locked"] = True
        if constraint == "limit":
            draft["payload"]["daily_limit_minutes"] = 60
        path = f"/api/proposals/{draft['proposal_id']}/plan-draft"
        saved = await client.put(path, json={"base_revision": 1, "payload": draft["payload"]})
        assert saved.status_code == 200, saved.text
        revision = saved.json()["revision"]
        changes = [
            {
                "draft_item_id": items[1 if constraint == "outside" else 0]["draft_item_id"],
                "estimated_minutes": 40,
                "content": "不允许的改动",
            }
        ]
        if constraint == "noop":
            changes = [{"draft_item_id": items[0]["draft_item_id"], "content": items[0]["content"]}]
        cast(type[StubChatModel], llm_service.ChatOpenAI).replies.extend(
            [
                ToolCallReply("update_plan_draft", {"changes": changes}),
                ["完成"],
            ]
        )
        sid = await create_session(client)
        accepted = await client.post(
            f"/api/chat-sessions/{sid}/turns",
            json={
                "request_id": str(uuid4()),
                "content": "修改任务A",
                "auth_mode": "FULL_ACCESS",
                "bound_input": {
                    "target": {
                        "object_id": draft["id"],
                        "revision": revision,
                        "item_ids": [items[0]["draft_item_id"]],
                    }
                },
            },
        )
        assert accepted.status_code == 202, accepted.text
        assert (await wait_terminal(client, accepted.json()["id"]))["status"] == "COMPLETED"
        assert (await client.get(path)).json()["payload"] == saved.json()["payload"]
        proposals = (await client.get("/api/proposals", params={"session_id": sid})).json()
        if constraint == "outside":
            assert proposals == []
        else:
            assert len(proposals) == 1 and proposals[0]["status"] == "FAILED", proposals
            assert proposals[0]["error_code"] == (
                "PLAN_DRAFT_INVALID"
                if constraint in ("locked", "noop")
                else "PLAN_SCHEDULE_INFEASIBLE"
            )


@pytest.mark.anyio
@pytest.mark.parametrize("control", ["downgrade", "cancel"])
async def test_stop_or_downgrade_during_generation_cannot_apply_late_change(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, control: str
) -> None:
    import asyncio
    from collections.abc import AsyncIterator

    from app.modules.llm import service as llm_service

    async with turns_app(tmp_path, monkeypatch, replies=[]) as (app, client, _inputs):
        draft = await draft_fixture(app, client)
        item_id = draft["payload"]["phases"][0]["items"][0]["draft_item_id"]
        cast(type[StubChatModel], llm_service.ChatOpenAI).replies.extend(
            [
                ToolCallReply(
                    "update_plan_draft",
                    {"changes": [{"draft_item_id": item_id, "content": "迟到结果"}]},
                ),
                ["结束"],
            ]
        )
        original = llm_service.ChatOpenAI._astream  # pyright: ignore[reportPrivateUsage]
        entered, release = asyncio.Event(), asyncio.Event()

        async def gated(self: Any, messages: Any, **kwargs: Any) -> AsyncIterator[Any]:
            if not entered.is_set():
                entered.set()
                await release.wait()
            async for chunk in original(self, messages, **kwargs):
                yield chunk

        monkeypatch.setattr(llm_service.ChatOpenAI, "_astream", gated)
        sid = await create_session(client)
        accepted = await client.post(
            f"/api/chat-sessions/{sid}/turns",
            json={
                "request_id": str(uuid4()),
                "content": "修改任务A",
                "auth_mode": "FULL_ACCESS",
                "bound_input": {
                    "target": {"object_id": draft["id"], "revision": 1, "item_ids": [item_id]}
                },
            },
        )
        assert accepted.status_code == 202, accepted.text
        tid = accepted.json()["id"]
        await asyncio.wait_for(entered.wait(), 10)
        if control == "cancel":
            response = await client.post(f"/api/chat-turns/{tid}/cancel")
        else:
            response = await client.post(
                "/api/agent/auth-mode/sessions",
                json={"session_id": sid, "from_mode": "FULL_ACCESS", "to_mode": "REQUEST_APPROVAL"},
            )
        release.set()
        assert response.status_code == (200 if control == "cancel" else 204), response.text
        done = await wait_terminal(client, tid)
        assert done["status"] == ("CANCELLED" if control == "cancel" else "COMPLETED"), done
        assert (await client.get(f"/api/proposals/{draft['proposal_id']}/plan-draft")).json()[
            "revision"
        ] == 1
        proposals = (await client.get("/api/proposals", params={"session_id": sid})).json()
        assert (
            proposals == []
            if control == "cancel"
            else len(proposals) == 1 and proposals[0]["status"] == "PENDING"
        )


@pytest.mark.anyio
async def test_stopping_after_suggestion_is_saved_prevents_later_manual_application(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    import asyncio

    from app.modules.llm import service as llm_service
    from tests.test_chat_turns import GatedReply

    release = asyncio.Event()
    async with turns_app(tmp_path, monkeypatch, replies=[]) as (app, client, _inputs):
        draft = await draft_fixture(app, client)
        item_id = draft["payload"]["phases"][0]["items"][0]["draft_item_id"]
        cast(type[StubChatModel], llm_service.ChatOpenAI).replies.extend(
            [
                ToolCallReply(
                    "update_plan_draft",
                    {"changes": [{"draft_item_id": item_id, "content": "保留待审建议"}]},
                ),
                GatedReply(("建议已受理",), release),
            ]
        )
        sid = await create_session(client)
        accepted = await client.post(
            f"/api/chat-sessions/{sid}/turns",
            json={
                "request_id": str(uuid4()),
                "content": "修改所选任务",
                "bound_input": {
                    "target": {"object_id": draft["id"], "revision": 1, "item_ids": [item_id]}
                },
            },
        )
        assert accepted.status_code == 202, accepted.text
        tid = accepted.json()["id"]
        proposals: list[dict[str, Any]] = []
        for _ in range(100):
            proposals = (await client.get("/api/proposals", params={"session_id": sid})).json()
            if proposals:
                break
            await asyncio.sleep(0.1)
        assert len(proposals) == 1, proposals
        assert (await client.post(f"/api/chat-turns/{tid}/cancel")).status_code == 200
        release.set()
        assert (await wait_terminal(client, tid))["status"] == "CANCELLED"
        confirmed = await client.post(f"/api/proposals/{proposals[0]['id']}/confirm")
        assert confirmed.status_code == 422, confirmed.text
        assert confirmed.json()["params"]["errorCode"] == "CHAT_TURN_CANCEL_IN_PROGRESS"
        change = (
            await client.get(
                f"/api/chat-sessions/{sid}/workbench/plan-draft-changes/{proposals[0]['id']}"
            )
        ).json()
        assert change["cancelled"] and change["current"]["revision"] == 1
        assert change["change"]["payload"]["phases"][0]["items"][0]["content"] == "保留待审建议"
