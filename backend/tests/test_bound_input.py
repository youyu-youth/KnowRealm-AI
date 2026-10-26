"""工作台追问：公开提交、生产 SQLite/Worker，模型供应商边界替身。"""

import asyncio
import json
from collections.abc import AsyncIterator
from pathlib import Path
from typing import Any
from uuid import uuid4

import httpx
import pytest

from app.modules.agent.tools.confirm_plan import confirm_plan
from tests.test_chat_turns import ToolCallReply, create_session, turns_app, wait_terminal
from tests.test_plan_editing import GOAL_ID, TODAY, invoke_tool, seed_course, seed_goal


@pytest.fixture
def anyio_backend() -> str:
    return "asyncio"


async def draft_fixture(app: Any, client: httpx.AsyncClient) -> dict[str, Any]:
    factory = app.state.session_factory
    await seed_course(factory)
    await seed_goal(factory)
    result = await invoke_tool(
        confirm_plan,
        factory,
        {
            "goal_id": GOAL_ID,
            "phases": [
                {
                    "title": "基础",
                    "items": [
                        {
                            "action_type": "CUSTOM",
                            "content": name,
                            "title": name,
                            "estimated_minutes": 20,
                            "reason": "基础",
                            "scheduled_date": TODAY.isoformat(),
                        }
                        for name in ["独立材料A", "独立材料B", "独立材料C"]
                    ],
                }
            ],
        },
    )
    assert result["ok"], result
    pid = result["proposals"][0]["proposal_id"]
    response = await client.get(f"/api/proposals/{pid}/plan-draft")
    assert response.status_code == 200, response.text
    return dict(response.json())


@pytest.mark.anyio
@pytest.mark.parametrize("agent_id", ["general", "knowledge"])
async def test_bound_selection_reaches_model_and_replays_frozen_revision(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, agent_id: str
) -> None:
    async with turns_app(tmp_path, monkeypatch) as (app, client, inputs):
        draft = await draft_fixture(app, client)
        sid = await create_session(client, agent_id=agent_id)
        item = draft["payload"]["phases"][0]["items"][1]
        body: dict[str, Any] = {
            "request_id": str(uuid4()),
            "content": "解释所选任务",
            "bound_input": {
                "target": {
                    "object_type": "PLAN_DRAFT",
                    "object_id": draft["id"],
                    "revision": 1,
                    "item_ids": [item["draft_item_id"]],
                }
            },
        }
        accepted = await client.post(f"/api/chat-sessions/{sid}/turns", json=body)
        assert accepted.status_code == 202, accepted.text
        tid = accepted.json()["id"]
        done = await wait_terminal(client, tid)
        assert done["status"] == "COMPLETED", done
        text = "\n".join(m.text for m in inputs[0])
        assert "独立材料B" in text and "独立材料A" not in text and "独立材料C" not in text
        assert done["bound_input"]["target"]["revision"] == 1
        assert done["bound_input"]["request_id"] == body["request_id"]
        edited = draft["payload"]
        edited["phases"][0]["items"][1]["content"] = "新修订不能偷换"
        saved = await client.put(
            f"/api/proposals/{draft['proposal_id']}/plan-draft",
            json={"base_revision": 1, "payload": edited},
        )
        assert saved.status_code == 200, saved.text
        replay = await client.post(f"/api/chat-sessions/{sid}/turns", json=body)
        assert replay.status_code == 202 and replay.json()["id"] == tid
        assert "独立材料B" in json.dumps(replay.json()["bound_input"], ensure_ascii=False)
        assert len(inputs) == 1
        body["bound_input"]["target"]["revision"] = 2
        conflict = await client.post(f"/api/chat-sessions/{sid}/turns", json=body)
        assert conflict.status_code == 409


