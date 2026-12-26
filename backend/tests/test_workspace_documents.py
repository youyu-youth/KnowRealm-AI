"""独立工作稿：公开 API、生产迁移 SQLite，保存与重启不依赖模型。"""

import asyncio
import json
from pathlib import Path
from uuid import uuid4

import pytest
from langchain_core.messages import ToolMessage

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
        local_list = (
            await client.get("/api/workspace-documents", params={"session_id": chat_id})
        ).json()
        assert [item["id"] for item in local_list["items"]] == [document["id"]]
        assert (await client.get(f"/api/workspace-documents/{document['id']}")).json()[
            "session_id"
        ] is None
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


@pytest.mark.anyio
async def test_document_management_history_links_and_backup(tmp_path: Path) -> None:
    from app.core.data_dir import ensure_data_dir
    from app.modules.data.archive import export_archive, restore_archive

    source = tmp_path / "source"
    async with running_app(source) as (_, client):
        first, second = await create_session(client), await create_session(client)
        document = (
            await client.post(
                "/api/workspace-documents",
                json={
                    "request_id": "management-source",
                    "title": "历史稿",
                    "session_id": first,
                },
            )
        ).json()
        url = f"/api/workspace-documents/{document['id']}"
        body = [
            {"id": "stable-node", "type": "p", "custom": {"v": 2}, "children": [{"text": "内容A"}]}
        ]
        saved = await client.put(
            url, json={"base_revision": 1, "title": "历史A", "body": body, "format_version": 1}
        )
        assert saved.status_code == 200, saved.text
        assert (
            await client.post(
                f"{url}/manage",
                json={"request_id": "keep-A", "action": "checkpoint", "base_revision": 2},
            )
        ).status_code == 200
        body[0]["children"] = [{"text": "内容B"}]
        assert (
            await client.put(
                url, json={"base_revision": 2, "title": "历史B", "body": body, "format_version": 1}
            )
        ).status_code == 200
        restored = await client.post(
            f"{url}/manage",
            json={
                "request_id": "restore-A",
                "action": "restore_revision",
                "base_revision": 3,
                "revision": 2,
            },
        )
        assert restored.status_code == 200 and restored.json()["revision"] == 4, restored.text
        assert (await client.get(url)).json()["body"][0]["children"][0]["text"] == "内容A"
        assert (await client.get(f"{url}/revisions/3")).json()["body"][0]["children"][0][
            "text"
        ] == "内容B"
        assert (await client.get(f"{url}/revisions/99")).json()[
            "code"
        ] == "WORKSPACE_DOCUMENT_REVISION_NOT_FOUND"
        history = (await client.get(f"{url}/history")).json()
        assert [v["revision"] for v in history] == [4, 3, 2, 1]
        linked = await client.post(
            f"{url}/manage",
            json={
                "request_id": "link-B",
                "action": "link",
                "base_revision": 4,
                "session_id": second,
            },
        )
        assert linked.json()["revision"] == 5
        reopened = await client.post(
            f"{url}/manage",
            json={
                "request_id": "link-B-again",
                "action": "link",
                "base_revision": 5,
                "session_id": second,
            },
        )
        assert reopened.json()["revision"] == 5
        for sid in (first, second):
            assert (
                await client.get("/api/workspace-documents", params={"session_id": sid})
            ).json()["total"] == 1
        assert (
            await client.post(
                f"{url}/manage",
                json={
                    "request_id": "unlink-A",
                    "action": "unlink",
                    "base_revision": 5,
                    "session_id": first,
                },
            )
        ).status_code == 200
        assert (await client.get("/api/workspace-documents", params={"session_id": first})).json()[
            "total"
        ] == 0
        assert (await client.delete(f"/api/chat-sessions/{first}")).status_code == 204
        assert (await client.get(url)).status_code == 200
        copying = {
            "request_id": "stable-copy",
            "action": "copy",
            "base_revision": 6,
            "title": "明确副本",
        }
        copies = await asyncio.gather(
            *(client.post(f"{url}/manage", json=copying) for _ in range(2))
        )
        assert all(r.status_code == 200 for r in copies), [r.text for r in copies]
        assert copies[0].json() == copies[1].json()
        copy_id = copies[0].json()["document_id"]
        assert copy_id != document["id"]
        assert (await client.get(f"/api/workspace-documents/{copy_id}")).json()["body"] == (
            await client.get(url)
        ).json()["body"]
        assert (
            await client.post(f"{url}/manage", json={**copying, "title": "参数变化"})
        ).status_code == 409
        deleted = await client.post(
            f"{url}/manage",
            json={"request_id": "delete-doc", "action": "delete", "base_revision": 6},
        )
        assert deleted.json()["revision"] == 7
        assert (await client.get(url)).status_code == 404
        assert (
            await client.get(
                "/api/workspace-documents", params={"scope": "DELETED", "query": "历史"}
            )
        ).json()["total"] == 1
        assert (
            await client.post(
                f"{url}/manage",
                json={"request_id": "stale-restore", "action": "restore", "base_revision": 6},
            )
        ).status_code == 409
        assert (
            await client.post(
                f"{url}/manage",
                json={"request_id": "restore-doc", "action": "restore", "base_revision": 7},
            )
        ).json()["revision"] == 8
        assert (
            await client.get("/api/workspace-documents", params={"scope": "ALL", "query": "明确%"})
        ).json()["total"] == 0
        archive = source / "exports" / await export_archive(source, include_secrets=False)
    target = tmp_path / "restored"
    ensure_data_dir(target)
    await restore_archive(target, archive)
    async with running_app(target) as (_, client):
        assert (await client.get(url)).json()["revision"] == 8
        assert len((await client.get(f"{url}/history")).json()) == 8
        assert (await client.get("/api/workspace-documents", params={"session_id": second})).json()[
            "total"
        ] == 1


