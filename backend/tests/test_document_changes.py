"""文稿建议通过聊天 Worker 与公开提案入口应用。"""

import asyncio
from collections.abc import AsyncIterator
from pathlib import Path
from typing import Any
from uuid import uuid4

import pytest
from sqlalchemy import select

from app.modules.agent.context_budget.models import ChatModelRequest
from tests.test_chat_turns import ToolCallReply, create_session, turns_app, wait_terminal


@pytest.mark.anyio
@pytest.mark.parametrize("mode", ["REQUEST_APPROVAL", "AUTO_APPROVE", "FULL_ACCESS"])
@pytest.mark.parametrize("whole", [False, True])
async def test_document_change_matrix(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, mode: str, whole: bool
) -> None:
    replacement = "新句"
    changes = [{"node_id": "first", "child_index": 0, "text": replacement}]
    async with turns_app(
        tmp_path,
        monkeypatch,
        replies=[ToolCallReply("edit_workspace_document", {"changes": changes}), ["完成"]],
    ) as (app, client, inputs):
        sid = await create_session(client)
        created = await client.post(
            "/api/workspace-documents", json={"request_id": str(uuid4()), "title": "文稿"}
        )
        document_id = created.json()["id"]
        url = f"/api/workspace-documents/{document_id}"
        body: list[dict[str, Any]] = [
            {
                "id": "first",
                "type": "p",
                "children": [{"text": "首🙂选区尾", "bold": True}, {"text": "同一段未选"}],
            },
            {"id": "second", "type": "h2", "children": [{"text": "第二段未选"}]},
            {
                "id": "quiz-ref",
                "type": "object_reference",
                "reference": {
                    "kind": "quiz",
                    "object_id": str(uuid4()),
                    "record_id": str(uuid4()),
                    "title": "习题引用",
                    "updated_at": "2026-11-13T00:00:00Z",
                },
                "children": [{"text": ""}],
            },
        ]
        save = {"base_revision": 1, "title": "文稿", "format_version": 1, "body": body}
        assert (await client.put(url, json=save)).status_code == 200
        target = {"document_id": document_id, "revision": 2}
        if not whole:
            target["ranges"] = [{"node_id": "first", "child_index": 0, "start": 2, "end": 4}]
        request_id = str(uuid4())
        request = {
            "request_id": request_id,
            "content": "整理全文" if whole else "精简所选文字",
            "auth_mode": mode,
            "bound_input": {"document_target": target},
        }
        accepted = await client.post(f"/api/chat-sessions/{sid}/turns", json=request)
        assert accepted.status_code == 202, accepted.text
        turn_id = accepted.json()["id"]
        assert (await wait_terminal(client, turn_id))["status"] == "COMPLETED"
        if not whole:
            prompt = "\n".join(message.text for message in inputs[0])
            assert "选区" in prompt and "首🙂" not in prompt and "第二段未选" not in prompt
        proposals = (await client.get("/api/proposals", params={"session_id": sid})).json()
        assert len(proposals) == 1, proposals
        proposal = proposals[0]
        auto = mode == "FULL_ACCESS" or (mode == "AUTO_APPROVE" and not whole)
        assert proposal["status"] == ("APPLIED" if auto else "PENDING")
        assert (await client.get(url)).json()["revision"] == (3 if auto else 2)
        confirm = f"/api/proposals/{proposal['id']}/confirm"
        result = await client.post(confirm)
        assert result.status_code == 200, result.text
        assert (await client.post(confirm)).json()["result"] == result.json()["result"]
        current = (await client.get(url)).json()
        assert current["revision"] == 3
        assert current["ai_edit"] is True
        assert current["body"][0]["children"][0] == {
            "text": replacement if whole else "首🙂新句尾",
            "bold": True,
        }
        assert current["body"][0]["children"][1:] == body[0]["children"][1:]
        assert current["body"][1:] == body[1:]
        assert (await client.get(url + "/revisions/2")).json()["body"] == body
        replay = await client.post(f"/api/chat-sessions/{sid}/turns", json=request)
        assert replay.status_code == 202 and replay.json()["id"] == turn_id
        looked_up = await client.get(
            f"/api/chat-sessions/{sid}/turns", params={"request_id": request_id}
        )
        assert [item["id"] for item in looked_up.json()["turns"]] == [turn_id]
        operations = (await client.get("/api/agent/operations", params={"session_id": sid})).json()
        assert len(operations) == 1
        async with app.state.session_factory() as session:
            requests = list(
                await session.scalars(
                    select(ChatModelRequest).where(ChatModelRequest.turn_id == turn_id)
                )
            )
            assert len(requests) == len(inputs) == 2
            assert all(row.status.value == "COMPLETED" for row in requests)
        restore = {
            "action": "restore_revision",
            "request_id": str(uuid4()),
            "base_revision": 3,
            "revision": 2,
        }
        restored = await client.post(url + "/manage", json=restore)
        assert restored.status_code == 200 and restored.json()["revision"] == 4
        assert (await client.post(url + "/manage", json=restore)).json() == restored.json()
        assert (await client.get(url)).json()["body"] == body