@pytest.mark.anyio
@pytest.mark.parametrize("agent_id", ["general", "knowledge"])
@pytest.mark.parametrize("selected_count", [1, 2, 0])
async def test_bound_target_survives_conflicting_history_and_tool_results(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, agent_id: str, selected_count: int
) -> None:
    from tests.test_plan_editing import COURSE_ID, ITEM_ID, seed_item, seed_plan

    tool_name = "get_plan" if agent_id == "general" else "search_library"
    args = {"goal_id": GOAL_ID} if agent_id == "general" else {"query": "预习继承与重写"}
    async with turns_app(
        tmp_path,
        monkeypatch,
        replies=[
            ["最近讨论的是预习继承与重写。"],
            ToolCallReply(tool_name, args),
            ["供应商替身回复"],
            ["下一轮"],
        ],
    ) as (app, client, inputs):
        draft = await draft_fixture(app, client)
        await seed_plan(app.state.session_factory)
        await seed_item(app.state.session_factory, ITEM_ID, content="预习继承与重写")
        payload = draft["payload"]
        item = payload["phases"][0]["items"][1]
        item.update(title="条件分支与循环", content="学习 if/elif/else、for/while，手写求和例子。")
        selected_ids = [
            row["draft_item_id"] for row in payload["phases"][0]["items"][1 : 1 + selected_count]
        ]
        saved = await client.put(
            f"/api/proposals/{draft['proposal_id']}/plan-draft",
            json={"base_revision": 1, "payload": payload},
        )
        assert saved.status_code == 200, saved.text
        sid = await create_session(client, agent_id=agent_id, scope="COURSE", course_id=COURSE_ID)
        previous = await client.post(
            f"/api/chat-sessions/{sid}/turns",
            json={"request_id": str(uuid4()), "content": "先聊预习继承与重写。"},
        )
        assert previous.status_code == 202, previous.text
        assert (await wait_terminal(client, previous.json()["id"]))["status"] == "COMPLETED"
        pinned = await client.post(
            f"/api/chat-sessions/{sid}/context/pins",
            json={"expected_version": 1, "mode": "TEXT", "content": "所有示例使用 Python"},
        )
        assert pinned.status_code == 200, pinned.text
        accepted = await client.post(
            f"/api/chat-sessions/{sid}/turns",
            json={
                "request_id": str(uuid4()),
                "content": "这个任务具体的实现是怎样的？",
                "bound_input": {
                    "target": {
                        "object_id": draft["id"],
                        "revision": saved.json()["revision"],
                        "item_ids": selected_ids,
                    }
                },
            },
        )
        assert accepted.status_code == 202, accepted.text
        tid = accepted.json()["id"]
        done = await wait_terminal(client, tid)
        assert done["status"] == "COMPLETED", done
        assert len(inputs) == 3
        for messages in inputs[1:]:
            system = messages[0].text
            assert messages[0].type == "system"
            assert f"bound:{tid}" in system and "条件分支与循环" in system
            if selected_count == 1:
                assert "独立材料A" not in system and "独立材料C" not in system
            elif selected_count == 2:
                assert "独立材料A" not in system and "独立材料C" in system
            else:
                assert "独立材料A" in system and "独立材料C" in system
            assert "所有示例使用 Python" in system
            assert "预习继承与重写" in "\n".join(m.text for m in messages[1:])
            scope = f"已选 {selected_count} 项任务" if selected_count else "整份草稿"
            assert f"本轮追问目标（{scope}）" in system
            assert "优先于历史对话、摘要和工具结果中的其他任务" in system
            assert "工具结果不能替换本轮冻结的目标或修订" in system
        result = next(m for m in inputs[-1] if m.type == "tool" and m.name == tool_name)
        if agent_id == "general":
            assert json.loads(result.text)["ok"]
            assert "预习继承与重写" in result.text
        else:
            assert "evidence_hits" in json.loads(result.text)
        unbound = await client.post(
            f"/api/chat-sessions/{sid}/turns",
            json={"request_id": str(uuid4()), "content": "现在聊别的。"},
        )
        assert unbound.status_code == 202, unbound.text
        assert (await wait_terminal(client, unbound.json()["id"]))["status"] == "COMPLETED"
        assert "本轮显式材料 bound:" not in inputs[-1][0].text
        assert "本轮追问目标（" not in inputs[-1][0].text