@pytest.mark.anyio
@pytest.mark.parametrize("agent_id", ["general", "knowledge"])
async def test_document_explicit_revision_selection_and_missing(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, agent_id: str
) -> None:
    args: dict[str, object] = {"revision": 2}
    missing: dict[str, object] = {"revision": 99}
    async with recovery_app(
        tmp_path,
        monkeypatch,
        replies=[
            ToolCallReply("read_workspace_document", args),
            ["拒绝未提供的材料"],
            ToolCallReply("read_workspace_document", args),
            ["已读取指定选区"],
            ToolCallReply("read_workspace_document", missing),
            ["修订不可用"],
            ToolCallReply(
                "list_workspace_documents", {"scope": "ALL", "query": "明确历史目标"}, "named-list"
            ),
            ToolCallReply("list_workspace_document_history", args, "named-history"),
            ToolCallReply("read_workspace_document", args, "named-read"),
            ["按明确标题读取历史"],
        ],
    ) as (_, client, captured):
        doc = (
            await client.post(
                "/api/workspace-documents",
                json={"request_id": "read-source", "title": "明确历史目标"},
            )
        ).json()
        args["document_id"] = missing["document_id"] = doc["id"]
        url = f"/api/workspace-documents/{doc['id']}"
        body = [
            {"id": "A", "type": "p", "children": [{"text": "禁止外发的未选内容"}]},
            {"id": "B", "type": "p", "children": [{"text": "选区历史A正文"}]},
        ]
        assert (
            await client.put(
                url,
                json={"base_revision": 1, "title": doc["title"], "body": body, "format_version": 1},
            )
        ).status_code == 200
        assert (
            await client.post(
                f"{url}/manage",
                json={"request_id": "read-keep", "action": "checkpoint", "base_revision": 2},
            )
        ).status_code == 200
        assert (
            await client.put(
                url,
                json={
                    "base_revision": 2,
                    "title": doc["title"],
                    "body": [{"id": "C", "type": "p", "children": [{"text": "当前稿B不可偷换"}]}],
                    "format_version": 1,
                },
            )
        ).status_code == 200
        sid = await create_session(client, agent_id=agent_id)
        denied = await submit(client, sid, "解释未提供的材料", request_id="read-denied")
        assert (await wait_terminal(client, denied.json()["id"]))["status"] == "COMPLETED"
        output = [m for m in captured[-1] if isinstance(m, ToolMessage)][-1]
        assert json.loads(output.text)["error"] == "CONTEXT_SOURCE_UNAVAILABLE"
        accepted = await client.post(
            f"/api/chat-sessions/{sid}/turns",
            json={
                "request_id": "read-selection",
                "content": "读取已提供的选区",
                "bound_input": {
                    "documents": [
                        {
                            "document_id": doc["id"],
                            "revision": 2,
                            "node_ids": ["B"],
                            "start": 2,
                            "end": 7,
                        }
                    ]
                },
            },
        )
        assert accepted.status_code == 202, accepted.text
        done = await wait_terminal(client, accepted.json()["id"])
        assert done["status"] == "COMPLETED", done
        frozen = done["bound_input"]["documents"][0]
        assert frozen["content"] == "历史A正文" and frozen["revision"] == 2
        for messages in captured[2:4]:
            text = "\n".join(m.text for m in messages)
            assert (
                "历史A正文" in text
                and "禁止外发的未选内容" not in text
                and "当前稿B不可偷换" not in text
            )
        absent = await submit(client, sid, f"读取 {doc['id']} 修订99", request_id="read-missing")
        assert (await wait_terminal(client, absent.json()["id"]))["status"] == "COMPLETED"
        output = [m for m in captured[-1] if isinstance(m, ToolMessage)][-1]
        assert json.loads(output.text)["error"] == "WORKSPACE_DOCUMENT_REVISION_NOT_FOUND"
        named = await submit(
            client, sid, "查询明确历史目标的历史并读取修订2", request_id="read-by-title"
        )
        assert (await wait_terminal(client, named.json()["id"]))["status"] == "COMPLETED"
        output = [m for m in captured[-1] if isinstance(m, ToolMessage)][-1]
        assert json.loads(output.text).get("revision") == 2, output.text
        assert "禁止外发的未选内容" in json.loads(output.text)["content"]


