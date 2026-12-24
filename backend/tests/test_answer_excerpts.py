"""回答摘录：公开 API、真实 SQLite、重启与来源失效。"""

import json
from pathlib import Path
from typing import Any
from uuid import uuid4

import pytest

from app.core.data_dir import ensure_data_dir
from app.modules.agent.models import ChatMessage
from app.modules.agent.schemas import ChatRole
from app.modules.data.archive import export_archive, restore_archive
from app.modules.workspace_document.schemas import DocumentReadSelection
from app.modules.workspace_document.service import WorkspaceDocumentService
from tests.test_archive import running_app
from tests.test_chat_turns import create_session
from tests.test_chat_turns_recovery import recovery_app
from tests.test_shared_refs import ITEM_ML_WEB, REC_ML_PAPER, seed_full_corpus


@pytest.fixture(scope="module")
def anyio_backend() -> str:
    return "asyncio"


@pytest.mark.anyio
async def test_two_answers_keep_independent_sources_after_restart(tmp_path: Path) -> None:
    async with running_app(tmp_path) as (app, client):
        chat_id = await create_session(client)
        messages: list[tuple[str, str]] = []
        async with app.state.session_factory() as session, session.begin():
            for title in ("第一份资料", "第二份资料"):
                message = ChatMessage(
                    session_id=chat_id,
                    role=ChatRole.ASSISTANT,
                    content=f"{title}中的解释 [1]",
                    citations_json=json.dumps(
                        [
                            {
                                "index": 1,
                                "source": "web",
                                "url": f"https://example.com/{len(messages)}",
                                "title": title,
                            }
                        ]
                    ),
                )
                session.add(message)
                await session.flush()
                messages.append((message.id, message.content))
        excerpts: list[dict[str, Any]] = []
        for message_id, content in messages:
            args = {
                "request_id": str(uuid4()),
                "session_id": chat_id,
                "message_id": message_id,
                "expected_content": content,
                "selection": "解释 [1]",
            }
            response = await client.post("/api/workspace-documents/answer-excerpts", json=args)
            assert response.status_code == 201, response.text
            excerpt = response.json()
            assert excerpt["content"] == "解释 [1]"
            assert excerpt["message_id"] == message_id
            assert excerpt["content_version"]
            assert (
                await client.post("/api/workspace-documents/answer-excerpts", json=args)
            ).json() == excerpt
            conflict = await client.post(
                "/api/workspace-documents/answer-excerpts", json={**args, "selection": "改参数"}
            )
            assert conflict.status_code == 409
            excerpts.append(excerpt)
        document = (
            await client.post(
                "/api/workspace-documents",
                json={"request_id": "excerpt-doc", "title": "跨回答摘录"},
            )
        ).json()
        body: list[dict[str, Any]] = [
            {
                "id": str(uuid4()),
                "type": "answer_reference",
                "excerpt": excerpt,
                "children": [{"text": ""}],
            }
            for excerpt in excerpts
        ]
        url = f"/api/workspace-documents/{document['id']}"
        response = await client.put(
            url,
            json={
                "base_revision": 1,
                "title": document["title"],
                "format_version": 1,
                "body": body,
            },
        )
        assert response.status_code == 200, response.text
    async with running_app(tmp_path) as (_, client):
        restored = (await client.get(url)).json()
        assert restored["body"] == body
        for index, node in enumerate(restored["body"]):
            source = (
                await client.get(
                    f"/api/workspace-documents/answer-excerpts/{node['excerpt']['id']}/source"
                )
            ).json()
            assert source["message_id"] == messages[index][0]
            assert source["available"] is True
            assert source["citations"][0]["citation"]["url"] == f"https://example.com/{index}"
        assert (await client.delete(f"/api/chat-sessions/{chat_id}")).status_code == 204
        source = (
            await client.get(f"/api/workspace-documents/answer-excerpts/{excerpts[0]['id']}/source")
        ).json()
        assert source["available"] is False
        assert source["content"] is None
        assert (await client.get(url)).json()["body"] == body
        archive = tmp_path / "exports" / await export_archive(tmp_path, include_secrets=False)
    restored_dir = tmp_path / "restored"
    ensure_data_dir(restored_dir)
    await restore_archive(restored_dir, archive)
    async with running_app(restored_dir) as (_, client):
        assert (await client.get(url)).json()["body"] == body
        source = (
            await client.get(f"/api/workspace-documents/answer-excerpts/{excerpts[1]['id']}/source")
        ).json()
        assert source["message_id"] == messages[1][0] and source["available"] is False