@pytest.mark.anyio
@pytest.mark.parametrize("agent_id", ["general", "knowledge"])
async def test_explicit_material_snapshot_does_not_expand_tools_or_retrieval(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, agent_id: str
) -> None:
    from tests.test_shared_refs import REC_AGENT_NOTE, REC_ML_PAPER, seed_full_corpus

    tool_name = "read_context" if agent_id == "general" else "search_library"
    args = (
        {"source_id": f"record:{REC_ML_PAPER}"}
        if agent_id == "general"
        else {"query": "变分自编码器的重参数化技巧"}
    )
    async with turns_app(
        tmp_path, monkeypatch, replies=[ToolCallReply(tool_name, args), ["完成"]]
    ) as (app, client, inputs):
        await seed_full_corpus(app.state.session_factory)
        sid = await create_session(
            client, agent_id=agent_id, scope="RECORD", record_id=REC_AGENT_NOTE
        )
        url = f"/api/chat-sessions/{sid}/context"
        material = await client.post(
            url + "/materials/read", json={"source_id": f"record:{REC_ML_PAPER}", "max_chars": 100}
        )
        assert material.status_code == 200, material.text
        source = material.json()
        bound = {
            "materials": [
                {
                    "source_id": source["source"]["source_id"],
                    "source_version": source["source"]["version"],
                    "offset": source["offset"],
                    "content": source["content"],
                }
            ]
        }
        normal = (await client.post(url + "/estimates", json={"content": "解释片段"})).json()
        preview = await client.post(
            url + "/estimates", json={"content": "解释片段", "bound_input": bound}
        )
        assert preview.status_code == 200, preview.text
        assert (
            preview.json()["next_estimate"]["input_tokens"]
            > normal["next_estimate"]["input_tokens"]
        )
        accepted = await client.post(
            f"/api/chat-sessions/{sid}/turns",
            json={"content": "解释片段", "request_id": str(uuid4()), "bound_input": bound},
        )
        assert accepted.status_code == 202, accepted.text
        tid = accepted.json()["id"]
        done = await wait_terminal(client, tid)
        assert done["status"] == "COMPLETED", done
        assert source["content"] in inputs[0][0].text
        assert "本轮追问目标（" not in inputs[0][0].text
        tool = next(m for m in inputs[-1] if m.type == "tool" and m.name == tool_name)
        output = json.loads(tool.text)
        if agent_id == "general":
            assert output["error"] == "CONTEXT_SOURCE_UNAVAILABLE"
        else:
            assert output["evidence_hits"] == [] and output["asset_matches"] == []
        assert done["bound_input"]["materials"][0]["content"] == source["content"]
        actual = (await client.post(url + "/estimates", json={"turn_id": tid})).json()
        assert actual["actual_bound_input"]["materials"][0]["content"] == source["content"]
        assert len(actual["actual"]) == 2 and all(
            r["estimate"]["tool_count"] > 0 for r in actual["actual"]
        )
        excluded = await client.post(
            url + "/rules",
            json={
                "expected_version": actual["version"],
                "action": "EXCLUDE_SOURCE",
                "source_id": source["source"]["source_id"],
                "source_version": source["source"]["version"],
            },
        )
        assert excluded.status_code == 200, excluded.text
        blocked = await client.post(
            f"/api/chat-sessions/{sid}/turns",
            json={"content": "不能绕过排除", "request_id": str(uuid4()), "bound_input": bound},
        )
        assert blocked.status_code == 409 and blocked.json()["code"] == "CONTEXT_SOURCE_EXCLUDED"
        assert len(inputs) == 2


