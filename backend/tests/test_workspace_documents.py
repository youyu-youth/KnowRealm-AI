"""独立工作稿：公开 API、生产迁移 SQLite，保存与重启不依赖模型。"""

from pathlib import Path
from uuid import uuid4

import pytest

from tests.test_archive import running_app
from tests.test_chat_turns import ToolCallReply, create_session, submit, wait_terminal
from tests.test_chat_turns_recovery import recovery_app


@pytest.fixture(scope="module")
def anyio_backend() -> str:
    return "asyncio"


@pytest.mark.anyio
async def test_create_save_conflict_and_restart(tmp_path: Path) -> None:
    async with running_app(tmp_path) as (_, client):
        args = {"request_id": "document-request-1", "title": "中文笔记"}
        created = await client.post("/api/workspace-documents", json=args)
        assert created.status_code == 201
        doc = created.json()
        assert doc["revision"] == 1
        assert doc["course_id"] is None and doc["session_id"] is None
        assert (await client.post("/api/workspace-documents", json=args)).json() == doc
        collision = await client.post("/api/workspace-documents", json={**args, "title": "另一稿"})
        assert collision.status_code == 409
        url = f"/api/workspace-documents/{doc['id']}"
        body = [
            {
                "id": "future-node",
                "type": "future-widget",
                "custom": {"v": 3},
                "children": [{"text": "保留未知节点", "futureMark": True}],
            }
        ]
        saved = await client.put(
            url, json={"base_revision": 1, "title": "新标题", "format_version": 1, "body": body}
        )
        assert saved.status_code == 200
        assert saved.json()["revision"] == 2
        assert saved.json()["body"] == body
        old = await client.put(
            url,
            json={"base_revision": 1, "title": "旧窗口", "format_version": 1, "body": doc["body"]},
        )
        assert old.status_code == 409
        assert (await client.get(url)).json() == saved.json()
        state = await client.get("/api/settings/data-directory/library-state")
        assert state.status_code == 200 and state.json()["empty_library"] is False
    async with running_app(tmp_path) as (_, client):
        assert (await client.get(url)).json() == saved.json()


@pytest.mark.anyio
@pytest.mark.parametrize("mode", ["REQUEST_APPROVAL", "AUTO_APPROVE", "FULL_ACCESS"])
async def test_agent_creation_uses_controlled_entry(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, mode: str
) -> None:
    args = {"request_id": "agent-doc-stable", "title": "Agent 工作稿"}
    async with recovery_app(
        tmp_path,
        monkeypatch,
        replies=[
            ToolCallReply("create_workspace_document", args),
            ["已提交创建结果"],
            ToolCallReply("create_workspace_document", args),
            ["复用原稿"],
        ],
    ) as (_, client, _captured):
        assert (await client.put("/api/agent/auth-mode", json={"to_mode": mode})).status_code == 200
        chat_id = await create_session(client)
        turn = await submit(client, chat_id, "新建空白工作稿", request_id="create-doc-1")
        assert (await wait_terminal(client, turn.json()["id"]))["status"] == "COMPLETED"
        proposals = (await client.get("/api/proposals", params={"session_id": chat_id})).json()
        if mode == "REQUEST_APPROVAL":
            proposal = next(p for p in proposals if p["proposal_type"] == "OP_DOCUMENT_CREATE")
            assert proposal["status"] == "PENDING"
            state = (await client.get("/api/settings/data-directory/library-state")).json()
            assert state["empty_library"] is True
            confirmed = await client.post(f"/api/proposals/{proposal['id']}/confirm", json={})
            assert confirmed.status_code == 200
            result = confirmed.json()["result"]
        else:
            assert not proposals
            operations = (
                await client.get("/api/agent/operations", params={"session_id": chat_id})
            ).json()
            result = next(
                op["result"] for op in operations if op["action"] == "create_workspace_document"
            )
        assert result["revision"] == 1
        document = (await client.get(f"/api/workspace-documents/{result['document_id']}")).json()
        assert document["title"] == args["title"] and document["session_id"] is None
        catalog = (await client.get(f"/api/chat-sessions/{chat_id}/workbench")).json()
        assert [item["id"] for item in catalog["items"] if item["kind"] == "document"] == [
            document["id"]
        ]
        other_chat = await create_session(client)
        other_catalog = (await client.get(f"/api/chat-sessions/{other_chat}/workbench")).json()
        assert not any(item["kind"] == "document" for item in other_catalog["items"])
        # 页面与 Agent 的请求身份共享同一原子创建入口。
        assert (await client.post("/api/workspace-documents", json=args)).json()["id"] == document[
            "id"
        ]
        again = await submit(client, chat_id, "重试相同创建", request_id="create-doc-2")
        assert (await wait_terminal(client, again.json()["id"]))["status"] == "COMPLETED"
        if mode == "REQUEST_APPROVAL":
            pending = (await client.get("/api/proposals", params={"session_id": chat_id})).json()
            proposal = next(p for p in pending if p["status"] == "PENDING")
            repeated = await client.post(f"/api/proposals/{proposal['id']}/confirm", json={})
            assert repeated.json()["result"]["document_id"] == document["id"]
        catalog = (await client.get(f"/api/chat-sessions/{chat_id}/workbench")).json()
        assert [item["id"] for item in catalog["items"] if item["kind"] == "document"] == [
            document["id"]
        ]