@pytest.mark.anyio
@pytest.mark.parametrize("mode", ["REQUEST_APPROVAL", "AUTO_APPROVE", "FULL_ACCESS"])
async def test_document_agent_management_preserves_approval_and_conflict(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, mode: str
) -> None:
    args: dict[str, object] = {"request_id": "managed-delete", "base_revision": 1}
    async with recovery_app(
        tmp_path,
        monkeypatch,
        replies=[ToolCallReply("delete_workspace_document", args), ["删除结果"]],
    ) as (_, client, _):
        doc = (
            await client.post(
                "/api/workspace-documents",
                json={"request_id": "managed-source", "title": "受控目标"},
            )
        ).json()
        args["document_id"] = doc["id"]
        assert (await client.put("/api/agent/auth-mode", json={"to_mode": mode})).status_code == 200
        sid = await create_session(client)
        turn = await submit(client, sid, f"删除工作稿 {doc['id']}", request_id="managed-turn")
        assert (await wait_terminal(client, turn.json()["id"]))["status"] == "COMPLETED"
        url = f"/api/workspace-documents/{doc['id']}"
        if mode != "FULL_ACCESS":
            proposal = (await client.get("/api/proposals", params={"session_id": sid})).json()[0]
            assert proposal["status"] == "PENDING"
            assert (await client.get(url)).status_code == 200
            assert (
                await client.put(
                    url,
                    json={
                        "base_revision": 1,
                        "title": "后来手改",
                        "body": doc["body"],
                        "format_version": 1,
                    },
                )
            ).status_code == 200
            refused = await client.post(f"/api/proposals/{proposal['id']}/confirm", json={})
            assert refused.status_code == 422, refused.text
            assert refused.json()["params"]["errorCode"] == "WORKSPACE_DOCUMENT_REVISION_CONFLICT"
            assert (await client.get(url)).json()["title"] == "后来手改"
        else:
            assert (await client.get(url)).status_code == 404
            operations = (
                await client.get("/api/agent/operations", params={"session_id": sid})
            ).json()
            assert operations[0]["result"]["deleted"] is True


