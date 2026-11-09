"""文稿业务引用：公开 API、不含答案的投影和保存恢复。"""

from pathlib import Path
from typing import Any
from uuid import uuid4

import pytest

from app.db.base import utcnow
from app.modules.agent.models import ChatMessage
from app.modules.agent.schemas import ChatRole
from app.modules.knowledge_point.models import KnowledgePoint
from app.modules.quiz.models import Quiz
from tests.test_archive import running_app
from tests.test_chat_turns import create_session
from tests.test_shared_refs import (
    COURSE_AGENT,
    COURSE_DB,
    ITEM_ML_PAPER,
    REC_AGENT_NOTE,
    REC_ML_PAPER,
    seed_full_corpus,
    seed_ref,
)


@pytest.fixture(scope="module")
def anyio_backend() -> str:
    return "asyncio"


@pytest.mark.anyio
async def test_reference_preview_never_contains_answers_and_roundtrips(tmp_path: Path) -> None:
    async with running_app(tmp_path) as (app, client):
        await seed_full_corpus(app.state.session_factory)
        async with app.state.session_factory() as session, session.begin():
            kp = KnowledgePoint(
                record_id=REC_ML_PAPER,
                name="梯度",
                detail="梯度指向增长最快的方向",
                tags="[]",
                importance=3,
                generation_status="ACTIVE",
            )
            quiz = Quiz(
                record_id=REC_ML_PAPER,
                generation_status="ACTIVE",
                question_type="MULTIPLE_CHOICE",
                stem="梯度的方向？",
                options_json='["增长最快", "下降最快"]',
                correct_answer_json="0",
                explanation="答案专有内容",
                difficulty="EASY",
            )
            session.add_all([kp, quiz])
            await session.flush()
            kp_id, quiz_id = kp.id, quiz.id
        refs = (await client.get("/api/workspace-documents/object-references")).json()
        assert {item["object_id"] for item in refs["items"]} == {kp_id, quiz_id}
        nodes: list[dict[str, Any]] = [
            {
                "id": str(uuid4()),
                "type": "object_reference",
                "reference": ref,
                "children": [{"text": ""}],
            }
            for ref in refs["items"]
        ]
        for status, answered in (("ACTIVE", False), ("ACTIVE", True), ("DRAFT", False)):
            async with app.state.session_factory() as session, session.begin():
                quiz = await session.get(Quiz, quiz_id)
                assert quiz is not None
                quiz.generation_status = status
                quiz.answered_at = utcnow() if answered else None
            response = await client.get(
                f"/api/workspace-documents/object-references/quiz/{quiz_id}"
            )
            assert response.status_code == 200, response.text
            preview = response.json()
            assert preview["answered"] is answered
            assert preview["generation_status"] == status
            assert "correct_answer" not in response.text
            assert "explanation" not in response.text
            assert "答案专有内容" not in response.text
        chat_id = await create_session(client)
        async with app.state.session_factory() as session, session.begin():
            message = ChatMessage(
                session_id=chat_id, role=ChatRole.ASSISTANT, content="用于备份验证的回答"
            )
            session.add(message)
            await session.flush()
            message_id = message.id
        excerpt = await client.post(
            "/api/workspace-documents/answer-excerpts",
            json={
                "request_id": str(uuid4()),
                "session_id": chat_id,
                "message_id": message_id,
                "expected_content": "用于备份验证的回答",
            },
        )
        assert excerpt.status_code == 201, excerpt.text
        nodes.extend(
            [
                {
                    "id": "excerpt",
                    "type": "answer_reference",
                    "excerpt": excerpt.json(),
                    "children": [{"text": ""}],
                },
                {
                    "id": "opaque-markdown",
                    "type": "markdown_opaque",
                    "raw": "<Widget data={42} />\r\n<!-- 保留 -->",
                    "children": [{"text": ""}],
                },
                {
                    "id": "future-node",
                    "type": "future_widget",
                    "data": {"future": [1, 2]},
                    "children": [{"text": "未来节点"}],
                },
            ]
        )
        doc = (
            await client.post(
                "/api/workspace-documents",
                json={
                    "request_id": "object-ref-doc",
                    "title": "引用稿",
                },
            )
        ).json()
        url = f"/api/workspace-documents/{doc['id']}"
        save = {"base_revision": 1, "title": doc["title"], "format_version": 1, "body": nodes}
        response = await client.put(url, json=save)
        assert response.status_code == 200, response.text

        assert response.json()["body"] == nodes
        bad = [{**nodes[0], "reference": {**nodes[0]["reference"], "correct_answer": 0}}]
        assert (
            await client.put(url, json={**save, "base_revision": 2, "body": bad})
        ).status_code == 422
        backup = await client.post(
            "/api/settings/data-directory/export", json={"include_secrets": False}
        )
        assert backup.status_code == 200, backup.text
        archive = tmp_path / "exports" / backup.json()["file_name"]
    async with running_app(tmp_path / "restored", import_archive=archive) as (_, client):
        restored = await client.get(url)
        assert restored.json()["body"] == nodes
        assert restored.json()["revision"] == 2
        source = await client.get(
            f"/api/workspace-documents/answer-excerpts/{excerpt.json()['id']}/source"
        )
        assert source.json()["message_id"] == message_id
        assert source.json()["available"] is True
        quiz_preview = await client.get(
            f"/api/workspace-documents/object-references/quiz/{quiz_id}"
        )
        assert quiz_preview.status_code == 200 and "答案专有内容" not in quiz_preview.text
    async with running_app(tmp_path) as (app, client):
        assert (await client.get(url)).json()["body"] == nodes
        async with app.state.session_factory() as session, session.begin():
            kp = await session.get(KnowledgePoint, kp_id)
            assert kp is not None
            kp.deleted_at = utcnow()
        assert (
            await client.get(f"/api/workspace-documents/object-references/knowledge_point/{kp_id}")
        ).status_code == 404
        assert (await client.get(url)).json()["body"] == nodes
        response = await client.put(url, json={**save, "base_revision": 2, "body": nodes[::-1]})
        assert response.status_code == 200, response.text


