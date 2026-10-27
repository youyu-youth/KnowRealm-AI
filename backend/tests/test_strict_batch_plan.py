"""新建批量稿的公开保存、修订批准与真实迁移 SQLite 往返。"""

import asyncio
import json
from pathlib import Path

import pytest
from sqlalchemy import text

from app.modules.agent.runs.worker import advance_run
from tests.test_agent_batch_run import item_id, seed_item
from tests.test_plan_editing import plan_app


@pytest.fixture
def anyio_backend() -> str:
    return "asyncio"


@pytest.mark.anyio
async def test_new_batch_draft_binds_saved_revision_and_replays_once(tmp_path: Path) -> None:
    async with plan_app(tmp_path) as (client, _factory):
        created = await client.post(
            "/api/proposals",
            json={
                "proposal_type": "OP_BATCH",
                "payload": {
                    "intent": "NEW",
                    "items": [
                        {
                            "action": "create_course",
                            "name": "Redis",
                            "learning_context": "INTEREST",
                            "depth": "BEGINNER",
                        }
                    ],
                },
            },
        )
        assert created.status_code == 201, created.text
        proposal_id = created.json()["id"]
        path = f"/api/proposals/{proposal_id}/batch-draft"
        response = await client.get(path)
        assert response.status_code == 200, response.text
        draft = response.json()
        assert draft["revision"] == 1
        items = [
            {key: value for key, value in item.items() if value is not None}
            for item in draft["payload"]["items"]
        ]
        items[0]["name"] = "Redis 实践"
        saved = await client.put(path, json={"base_revision": 1, "items": items})
        assert saved.status_code == 200, saved.text
        assert saved.json()["id"] == draft["id"]
        assert saved.json()["revision"] == 2
        assert (
            await client.put(path, json={"base_revision": 1, "items": items})
        ).status_code == 409
        assert (await client.post(f"/api/proposals/{proposal_id}/confirm")).status_code == 409
        stale = await client.post(
            f"/api/proposals/{proposal_id}/confirm",
            json={"draft_id": draft["id"], "draft_revision": 1},
        )
        assert stale.status_code == 409
        approval = {"draft_id": draft["id"], "draft_revision": 2}
        applied = await client.post(f"/api/proposals/{proposal_id}/confirm", json=approval)
        assert applied.status_code == 200, applied.text
        repeated = await client.post(f"/api/proposals/{proposal_id}/confirm", json=approval)
        assert repeated.status_code == 200, repeated.text
        assert repeated.json()["result"] == applied.json()["result"]
        assert applied.json()["payload"]["items"][0]["name"] == "Redis 实践"
    async with plan_app(tmp_path) as (client, _factory):
        restored = await client.get(path)
        assert restored.status_code == 200
        assert restored.json()["approved_revision"] == 2
        assert restored.json()["payload"]["items"][0]["name"] == "Redis 实践"