@pytest.mark.anyio
async def test_excerpt_selection_checks_revision_identity_and_exclusion(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    async with recovery_app(tmp_path, monkeypatch, replies=[["读取结果"]]) as (app, client, _):
        origin = await create_session(client)
        other = await create_session(client)
        async with app.state.session_factory() as session, session.begin():
            user = ChatMessage(session_id=origin, role=ChatRole.USER, content="原问题")
            answer = ChatMessage(
                session_id=origin, role=ChatRole.ASSISTANT, content="**原回答**及选区"
            )
            session.add_all([user, answer])
            await session.flush()
            message_id, user_id = answer.id, user.id
        args = {
            "request_id": str(uuid4()),
            "session_id": origin,
            "message_id": message_id,
            "expected_content": "**原回答**及选区",
            "selection": "原回答",
        }
        assert (
            await client.post(
                "/api/workspace-documents/answer-excerpts", json={**args, "session_id": other}
            )
        ).status_code == 404
        assert (
            await client.post(
                "/api/workspace-documents/answer-excerpts", json={**args, "message_id": user_id}
            )
        ).status_code == 404
        assert (
            await client.post(
                "/api/workspace-documents/answer-excerpts",
                json={**args, "expected_content": "过期回答"},
            )
        ).status_code == 409
        excerpt = (await client.post("/api/workspace-documents/answer-excerpts", json=args)).json()
        document = (
            await client.post(
                "/api/workspace-documents",
                json={"request_id": "selected-document", "title": "选区稿"},
            )
        ).json()
        url = f"/api/workspace-documents/{document['id']}"
        node = {
            "id": "answer-node",
            "type": "answer_reference",
            "excerpt": excerpt,
            "children": [{"text": ""}],
        }
        save = {"base_revision": 1, "title": document["title"], "format_version": 1, "body": [node]}
        forged: dict[str, Any] = {
            **node,
            "excerpt": {**excerpt, "source_ids": [], "content": "篡改快照"},
        }
        rejected = await client.put(url, json={**save, "body": [forged]})
        assert rejected.status_code == 422, rejected.text
        assert (await client.put(url, json=save)).status_code == 200
        bound = {"documents": [{"document_id": document["id"], "revision": 2}]}
        preview = await client.post(
            f"/api/chat-sessions/{other}/context/estimates",
            json={"content": "读取选区", "bound_input": bound},
        )
        assert preview.status_code == 200, preview.text
        edited = {
            **node,
            "children": [{"id": "excerpt-paragraph", "type": "p", "children": [{"text": "改写"}]}],
        }
        response = await client.put(url, json={**save, "base_revision": 2, "body": [edited]})
        assert response.status_code == 200, response.text
        selection = DocumentReadSelection.model_validate(
            {"document_id": document["id"], "revision": 3, "node_ids": ["excerpt-paragraph"]}
        )
        async with app.state.session_factory() as session:
            selected = await WorkspaceDocumentService.read_selection(session, selection)
        assert selected.content == "改写"
        assert f"excerpt:{excerpt['id']}" in selected.source_ids
        rules = await client.post(
            f"/api/chat-sessions/{origin}/context/rules",
            json={
                "expected_version": 1,
                "action": "EXCLUDE_TURN",
                "turn_ids": [f"legacy:{user_id}"],
            },
        )
        assert rules.status_code == 200, rules.text
        source = (
            await client.get(f"/api/workspace-documents/answer-excerpts/{excerpt['id']}/source")
        ).json()
        assert source["available"] is False and source["content"] is None
        denied = await client.post(
            f"/api/chat-sessions/{other}/turns",
            json={
                "request_id": "excluded-excerpt",
                "content": "读取选区",
                "bound_input": {"documents": [selection.model_dump(mode="json")]},
            },
        )
        assert denied.status_code == 409 and denied.json()["code"] == "CONTEXT_SOURCE_EXCLUDED", (
            denied.text
        )
        assert (await client.get(url)).json()["body"] == [edited]


@pytest.mark.anyio
async def test_mixed_sources_revalidate_each_material_without_losing_excerpt(
    tmp_path: Path,
) -> None:
    async with running_app(tmp_path) as (app, client):
        await seed_full_corpus(app.state.session_factory)
        chat = await create_session(client, scope="ALL")
        citations = [
            {"index": 1, "source": "record", "record_id": REC_ML_PAPER, "quote": "梯度下降"},
            {
                "index": 2,
                "source": "library",
                "library_item_id": ITEM_ML_WEB,
                "quote": "注意力机制",
            },
            {"index": 3, "source": "web", "url": "https://example.com/third", "title": "网络资料"},
        ]
        async with app.state.session_factory() as session, session.begin():
            message = ChatMessage(
                session_id=chat,
                role=ChatRole.ASSISTANT,
                content="多来源回答 [1][2][3]",
                citations_json=json.dumps(citations),
            )
            session.add(message)
            await session.flush()
            identity = message.id
        response = await client.post(
            "/api/workspace-documents/answer-excerpts",
            json={
                "request_id": str(uuid4()),
                "session_id": chat,
                "message_id": identity,
                "expected_content": "多来源回答 [1][2][3]",
            },
        )
        assert response.status_code == 201, response.text
        excerpt = response.json()
        assert set(excerpt["source_ids"]) == {
            f"message:{identity}",
            f"record:{REC_ML_PAPER}",
            f"library:{ITEM_ML_WEB}",
        }
        url = f"/api/workspace-documents/answer-excerpts/{excerpt['id']}/source"
        source = (await client.get(url)).json()
        assert source["available"] is True
        assert [entry["available"] for entry in source["citations"]] == [True, True, True]
        assert (await client.delete(f"/api/records/{REC_ML_PAPER}")).status_code == 204
        source = (await client.get(url)).json()
        assert source["available"] is False and source["content"] is None
        assert [entry["available"] for entry in source["citations"]] == [False, True, True]