@pytest.mark.anyio
async def test_references_follow_record_course_shared_scope_and_lifecycle(tmp_path: Path) -> None:
    async with running_app(tmp_path) as (app, client):
        await seed_full_corpus(app.state.session_factory)
        await seed_ref(app.state.session_factory, COURSE_AGENT, ITEM_ML_PAPER)
        async with app.state.session_factory() as session, session.begin():
            kp = KnowledgePoint(
                record_id=REC_ML_PAPER,
                name="共享知识点",
                detail="只读内容",
                tags="[]",
                importance=3,
                generation_status="ACTIVE",
            )
            session.add(kp)
            await session.flush()
            identity = kp.id
        url = f"/api/workspace-documents/object-references/knowledge_point/{identity}"
        for params, visible in (
            ({"record_id": REC_ML_PAPER}, True),
            ({"record_id": REC_AGENT_NOTE}, False),
            ({"scope": "COURSE", "course_id": COURSE_AGENT}, True),
            ({"scope": "COURSE", "course_id": COURSE_DB}, False),
            ({}, False),
        ):
            chat = await create_session(client, **params)
            response = await client.get(url, params={"session_id": chat})
            assert response.status_code == (200 if visible else 404), response.text
            listing = await client.get(
                "/api/workspace-documents/object-references", params={"session_id": chat}
            )
            assert listing.status_code == 200, listing.text
            assert (identity in [ref["object_id"] for ref in listing.json()["items"]]) is visible
        async with app.state.session_factory() as session, session.begin():
            kp = await session.get(KnowledgePoint, identity)
            assert kp is not None
            kp.generation_status = "SUPERSEDED"
        assert (await client.get(url)).status_code == 404