@pytest.mark.anyio
async def test_saved_target_change_and_stale_snapshot_require_new_revision(tmp_path: Path) -> None:
    async with plan_app(tmp_path) as (client, factory):
        await seed_item(factory, 1)
        await seed_item(factory, 2)
        created = await client.post(
            "/api/proposals",
            json={
                "proposal_type": "OP_BATCH",
                "payload": {
                    "intent": "NEW",
                    "items": [
                        {
                            "action": "update_library_item",
                            "item_id": item_id(1),
                            "title": "Redis 笔记",
                        }
                    ],
                },
            },
        )
        assert created.status_code == 201, created.text
        proposal_id = created.json()["id"]
        path = f"/api/proposals/{proposal_id}/batch-draft"
        draft = (await client.get(path)).json()
        items = [{"action": "update_library_item", "item_id": item_id(2), "title": "Redis 实践"}]
        saved = await client.put(path, json={"base_revision": 1, "items": items})
        assert saved.status_code == 200, saved.text
        async with factory() as session, session.begin():
            await session.execute(
                text("UPDATE library_items SET title = '其他窗口修改' WHERE id = :id"),
                {"id": item_id(2)},
            )
        approval = {"draft_id": draft["id"], "draft_revision": 2}
        stale = await client.post(f"/api/proposals/{proposal_id}/confirm", json=approval)
        assert stale.status_code == 422, stale.text
        failed = (await client.get(path)).json()
        assert failed["error_code"] == "OPERATION_SNAPSHOT_STALE"
        assert failed["approved_revision"] is None
        async with factory() as session:
            assert await session.scalar(text("SELECT COUNT(*) FROM agent_runs")) == 0
            assert await session.scalar(text("SELECT COUNT(*) FROM agent_operations")) == 0
        refreshed = await client.put(path, json={"base_revision": 2, "items": items})
        assert refreshed.status_code == 200, refreshed.text
        assert refreshed.json()["snapshot"]["items"][0]["state"]["title"] == "其他窗口修改"
        assert (
            await client.post(f"/api/proposals/{proposal_id}/confirm", json=approval)
        ).status_code == 409
        approval["draft_revision"] = 3
        applied = await client.post(f"/api/proposals/{proposal_id}/confirm", json=approval)
        assert applied.status_code == 200, applied.text
        assert await advance_run(factory, applied.json()["result"]["run_id"]) == "COMPLETED"
        async with factory() as session:
            assert (
                await session.scalar(
                    text("SELECT title FROM library_items WHERE id = :id"), {"id": item_id(1)}
                )
                == "条目1"
            )
            assert (
                await session.scalar(
                    text("SELECT title FROM library_items WHERE id = :id"), {"id": item_id(2)}
                )
                == "Redis 实践"
            )


@pytest.mark.anyio
async def test_save_and_confirmation_serialize_without_expanding_approval(tmp_path: Path) -> None:
    async with plan_app(tmp_path) as (client, factory):
        original = {
            "action": "create_course",
            "name": "Redis",
            "learning_context": "INTEREST",
            "depth": "BEGINNER",
        }
        created = await client.post(
            "/api/proposals",
            json={"proposal_type": "OP_BATCH", "payload": {"intent": "NEW", "items": [original]}},
        )
        assert created.status_code == 201, created.text
        proposal_id = created.json()["id"]
        path = f"/api/proposals/{proposal_id}/batch-draft"
        draft = (await client.get(path)).json()
        approval = {"draft_id": draft["id"], "draft_revision": 1}
        saved, confirmed = await asyncio.gather(
            client.put(
                path, json={"base_revision": 1, "items": [{**original, "name": "另一修订"}]}
            ),
            client.post(f"/api/proposals/{proposal_id}/confirm", json=approval),
        )
        assert sorted([saved.status_code, confirmed.status_code]) == [200, 409]
        async with factory() as session:
            payloads = list(
                (await session.scalars(text("SELECT payload_json FROM agent_operations"))).all()
            )
        if confirmed.status_code == 200:
            assert len(payloads) == 1
            assert json.loads(payloads[0])["name"] == "Redis"
            repeated = await client.post(f"/api/proposals/{proposal_id}/confirm", json=approval)
            assert repeated.status_code == 200
            assert repeated.json()["result"] == confirmed.json()["result"]
        else:
            assert not payloads
            assert (await client.get(path)).json()["revision"] == 2


@pytest.mark.anyio
@pytest.mark.parametrize(
    "invalid",
    [
        {"title": "动作无关参数"},
        {"course_id": {"step": 0, "field": "name"}},
        {"arbitrary": "未知参数"},
        {"description": None},
    ],
)
async def test_new_plan_rejects_unrelated_fields_and_invalid_output(
    tmp_path: Path, invalid: dict[str, object]
) -> None:
    async with plan_app(tmp_path) as (client, _factory):
        course = {
            "action": "create_course",
            "name": "Redis",
            "learning_context": "INTEREST",
            "depth": "BEGINNER",
        }
        items = [
            course,
            {
                "action": "create_goal",
                "course_id": {"step": 0, "field": "course_id"},
                "goal_type": "SKILL",
                "title": "掌握 Redis",
            },
        ]
        if "course_id" in invalid:
            items[1].update(invalid)
        else:
            items[0].update(invalid)
        response = await client.post(
            "/api/proposals",
            json={"proposal_type": "OP_BATCH", "payload": {"intent": "NEW", "items": items}},
        )
        assert response.status_code == 422, response.text