@pytest.mark.anyio
async def test_knowledge_cannot_create_document(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    async with recovery_app(
        tmp_path,
        monkeypatch,
        replies=[
            ToolCallReply(
                "create_workspace_document", {"request_id": "forbidden", "title": "拒绝创建"}
            ),
            ["无法创建"],
        ],
    ) as (_, client, _captured):
        chat_id = await create_session(client, agent_id="knowledge")
        turn = await submit(client, chat_id, "创建工作稿", request_id="knowledge-doc")
        assert (await wait_terminal(client, turn.json()["id"]))["status"] == "COMPLETED"
        assert (await client.get("/api/proposals", params={"session_id": chat_id})).json() == []
        assert (await client.get("/api/settings/data-directory/library-state")).json()[
            "empty_library"
        ]


@pytest.mark.anyio
async def test_document_boundary_and_association_lifecycle(tmp_path: Path) -> None:
    async with running_app(tmp_path) as (_, client):
        args = {"request_id": "linked", "title": "关联稿"}
        for field in ("course_id", "session_id"):
            invalid = await client.post(
                "/api/workspace-documents", json={**args, field: str(uuid4())}
            )
            assert invalid.status_code == 404
        chat_id = await create_session(client)
        created = await client.post(
            "/api/workspace-documents", json={**args, "session_id": chat_id}
        )
        doc = created.json()
        catalog = (await client.get(f"/api/chat-sessions/{chat_id}/workbench")).json()
        assert any(
            item["kind"] == "document" and item["id"] == doc["id"] for item in catalog["items"]
        )
        assert (await client.delete(f"/api/chat-sessions/{chat_id}")).status_code == 204
        url = f"/api/workspace-documents/{doc['id']}"
        assert (await client.get(url)).status_code == 200
        invalid_body = await client.put(
            url,
            json={
                "base_revision": 1,
                "title": "错误正文",
                "format_version": 1,
                "body": [{"type": "p", "children": [{"text": "没有身份"}]}],
            },
        )
        assert invalid_body.status_code == 422
        assert (await client.get(url)).json()["revision"] == 1
        denied = await client.put(
            url,
            headers={"X-KnowRealm-Token": "invalid"},
            json={"base_revision": 1, "title": "越权", "format_version": 1, "body": doc["body"]},
        )
        assert denied.status_code == 403


@pytest.mark.anyio
async def test_document_only_archive_roundtrip_and_refuse_overwrite(tmp_path: Path) -> None:
    from app.modules.data.archive import ImportArchiveError, export_archive, restore_archive

    source = tmp_path / "source"
    async with running_app(source) as (_, client):
        doc = (
            await client.post(
                "/api/workspace-documents", json={"request_id": "archive-doc", "title": "只有文稿"}
            )
        ).json()
        doc = (
            await client.put(
                f"/api/workspace-documents/{doc['id']}",
                json={
                    "base_revision": 1,
                    "title": doc["title"],
                    "format_version": 1,
                    "body": [
                        {
                            "id": "backup-node",
                            "type": "future-widget",
                            "metadata": {"v": 2},
                            "children": [{"text": "备份中的正文"}],
                        }
                    ],
                },
            )
        ).json()
        archive = source / "exports" / await export_archive(source, include_secrets=False)
    target = tmp_path / "restored"
    from app.core.data_dir import ensure_data_dir

    ensure_data_dir(target)
    await restore_archive(target, archive)
    async with running_app(target) as (_, client):
        assert (await client.get(f"/api/workspace-documents/{doc['id']}")).json() == doc
    with pytest.raises(ImportArchiveError, match="IMPORT_ARCHIVE_TARGET_NOT_EMPTY"):
        await restore_archive(source, archive)