@pytest.mark.anyio
@pytest.mark.parametrize("selected_count", [129, 240])
async def test_bound_selection_accepts_legal_regenerated_draft_size(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, selected_count: int
) -> None:
    from app.modules.agent.tools.regenerate_plan import regenerate_plan
    from app.modules.learning_plan.generation import PlanGenerationOutcome, PlanGenerationService
    from app.modules.learning_plan.schemas import PlanConfirmCore
    from tests.test_plan_editing import seed_plan, seed_record

    async with turns_app(tmp_path, monkeypatch) as (app, client, inputs):
        factory = app.state.session_factory
        await seed_course(factory)
        await seed_goal(factory)
        await seed_record(factory)
        await seed_plan(factory)
        generated = PlanConfirmCore.model_validate(
            {
                "goal_id": GOAL_ID,
                "phases": [
                    {
                        "title": "基础",
                        "items": [
                            {
                                "action_type": "CUSTOM",
                                "content": "原草案任务",
                                "estimated_minutes": 5,
                                "reason": "基础",
                                "scheduled_date": TODAY.isoformat(),
                            }
                        ],
                    }
                ],
            }
        )

        async def generate(**kwargs: Any) -> PlanGenerationOutcome:
            return PlanGenerationOutcome(
                kind="DRAFT", plan=generated, total_minutes=5, materials_used=1
            )

        monkeypatch.setattr(PlanGenerationService, "generate", staticmethod(generate))
        result = await invoke_tool(regenerate_plan, factory, {"goal_id": GOAL_ID})
        assert result["ok"], result
        pid = result["proposals"][0]["proposal_id"]
        draft = (await client.get(f"/api/proposals/{pid}/plan-draft")).json()
        payload = draft["payload"]
        template = payload["phases"][0]["items"][0]
        payload["daily_limit_minutes"] = 1440
        payload["phases"] = [
            {
                "title": f"阶段{phase + 1}",
                "items": [
                    {
                        **template,
                        "draft_item_id": None,
                        "client_item_id": str(uuid4()),
                        "content": f"合法任务{phase * 15 + item + 1}",
                    }
                    for item in range(15)
                ],
            }
            for phase in range(16)
        ]
        saved = await client.put(
            f"/api/proposals/{pid}/plan-draft", json={"base_revision": 1, "payload": payload}
        )
        assert saved.status_code == 200, saved.text
        draft = saved.json()
        item_ids = [
            item["draft_item_id"] for phase in draft["payload"]["phases"] for item in phase["items"]
        ]
        sid = await create_session(client)
        target = {"object_id": draft["id"], "revision": draft["revision"]}
        for invalid in [item_ids + [str(uuid4())], [item_ids[0], item_ids[0]]]:
            rejected = await client.post(
                f"/api/chat-sessions/{sid}/turns",
                json={
                    "request_id": str(uuid4()),
                    "content": "非法选区不得受理",
                    "bound_input": {"target": {**target, "item_ids": invalid}},
                },
            )
            assert rejected.status_code == 422, rejected.text
        accepted = await client.post(
            f"/api/chat-sessions/{sid}/turns",
            json={
                "request_id": str(uuid4()),
                "content": "解释所选任务",
                "bound_input": {"target": {**target, "item_ids": item_ids[:selected_count]}},
            },
        )
        assert accepted.status_code == 202, accepted.text
        done = await wait_terminal(client, accepted.json()["id"])
        assert done["status"] == "COMPLETED", done
        bound = done["bound_input"]
        assert bound["target"]["item_ids"] == item_ids[:selected_count]
        selected = [item for phase in bound["target_content"]["phases"] for item in phase["items"]]
        assert [item["draft_item_id"] for item in selected] == item_ids[:selected_count]
        assert len(inputs) == 1