@pytest.mark.anyio
@pytest.mark.parametrize(
    "control",
    ["save", "unsaved", "before_snapshot", "delete", "downgrade", "cancel", "outside", "knowledge"],
)
async def test_document_change_preserves_late_or_forbidden_writes(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, control: str
) -> None:
    release = asyncio.Event()
    call = ToolCallReply(
        "edit_workspace_document",
        {
            "changes": [
                {
                    "node_id": "outside" if control == "outside" else "chosen",
                    "child_index": 0,
                    "text": "建议文字",
                }
            ]
        },
    )
    async with turns_app(
        tmp_path,
        monkeypatch,
        replies=[call, ["完成"]],
    ) as (_, client, inputs):
        from app.modules.llm import service as llm_service

        original = llm_service.ChatOpenAI._astream  # pyright: ignore[reportPrivateUsage]
        entered = asyncio.Event()

        async def gated(self: Any, messages: Any, **kwargs: Any) -> AsyncIterator[Any]:
            if not entered.is_set():
                entered.set()
                await release.wait()
            async for chunk in original(self, messages, **kwargs):
                yield chunk

        if control == "before_snapshot":
            from app.modules.agent.turns import worker

            build_prompt = worker.session_context

            async def gated_prompt(*args: Any, **kwargs: Any) -> Any:
                entered.set()
                await release.wait()
                return await build_prompt(*args, **kwargs)

            monkeypatch.setattr(worker, "session_context", gated_prompt)
        else:
            monkeypatch.setattr(llm_service.ChatOpenAI, "_astream", gated)
        sid = await create_session(
            client, agent_id="knowledge" if control == "knowledge" else "general"
        )
        doc = (
            await client.post(
                "/api/workspace-documents",
                json={
                    "request_id": str(uuid4()),
                    "title": "并发文稿",
                    "session_id": sid,
                },
            )
        ).json()
        url = f"/api/workspace-documents/{doc['id']}"
        body = [
            {"id": name, "type": "p", "children": [{"text": name}]}
            for name in ("chosen", "outside")
        ]
        save = {"base_revision": 1, "title": "并发文稿", "format_version": 1, "body": body}
        assert (await client.put(url, json=save)).status_code == 200
        accepted = await client.post(
            f"/api/chat-sessions/{sid}/turns",
            json={
                "request_id": str(uuid4()),
                "content": "精简所选文字",
                "auth_mode": "FULL_ACCESS",
                "bound_input": {
                    "document_target": {
                        "document_id": doc["id"],
                        "revision": 2,
                        "ranges": [{"node_id": "chosen", "child_index": 0}],
                    }
                },
            },
        )
        if control == "knowledge":
            assert accepted.status_code == 422 and not inputs
            return
        assert accepted.status_code == 202, accepted.text
        tid = accepted.json()["id"]
        await asyncio.wait_for(entered.wait(), 10)
        if control == "save":
            assert (
                await client.put(url, json={**save, "base_revision": 2, "title": "人工修改"})
            ).status_code == 200
        elif control in ("unsaved", "before_snapshot"):
            editing = f"/api/chat-sessions/workbench/documents/{doc['id']}/revisions/2/editing"
            assert (await client.post(editing)).status_code == 204
        elif control == "delete":
            assert (
                await client.post(
                    url + "/manage",
                    json={
                        "action": "delete",
                        "request_id": str(uuid4()),
                        "base_revision": 2,
                    },
                )
            ).status_code == 200
        elif control == "cancel":
            assert (await client.post(f"/api/chat-turns/{tid}/cancel")).status_code == 200
        elif control == "downgrade":
            assert (
                await client.post(
                    "/api/agent/auth-mode/sessions",
                    json={
                        "session_id": sid,
                        "from_mode": "FULL_ACCESS",
                        "to_mode": "REQUEST_APPROVAL",
                    },
                )
            ).status_code == 204
        release.set()
        done = await wait_terminal(client, tid)
        proposals = (await client.get("/api/proposals", params={"session_id": sid})).json()
        if control in ("save", "unsaved", "before_snapshot", "delete", "downgrade"):
            assert len(proposals) == 1, (done, proposals)
            proposal = proposals[0]
            assert proposal["status"] == ("PENDING" if control == "downgrade" else "FAILED")
            if control != "downgrade":
                assert proposal["error_code"] == "WORKSPACE_DOCUMENT_REVISION_CONFLICT"
            review = await client.get(
                f"/api/chat-sessions/{sid}/workbench/document-changes/{proposal['id']}"
            )
            assert review.status_code == 200
            assert review.json()["change"]["changes"][0]["text"] == "建议文字"
        else:
            assert not proposals, proposals
        current = await client.get(url)
        if control == "delete":
            assert current.status_code == 404
        else:
            assert current.json()["body"] == body
            assert current.json()["revision"] == (3 if control == "save" else 2)
        assert not (await client.get("/api/agent/operations", params={"session_id": sid})).json()