@pytest.mark.anyio
@pytest.mark.parametrize("action", ["copy", "restore", "restore_revision"])
async def test_agent_copy_restore_and_history_use_shared_management(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, action: str
) -> None:
    tool = {
        "copy": "copy_workspace_document",
        "restore": "restore_workspace_document",
        "restore_revision": "restore_workspace_document_revision",
    }[action]
    args: dict[str, object] = {"request_id": "managed-action", "base_revision": 1}
    async with recovery_app(
        tmp_path, monkeypatch, replies=[ToolCallReply(tool, args), ["管理结果"]]
    ) as (_, client, _):
        doc = (
            await client.post(
                "/api/workspace-documents",
                json={"request_id": "action-source", "title": "管理工作稿"},
            )
        ).json()
        args["document_id"] = doc["id"]
        url = f"/api/workspace-documents/{doc['id']}"
        if action == "restore":
            assert (
                await client.post(
                    url + "/manage",
                    json={"request_id": "before-restore", "base_revision": 1, "action": "delete"},
                )
            ).status_code == 200
            args["base_revision"] = 2
        if action == "restore_revision":
            assert (
                await client.put(
                    url,
                    json={
                        "base_revision": 1,
                        "title": "后来的稿",
                        "format_version": 1,
                        "body": doc["body"],
                    },
                )
            ).status_code == 200
            args.update(base_revision=2, revision=1)
        assert (
            await client.put("/api/agent/auth-mode", json={"to_mode": "AUTO_APPROVE"})
        ).status_code == 200
        sid = await create_session(client)
        turn = await submit(client, sid, f"明确管理 {doc['id']}", request_id="management-auto")
        assert (await wait_terminal(client, turn.json()["id"]))["status"] == "COMPLETED"
        proposals = (await client.get("/api/proposals", params={"session_id": sid})).json()
        if action == "restore_revision":
            assert proposals[0]["status"] == "PENDING"
            result = await client.post(f"/api/proposals/{proposals[0]['id']}/confirm", json={})
            assert result.status_code == 200, result.text
            assert (await client.get(url)).json()["title"] == doc["title"]
        else:
            assert proposals == []
            operations = (
                await client.get("/api/agent/operations", params={"session_id": sid})
            ).json()
            result = operations[0]["result"]
            actual = (await client.get(f"/api/workspace-documents/{result['document_id']}")).json()
            assert actual["title"] == doc["title"]
            assert (actual["id"] != doc["id"]) == (action == "copy")


