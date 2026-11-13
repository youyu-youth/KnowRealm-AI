"""选择范围、总结生成和新稿都通过公开入口和生产 Worker 验证。"""

import asyncio
from pathlib import Path
from typing import Any
from uuid import uuid4

import aiosqlite
import pytest

from tests.test_chat_turns import (
    GatedReply,
    ToolCallReply,
    create_session,
    submit,
    turns_app,
    wait_terminal,
)
from tests.test_chat_turns_recovery import recovery_app


@pytest.mark.anyio
async def test_digest_uses_only_selected_messages_and_replays_result(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    async with turns_app(
        tmp_path,
        monkeypatch,
        replies=[
            ["选中回答"],
            ["未选回答"],
            ToolCallReply(
                "finish_conversation_digest", {"title": "学习小结", "paragraphs": ["归纳结果"]}
            ),
            ["下一轮回答"],
        ],
    ) as (_, client, inputs):
        sid = await create_session(client)
        path = f"/api/chat-sessions/{sid}"
        turn_ids: list[str] = []
        for text in ("选中问题", "未选问题"):
            response = await submit(client, sid, text, request_id=str(uuid4()))
            turn = await wait_terminal(client, response.json()["id"])
            assert turn["status"] == "COMPLETED"
            turn_ids.append(str(turn["id"]))
        messages = (await client.get(path + "/messages")).json()
        selected = [item["id"] for item in messages if item["content"].startswith("选中")]
        assert len(selected) == 2
        request = {
            "request_id": str(uuid4()),
            "content": "总结所选消息",
            "bound_input": {"digest": {"message_ids": selected}},
        }
        response = await client.post(path + "/turns", json=request)
        assert response.status_code == 202, response.text
        turn_id = response.json()["id"]
        terminal = await wait_terminal(client, turn_id)
        assert terminal["status"] == "COMPLETED", terminal
        prompt = "\n".join(message.text for message in inputs[2])
        assert "选中问题" in prompt and "选中回答" in prompt
        assert "未选问题" not in prompt and "未选回答" not in prompt
        document_id = terminal["digest_result"]["document_id"]
        url = f"/api/workspace-documents/{document_id}"
        document = (await client.get(url)).json()
        assert document["title"] == "学习小结"
        assert document["body"][0]["children"] == [{"text": "归纳结果"}]
        sources = (await client.get(url + "/digest-sources")).json()
        assert [item["message_id"] for item in sources[0]["messages"]] == selected
        assert all(item["available"] for item in sources[0]["messages"])
        replay = await client.post(path + "/turns", json=request)
        assert replay.json()["id"] == turn_id
        assert replay.json()["digest_result"] == terminal["digest_result"]
        changed = await client.post(
            path + "/turns",
            json={**request, "bound_input": {"digest": {"message_ids": selected[:1]}}},
        )
        assert changed.json()["code"] == "CHAT_TURN_REQUEST_CONFLICT"
        response = await submit(client, sid, "新的问题", request_id=str(uuid4()))
        assert (await wait_terminal(client, response.json()["id"]))["status"] == "COMPLETED"
        next_prompt = "\n".join(message.text for message in inputs[3])
        assert "归纳结果" not in next_prompt and "总结所选消息" not in next_prompt
        assert (await client.get(url)).json() == document
        context = (await client.get(path + "/context")).json()
        excluded = await client.post(
            path + "/context/rules",
            json={
                "action": "EXCLUDE_TURN",
                "expected_version": context["version"],
                "turn_ids": [turn_ids[0]],
            },
        )
        assert excluded.status_code == 200, excluded.text
        stale = (await client.get(url + "/digest-sources")).json()[0]["messages"]
        assert all(not item["available"] for item in stale)
        refused = await client.post(path + "/turns", json={**request, "request_id": str(uuid4())})
        assert refused.json()["code"] == "CONTEXT_SOURCE_EXCLUDED"
        assert (await client.get(url)).json() == document
        lookup = (await client.get(f"/api/chat-turns/{turn_id}")).json()
        frozen = lookup["bound_input"]["digest"]["messages"]
        assert [item["message_id"] for item in frozen] == selected
        assert not any(item["content"] or item["citations"] for item in frozen)
        copied = await client.post(
            url + "/manage",
            json={
                "action": "copy",
                "request_id": str(uuid4()),
                "base_revision": document["revision"],
            },
        )
        assert copied.status_code == 200, copied.text
        for identity, revision in (
            (document_id, document["revision"]),
            (copied.json()["document_id"], copied.json()["revision"]),
        ):
            reused = await client.post(
                path + "/turns",
                json={
                    "request_id": str(uuid4()),
                    "content": "读工作稿",
                    "bound_input": {"documents": [{"document_id": identity, "revision": revision}]},
                },
            )
            assert reused.json()["code"] == "CONTEXT_SOURCE_EXCLUDED"


@pytest.mark.anyio
@pytest.mark.parametrize(
    ("destination", "mode", "expected"),
    [
        ("append", "REQUEST_APPROVAL", "PENDING"),
        ("append", "AUTO_APPROVE", "APPLIED"),
        ("append", "FULL_ACCESS", "APPLIED"),
        ("organize", "REQUEST_APPROVAL", "PENDING"),
        ("organize", "AUTO_APPROVE", "PENDING"),
        ("organize", "FULL_ACCESS", "APPLIED"),
    ],
)
async def test_digest_existing_draft_uses_approval_and_history(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, destination: str, mode: str, expected: str
) -> None:
    output = (
        {"paragraphs": ["追加内容"]}
        if destination == "append"
        else {"changes": [{"node_id": "main", "child_index": 0, "text": "整理正文"}]}
    )
    async with turns_app(
        tmp_path,
        monkeypatch,
        replies=[["来源回答"], ToolCallReply("finish_conversation_digest", output)],
    ) as (_, client, inputs):
        sid = await create_session(client)
        path = f"/api/chat-sessions/{sid}"
        original = await submit(client, sid, "来源问题", request_id=str(uuid4()))
        source = (await wait_terminal(client, original.json()["id"]))["final_message_id"]
        doc = (
            await client.post(
                "/api/workspace-documents",
                json={
                    "request_id": str(uuid4()),
                    "title": "目标",
                },
            )
        ).json()
        url = f"/api/workspace-documents/{doc['id']}"
        body = [
            {"id": "main", "type": "h2", "children": [{"text": "原稿正文", "bold": True}]},
            {"id": "untouched", "type": "p", "children": [{"text": "不修改的段落"}]},
        ]
        assert (
            await client.put(
                url,
                json={
                    "base_revision": 1,
                    "title": "目标",
                    "format_version": 1,
                    "body": body,
                },
            )
        ).status_code == 200
        response = await client.post(
            path + "/turns",
            json={
                "request_id": str(uuid4()),
                "content": "总结",
                "auth_mode": mode,
                "bound_input": {
                    "digest": {"message_ids": [source], "destination": destination},
                    "document_target": {"document_id": doc["id"], "revision": 2},
                },
            },
        )
        assert response.status_code == 202, response.text
        terminal = await wait_terminal(client, response.json()["id"])
        assert terminal["status"] == "COMPLETED", terminal
        prompt = "\n".join(message.text for message in inputs[-1])
        assert "来源回答" in prompt and "来源问题" not in prompt
        assert ("原稿正文" in prompt) == (destination == "organize")
        proposal_id = terminal["digest_result"]["proposal_id"]
        suggestion = (await client.get(path + f"/workbench/document-changes/{proposal_id}")).json()
        assert suggestion["status"] == expected, suggestion
        assert (await client.get(url)).json()["revision"] == (2 if expected == "PENDING" else 3)
        confirm = await client.post(f"/api/proposals/{proposal_id}/confirm")
        assert confirm.status_code == 200, confirm.text
        assert (await client.post(f"/api/proposals/{proposal_id}/confirm")).json() == confirm.json()
        current = (await client.get(url)).json()
        assert current["revision"] == 3
        if destination == "append":
            assert current["body"][:2] == body
            assert current["body"][2]["children"] == [{"text": "追加内容"}]
        else:
            assert current["body"][1] == body[1]
            assert current["body"][0]["children"] == [{"text": "整理正文", "bold": True}]
        assert (await client.get(url + "/revisions/2")).json()["body"] == body
        assert (await client.get(url + "/digest-sources")).json()[0]["revision"] == 3
        assert (
            len((await client.get("/api/agent/operations", params={"session_id": sid})).json()) == 1
        )


@pytest.mark.anyio
async def test_digest_rejects_incomplete_and_cancel_writes_no_draft(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    release = asyncio.Event()
    async with turns_app(
        tmp_path,
        monkeypatch,
        replies=[["完成"], None, GatedReply((), release)],
    ) as (_, client, inputs):
        sid = await create_session(client)
        path = f"/api/chat-sessions/{sid}"
        original = await submit(client, sid, "可用", request_id=str(uuid4()))
        source = (await wait_terminal(client, original.json()["id"]))["final_message_id"]
        failed = await submit(client, sid, "未完成", request_id=str(uuid4()))
        failed_turn = await wait_terminal(client, failed.json()["id"])
        assert failed_turn["status"] == "FAILED"
        request = {
            "request_id": str(uuid4()),
            "content": "总结",
            "bound_input": {"digest": {"message_ids": [failed_turn["user_message_id"]]}},
        }
        rejected = await client.post(path + "/turns", json=request)
        assert rejected.json()["code"] == "CONTEXT_HISTORY_RANGE_INVALID"
        accepted = await client.post(
            path + "/turns",
            json={**request, "bound_input": {"digest": {"message_ids": [source]}}},
        )
        assert accepted.status_code == 202 and accepted.json()["status"] == "QUEUED"
        async with asyncio.timeout(10):
            while len(inputs) != 3:
                await asyncio.sleep(0.05)
        turn_id = accepted.json()["id"]
        assert (await client.get(f"/api/chat-turns/{turn_id}")).json()["status"] == "RUNNING"
        stopped = await client.post(f"/api/chat-turns/{turn_id}/cancel")
        assert stopped.status_code == 200, stopped.text
        assert (await wait_terminal(client, turn_id))["status"] == "CANCELLED"
        assert (await client.get("/api/workspace-documents", params={"scope": "ALL"})).json()[
            "total"
        ] == 0


@pytest.mark.anyio
@pytest.mark.parametrize("checkpoint_available", [True, False])
async def test_digest_recovers_finished_generation_before_business_commit(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, checkpoint_available: bool
) -> None:
    from app.modules.agent.turns.service import ChatTurnService

    finalize = ChatTurnService.finalize_completed
    entered, release = asyncio.Event(), asyncio.Event()

    async def hold_digest_commit(**kwargs: Any) -> Any:
        if kwargs.get("digest"):
            entered.set()
            await release.wait()
        return await finalize(**kwargs)

    with monkeypatch.context() as patch:
        patch.setattr(ChatTurnService, "finalize_completed", staticmethod(hold_digest_commit))
        async with recovery_app(
            tmp_path,
            patch,
            replies=[
                ["来源回答"],
                ToolCallReply(
                    "finish_conversation_digest", {"title": "恢复稿", "paragraphs": ["结果"]}
                ),
            ],
        ) as (app, client, _):
            sid = await create_session(client)
            original = await submit(client, sid, "来源", request_id=str(uuid4()))
            source = (await wait_terminal(client, original.json()["id"]))["final_message_id"]
            request = {
                "request_id": str(uuid4()),
                "content": "总结",
                "bound_input": {"digest": {"message_ids": [source]}},
            }
            accepted = await client.post(f"/api/chat-sessions/{sid}/turns", json=request)
            assert accepted.status_code == 202, accepted.text
            turn_id = accepted.json()["id"]
            await asyncio.wait_for(entered.wait(), 10)
            if not checkpoint_available:
                from app.modules.agent.turns.worker import turn_thread_id

                await app.state.chat_checkpointer.adelete_thread(turn_thread_id(turn_id))
            assert (await client.get("/api/workspace-documents", params={"scope": "ALL"})).json()[
                "total"
            ] == 0
            # 模拟图已落盘而业务事务尚未开始时进程结束。
            async with aiosqlite.connect(tmp_path / "knowrealm.db") as db:
                await db.execute(
                    "UPDATE chat_turns SET status = 'INTERRUPTED' WHERE id = ?", (turn_id,)
                )
                await db.commit()
            release.set()

    async with recovery_app(tmp_path, monkeypatch, replies=[]) as (_, client, inputs):
        continued = await client.post(f"/api/chat-turns/{turn_id}/resume", json={})
        assert continued.status_code == 200, continued.text
        completed = await wait_terminal(client, turn_id)
        if not checkpoint_available:
            assert completed["status"] == "FAILED"
            assert completed["error_code"] == "CHAT_TURN_RESUME_UNSAFE"
            assert not inputs
            return
        assert completed["status"] == "COMPLETED", completed
        assert completed["digest_result"]["document_id"]
        assert not inputs
        repeated = await client.post(f"/api/chat-sessions/{sid}/turns", json=request)
        assert repeated.json()["digest_result"] == completed["digest_result"]
        assert (await client.get("/api/workspace-documents", params={"scope": "ALL"})).json()[
            "total"
        ] == 1


@pytest.mark.anyio
async def test_digest_append_retains_suggestion_after_target_changes(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    async with turns_app(
        tmp_path,
        monkeypatch,
        replies=[
            ["来源回答"],
            ToolCallReply("finish_conversation_digest", {"paragraphs": ["追加内容"]}),
        ],
    ) as (_, client, _):
        sid = await create_session(client)
        path = f"/api/chat-sessions/{sid}"
        original = await submit(client, sid, "来源", request_id=str(uuid4()))
        source = (await wait_terminal(client, original.json()["id"]))["final_message_id"]
        doc = (
            await client.post(
                "/api/workspace-documents", json={"request_id": str(uuid4()), "title": "原稿"}
            )
        ).json()
        response = await client.post(
            path + "/turns",
            json={
                "request_id": str(uuid4()),
                "content": "总结",
                "auth_mode": "REQUEST_APPROVAL",
                "bound_input": {
                    "digest": {"message_ids": [source], "destination": "append"},
                    "document_target": {"document_id": doc["id"], "revision": 1},
                },
            },
        )
        assert response.status_code == 202, response.text
        result = await wait_terminal(client, response.json()["id"])
        proposal_id = result["digest_result"]["proposal_id"]
        url = f"/api/workspace-documents/{doc['id']}"
        saved = await client.put(
            url,
            json={
                "base_revision": 1,
                "title": "人工修改",
                "format_version": 1,
                "body": doc["body"],
            },
        )
        assert saved.status_code == 200, saved.text
        rejected = await client.post(f"/api/proposals/{proposal_id}/confirm")
        assert rejected.json()["code"] == "PROPOSAL_APPLY_FAILED"
        suggestion = (await client.get(path + f"/workbench/document-changes/{proposal_id}")).json()
        assert suggestion["error_code"] == "WORKSPACE_DOCUMENT_REVISION_CONFLICT"
        assert suggestion["change"]["append_paragraphs"] == ["追加内容"]
        assert (await client.get(url)).json() == saved.json()