@pytest.mark.anyio
async def test_bound_snapshot_survives_restart_and_read_tool_uses_original_revision(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    async with turns_app(tmp_path, monkeypatch) as (app, client, _inputs):
        draft = await draft_fixture(app, client)
        sid = await create_session(client)
        request = {
            "request_id": str(uuid4()),
            "content": "解释草稿",
            "bound_input": {"target": {"object_id": draft["id"], "revision": 1}},
        }
        accepted = await client.post(f"/api/chat-sessions/{sid}/turns", json=request)
        assert accepted.status_code == 202, accepted.text
        tid = accepted.json()["id"]
        assert (await wait_terminal(client, tid))["status"] == "COMPLETED"
        original = (await client.get(f"/api/chat-turns/{tid}")).json()["bound_input"]
        draft["payload"]["phases"][0]["items"][0]["content"] = "最新内容不替换原快照"
        saved = await client.put(
            f"/api/proposals/{draft['proposal_id']}/plan-draft",
            json={"base_revision": 1, "payload": draft["payload"]},
        )
        assert saved.status_code == 200
    async with turns_app(
        tmp_path,
        monkeypatch,
        replies=[
            ToolCallReply("read_context", {"source_id": f"bound:{tid}", "max_chars": 1200}),
            ["完成"],
        ],
    ) as (_app, client, inputs):
        restored = await client.get(f"/api/chat-turns/{tid}")
        assert restored.json()["bound_input"] == original
        replay = await client.post(f"/api/chat-sessions/{sid}/turns", json=request)
        assert replay.status_code == 202 and replay.json()["id"] == tid
        question = await client.post(
            f"/api/chat-sessions/{sid}/turns",
            json={"request_id": str(uuid4()), "content": "读取上一轮绑定材料"},
        )
        done = await wait_terminal(client, question.json()["id"])
        assert done["status"] == "COMPLETED", done
        tool = next(m for m in inputs[-1] if m.type == "tool")
        result = json.loads(tool.text)
        assert result["source"]["kind"] == "bound"
        assert "独立材料A" in result["content"] and "最新内容不替换原快照" not in result["content"]
        other = await create_session(client)
        cross = await client.post(
            f"/api/chat-sessions/{other}/context/sources/read", json={"source_id": f"bound:{tid}"}
        )
        assert cross.status_code == 404


@pytest.mark.anyio
async def test_invalid_draft_target_and_unknown_selection_do_not_accept_messages(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    from sqlalchemy import text

    async with turns_app(tmp_path, monkeypatch) as (app, client, inputs):
        draft = await draft_fixture(app, client)
        sid = await create_session(client)
        target = {"object_id": draft["id"], "revision": 1, "item_ids": [str(uuid4())]}
        response = await client.post(
            f"/api/chat-sessions/{sid}/turns",
            json={
                "request_id": str(uuid4()),
                "content": "不得读取",
                "bound_input": {"target": target},
            },
        )
        assert response.status_code == 409
        target["item_ids"] = []
        async with app.state.session_factory() as db, db.begin():
            await db.execute(
                text("UPDATE learning_plan_drafts SET deleted_at = updated_at WHERE id=:id"),
                {"id": draft["id"]},
            )
        response = await client.post(
            f"/api/chat-sessions/{sid}/turns",
            json={
                "request_id": str(uuid4()),
                "content": "不得读取",
                "bound_input": {"target": target},
            },
        )
        assert response.status_code == 409
        messages = (await client.get(f"/api/chat-sessions/{sid}/messages")).json()
        assert not any(message["role"] == "USER" for message in messages) and inputs == []


@pytest.mark.anyio
async def test_material_overflow_is_counted_and_blocks_model_without_truncating_snapshot(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    from sqlalchemy import text

    from tests.test_conversation_compaction import configure
    from tests.test_shared_refs import REC_ML_PAPER, seed_full_corpus

    async with turns_app(tmp_path, monkeypatch) as (app, client, inputs):
        await seed_full_corpus(app.state.session_factory)
        full = "不可静默裁切的关键约束" * 10000
        async with app.state.session_factory() as db, db.begin():
            await db.execute(
                text("UPDATE transcripts SET content=:content WHERE record_id=:id"),
                {"content": full, "id": REC_ML_PAPER},
            )
        await configure(client, 40000)
        sid = await create_session(client)
        material = await client.post(
            f"/api/chat-sessions/{sid}/context/materials/read",
            json={"source_id": f"record:{REC_ML_PAPER}"},
        )
        assert material.status_code == 200, material.text
        source = material.json()["source"]
        bound = {
            "materials": [{"source_id": source["source_id"], "source_version": source["version"]}]
        }
        preview = await client.post(
            f"/api/chat-sessions/{sid}/context/estimates",
            json={"content": "解释约束", "bound_input": bound},
        )
        assert preview.json()["next_error_code"] == "MODEL_INPUT_BUDGET_EXCEEDED", preview.text
        accepted = await client.post(
            f"/api/chat-sessions/{sid}/turns",
            json={"content": "解释约束", "request_id": str(uuid4()), "bound_input": bound},
        )
        assert accepted.status_code == 202, accepted.text
        done = await wait_terminal(client, accepted.json()["id"])
        assert done["status"] == "FAILED" and done["error_code"] == "MODEL_INPUT_BUDGET_EXCEEDED", (
            done
        )
        assert done["bound_input"]["materials"][0]["content"] == full and inputs == []
        view = (await client.get(f"/api/chat-sessions/{sid}/context")).json()
        assert view["actual"][0]["status"] == "BLOCKED"


@pytest.mark.anyio
async def test_bound_material_requires_current_outbound_consent(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    from app.modules.settings.config import save_llm_provider

    async with turns_app(tmp_path, monkeypatch) as (app, client, inputs):
        draft = await draft_fixture(app, client)
        sid = await create_session(client)
        request: dict[str, Any] = {
            "request_id": str(uuid4()),
            "content": "解释草稿",
            "bound_input": {"target": {"object_id": draft["id"], "revision": 1}},
        }
        accepted = await client.post(f"/api/chat-sessions/{sid}/turns", json=request)
        assert accepted.status_code == 202, accepted.text
        original = await wait_terminal(client, accepted.json()["id"])
        assert original["status"] == "COMPLETED", original
        save_llm_provider(
            tmp_path,
            base_url="https://stub.example.com/v1",
            api_key="changed-test-key",
            model="changed-chat-model",
            clear_api_key=False,
        )
        replay = await client.post(f"/api/chat-sessions/{sid}/turns", json=request)
        assert replay.status_code == 202, replay.text
        assert replay.json()["id"] == original["id"]
        assert replay.json()["bound_input"] == original["bound_input"]
        conflict = await client.post(
            f"/api/chat-sessions/{sid}/turns", json={**request, "content": "不同请求内容"}
        )
        assert conflict.status_code == 409
        assert conflict.json()["code"] == "CHAT_TURN_REQUEST_CONFLICT"
        response = await client.post(
            f"/api/chat-sessions/{sid}/turns",
            json={**request, "request_id": str(uuid4())},
        )
        assert response.status_code == 409 and response.json()["code"] == "AI_CONSENT_REQUIRED", (
            response.text
        )
        messages = (await client.get(f"/api/chat-sessions/{sid}/messages")).json()
        assert sum(message["role"] == "USER" for message in messages) == 1
        assert len(inputs) == 1


@pytest.mark.anyio
async def test_course_deletion_blocks_next_model_request_using_library_snapshot(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    from app.modules.llm import service as llm_service
    from tests.test_shared_refs import COURSE_ML, ITEM_ML_TEXT, seed_full_corpus

    entered, release = asyncio.Event(), asyncio.Event()
    async with turns_app(
        tmp_path, monkeypatch, replies=[ToolCallReply("get_current_time", {}), ["不得再次调用模型"]]
    ) as (app, client, inputs):
        original = llm_service.ChatOpenAI._astream  # pyright: ignore[reportPrivateUsage]

        async def gated_model(
            self: Any, messages: Any, stop: Any = None, run_manager: Any = None, **kwargs: Any
        ) -> AsyncIterator[Any]:
            if not entered.is_set():
                entered.set()
                await release.wait()
            async for chunk in original(self, messages, stop, run_manager, **kwargs):
                yield chunk

        monkeypatch.setattr(llm_service.ChatOpenAI, "_astream", gated_model)
        await seed_full_corpus(app.state.session_factory)
        sid = await create_session(client)
        source = (
            await client.post(
                f"/api/chat-sessions/{sid}/context/materials/read",
                json={"source_id": f"library:{ITEM_ML_TEXT}"},
            )
        ).json()["source"]
        accepted = await client.post(
            f"/api/chat-sessions/{sid}/turns",
            json={
                "request_id": str(uuid4()),
                "content": "读取补充材料后获取时间",
                "bound_input": {
                    "materials": [
                        {"source_id": source["source_id"], "source_version": source["version"]}
                    ]
                },
            },
        )
        assert accepted.status_code == 202, accepted.text
        await asyncio.wait_for(entered.wait(), 10)
        deleted = await client.delete(f"/api/courses/{COURSE_ML}")
        assert deleted.status_code == 204, deleted.text
        release.set()
        done = await wait_terminal(client, accepted.json()["id"])
        assert done["status"] == "FAILED" and done["error_code"] == "CONTEXT_SOURCE_UNAVAILABLE", (
            done
        )
        assert len(inputs) == 1