@pytest.mark.anyio
async def test_document_snapshots_keep_unavailable_sources_but_enforce_exclusion_and_budget(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    args: dict[str, object] = {"revision": 2}
    async with recovery_app(
        tmp_path,
        monkeypatch,
        replies=[ToolCallReply("read_workspace_document", args), ["已解释"], ["下一轮"]],
    ) as (_, client, inputs):
        doc = (
            await client.post(
                "/api/workspace-documents", json={"request_id": "scope-doc", "title": "已存摘录"}
            )
        ).json()
        args["document_id"] = doc["id"]
        url = f"/api/workspace-documents/{doc['id']}"
        body = [
            {
                "id": "excerpt",
                "type": "p",
                "source_id": f"record:{uuid4()}",
                "children": [{"text": "已存合法摘录保留"}],
            }
        ]
        assert (
            await client.put(
                url,
                json={"base_revision": 1, "title": doc["title"], "format_version": 1, "body": body},
            )
        ).status_code == 200
        sid = await create_session(client, agent_id="knowledge")
        bound = {"documents": [{"document_id": doc["id"], "revision": 2}]}
        accepted = await client.post(
            f"/api/chat-sessions/{sid}/turns",
            json={"request_id": "excerpt-turn", "content": "解释摘录", "bound_input": bound},
        )
        assert accepted.status_code == 202, accepted.text
        assert (await wait_terminal(client, accepted.json()["id"]))["status"] == "COMPLETED"
        assert "已存合法摘录保留" in inputs[-1][0].text
        context_url = f"/api/chat-sessions/{sid}/context"
        state = (await client.get(context_url)).json()
        excluded = await client.post(
            context_url + "/rules",
            json={
                "expected_version": state["version"],
                "action": "EXCLUDE_SOURCE",
                "source_id": f"document:{doc['id']}",
                "source_version": "2",
            },
        )
        assert excluded.status_code == 200, excluded.text
        rejected = await client.post(
            f"/api/chat-sessions/{sid}/turns",
            json={"request_id": "excluded-turn", "content": "不能绕过排除", "bound_input": bound},
        )
        assert rejected.status_code == 409 and rejected.json()["code"] == "CONTEXT_SOURCE_EXCLUDED"
        copy = await client.post(
            url + "/manage",
            json={
                "request_id": "excluded-copy",
                "action": "copy",
                "base_revision": 2,
            },
        )
        assert copy.status_code == 200
        copied = await client.post(
            f"/api/chat-sessions/{sid}/turns",
            json={
                "request_id": "excluded-copy-turn",
                "content": "不能用副本绕过排除",
                "bound_input": {
                    "documents": [{"document_id": copy.json()["document_id"], "revision": 1}]
                },
            },
        )
        assert copied.status_code == 409 and copied.json()["code"] == "CONTEXT_SOURCE_EXCLUDED"
        old = await client.post(
            context_url + "/sources/read",
            json={"source_id": f"bound:{accepted.json()['id']}", "max_chars": 800},
        )
        assert old.status_code == 409 and old.json()["code"] == "CONTEXT_SOURCE_EXCLUDED"
        # 新会话显式提供大稿，全文进入实际输入预算，不能只计工具返回的短预览。
        body[0]["children"] = [{"text": "正文约束" * 30000}]
        assert (
            await client.put(
                url,
                json={"base_revision": 2, "title": doc["title"], "format_version": 1, "body": body},
            )
        ).status_code == 200
        second = await create_session(client)
        big = {"documents": [{"document_id": doc["id"], "revision": 3}]}
        preview = await client.post(
            f"/api/chat-sessions/{second}/context/estimates",
            json={"content": "解释大稿", "bound_input": big},
        )
        assert preview.json()["next_error_code"] == "MODEL_INPUT_BUDGET_EXCEEDED", preview.text
        blocked = await client.post(
            f"/api/chat-sessions/{second}/turns",
            json={"request_id": "large-document", "content": "解释大稿", "bound_input": big},
        )
        assert blocked.status_code == 202, blocked.text
        done = await wait_terminal(client, blocked.json()["id"])
        assert done["error_code"] == "MODEL_INPUT_BUDGET_EXCEEDED", done
        assert len(inputs) == 2


@pytest.mark.anyio
async def test_v64_documents_upgrade_without_rewriting_content(tmp_path: Path) -> None:
    from sqlite3 import connect

    from tests.test_archive import build_partial_db

    db_path = tmp_path / "knowrealm.db"
    build_partial_db(db_path, upto=64)
    identity = str(uuid4())
    body = [
        {
            "id": "legacy-node",
            "type": "future",
            "custom": {"v": 4},
            "children": [{"text": "旧稿保留"}],
        }
    ]
    with connect(db_path) as db:
        assert db.execute("PRAGMA user_version").fetchone() == (64,)
        assert not db.execute(
            "SELECT name FROM sqlite_master WHERE name='workspace_document_history'"
        ).fetchall()
        db.execute(
            "INSERT INTO workspace_documents "
            "(id, request_id, request_json, title, body_json, format_version, revision, "
            "created_at, updated_at) VALUES "
            "(?, 'legacy-v64', '{}', '升级前工作稿', ?, 1, 8, "
            "'2026-11-04T00:00:00.000000Z', '2026-11-04T00:00:00.000000Z')",
            (identity, json.dumps(body, ensure_ascii=False)),
        )
    async with running_app(tmp_path) as (_, client):
        url = f"/api/workspace-documents/{identity}"
        actual = (await client.get(url)).json()
        assert actual["body"] == body and actual["revision"] == 8
        assert (await client.get(url + "/history")).json() == []
        kept = await client.post(
            url + "/manage",
            json={"request_id": "keep-legacy", "action": "checkpoint", "base_revision": 8},
        )
        assert kept.status_code == 200
        assert (await client.get(url + "/revisions/8")).json()["body"] == body


@pytest.mark.anyio
async def test_document_concurrent_save_delete_and_restore_are_conditioned(tmp_path: Path) -> None:
    async with running_app(tmp_path) as (_, client):
        document = (
            await client.post(
                "/api/workspace-documents",
                json={
                    "request_id": "race-source",
                    "title": "并发稿",
                },
            )
        ).json()
        url = f"/api/workspace-documents/{document['id']}"
        saving, deleting = await asyncio.gather(
            client.put(
                url,
                json={
                    "base_revision": 1,
                    "title": "并发编辑",
                    "body": document["body"],
                    "format_version": 1,
                },
            ),
            client.post(
                url + "/manage",
                json={"request_id": "race-delete", "base_revision": 1, "action": "delete"},
            ),
        )
        assert sorted([saving.status_code, deleting.status_code]) in ([200, 404], [200, 409])
        if saving.status_code == 200:
            assert (
                await client.post(
                    url + "/manage",
                    json={"request_id": "race-delete-new", "base_revision": 2, "action": "delete"},
                )
            ).status_code == 200
            base = 3
        else:
            base = 2
        restores = await asyncio.gather(
            *(
                client.post(
                    url + "/manage",
                    json={
                        "request_id": f"race-restore-{index}",
                        "base_revision": base,
                        "action": "restore",
                    },
                )
                for index in range(2)
            )
        )
        assert sorted(result.status_code for result in restores) == [200, 409]
        current = (await client.get(url)).json()
        assert current["revision"] == base + 1
        assert current["title"] == ("并发编辑" if saving.status_code == 200 else "并发稿")


@pytest.mark.anyio
async def test_document_child_selection_keeps_parent_source_exclusions(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    async with recovery_app(tmp_path, monkeypatch) as (_, client, _):
        origin = (
            await client.post(
                "/api/workspace-documents",
                json={
                    "request_id": "ancestor-origin",
                    "title": "被排除的原稿",
                },
            )
        ).json()
        document = (
            await client.post(
                "/api/workspace-documents",
                json={
                    "request_id": "ancestor-source",
                    "title": "有来源的选区",
                },
            )
        ).json()
        url = f"/api/workspace-documents/{document['id']}"
        body = [
            {
                "id": "parent",
                "type": "blockquote",
                "source_id": f"document:{origin['id']}",
                "children": [
                    {"id": "child", "type": "p", "children": [{"text": "子节点也继承来源"}]},
                ],
            }
        ]
        assert (
            await client.put(
                url,
                json={
                    "base_revision": 1,
                    "title": document["title"],
                    "body": body,
                    "format_version": 1,
                },
            )
        ).status_code == 200
        sid = await create_session(client)
        context_url = f"/api/chat-sessions/{sid}/context"
        state = (await client.get(context_url)).json()
        excluded = await client.post(
            context_url + "/rules",
            json={
                "expected_version": state["version"],
                "action": "EXCLUDE_SOURCE",
                "source_id": f"document:{origin['id']}",
                "source_version": "1",
            },
        )
        assert excluded.status_code == 200
        bound = {
            "documents": [{"document_id": document["id"], "revision": 2, "node_ids": ["child"]}]
        }
        preview = await client.post(
            context_url + "/estimates",
            json={"content": "读取子节点", "bound_input": bound},
        )
        assert (
            preview.status_code == 200
            and preview.json()["next_error_code"] == "CONTEXT_SOURCE_EXCLUDED"
        )
        read = await client.post(
            f"/api/chat-sessions/{sid}/turns",
            json={
                "request_id": "excluded-child-turn",
                "content": "读取子节点",
                "bound_input": bound,
            },
        )
        assert read.status_code == 409 and read.json()["code"] == "CONTEXT_SOURCE_EXCLUDED"
