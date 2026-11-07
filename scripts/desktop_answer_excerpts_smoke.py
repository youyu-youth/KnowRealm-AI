"""真实 WebView2 摘录验收；使用专用调试构建、独立数据和已安装的 Playwright。"""

import argparse
import json
import sqlite3
import time
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, NotRequired, TypedDict
from uuid import uuid4

import httpx
from desktop_acceptance_checks import Status, assert_keyboard_order, summarize_checks
from desktop_acceptance_session import native_session
from playwright.sync_api import Page, expect, sync_playwright


class SmokeReport(TypedDict):
    environment: str
    status: Status
    stage: str
    page_errors: list[str]
    checks: dict[str, Status]
    objects: NotRequired[dict[str, object]]
    drag_events: NotRequired[object]
    error: NotRequired[str]
    elapsed_seconds: NotRequired[float]


def exercise(page: Page, data: Path, frontend: str, output: Path, report: SmokeReport) -> None:
    checks = report["checks"]
    page.set_default_timeout(12000)
    page.on("pageerror", lambda error: report["page_errors"].append(str(error)))
    page.wait_for_url(frontend.rstrip("/") + "/**", timeout=60000)
    # 等待应用完成首次路由恢复，再由界面进入聊天，避免启动重定向打断 IPC。
    page.locator('a[href="/chat"]').first.click()
    page.wait_for_url(frontend.rstrip("/") + "/chat")
    page.wait_for_function("!!window.__TAURI_INTERNALS__?.invoke")
    actual = page.evaluate("window.__TAURI_INTERNALS__.invoke('get_data_directory')")
    assert Path(actual).resolve() == data, "数据目录不匹配，停止创建验收数据"
    connection = page.evaluate("window.__TAURI_INTERNALS__.invoke('get_sidecar_config')")
    # 令牌仅在内存使用，报告中只保留路径与状态。
    with httpx.Client(
        base_url=connection["baseUrl"],
        headers={"X-KnowRealm-Token": connection["token"]},
        timeout=30,
    ) as api:
        response = api.get("/api/health")
        response.raise_for_status()
        cors = api.options(
            "/api/agents",
            headers={
                "Origin": frontend.rstrip("/"),
                "Access-Control-Request-Method": "GET",
                "Access-Control-Request-Headers": "X-KnowRealm-Token",
            },
        )
        assert cors.headers.get("access-control-allow-origin") == frontend.rstrip("/")
        checks["environment"] = "PASS"

        def request(method: str, path: str, body=None):
            response = api.request(method, path, json=body)
            response.raise_for_status()
            return response.json()

        preferences = request("GET", "/api/settings/preferences")
        request(
            "PUT",
            "/api/settings/preferences",
            {
                key: "zh" if key == "language" else preferences[key]
                for key in ("theme", "light_theme_id", "dark_theme_id", "language", "font_scale")
            },
        )
        report["stage"] = "fixture"
        chat = request("POST", "/api/chat-sessions", {})["id"]
        doc = request(
            "POST",
            "/api/workspace-documents",
            {
                "request_id": str(uuid4()),
                "title": "摘录拖放验收",
                "session_id": chat,
            },
        )
        messages = []
        # 固定聊天事实；摘录、保存和来源校验仍全部走生产 API。
        with sqlite3.connect(data / "knowrealm.db") as db:
            for index in (1, 2):
                identity = str(uuid4())
                db.execute(
                    "INSERT INTO chat_messages "
                    "(id,session_id,role,content,citations_json,created_at) VALUES (?,?,?,?,?,?)",
                    (
                        identity,
                        chat,
                        "ASSISTANT",
                        f"第{index}条回答：稳定来源与选区摘录 [1]",
                        json.dumps(
                            [
                                {
                                    "index": 1,
                                    "source": "web",
                                    "title": f"资料{index}",
                                    "url": f"https://example.com/source-{index}",
                                }
                            ]
                        ),
                        datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ"),
                    ),
                )
                messages.append(identity)
        report["objects"] = {"chat": chat, "document": doc["id"], "messages": messages}
        request("GET", f"/api/chat-sessions/{chat}/messages")
        page.goto(frontend.rstrip("/") + f"/chat/{chat}?openDocument={doc['id']}")
        body = page.get_by_label("文稿正文", exact=True)
        expect(body).to_be_visible()
        source = page.locator(f'[data-answer-message-id="{messages[0]}"] [data-answer-body]')
        expect(source).to_be_visible()
        page.evaluate("""() => {
            window.__acceptanceDragEvents = [];
            for (const type of ['dragstart','dragenter','dragover','drop','dragend'])
                window.addEventListener(type, e => {
                    if (window.__acceptanceDragEvents.length < 100)
                        window.__acceptanceDragEvents.push({type:e.type,
                            target:e.target?.nodeName, prevented:e.defaultPrevented});
                }, true);
        }""")

        def select() -> dict[str, Any]:
            source.scroll_into_view_if_needed()
            return source.evaluate("""element => {
                const text = document.createTreeWalker(element, NodeFilter.SHOW_TEXT).nextNode();
                const range = document.createRange();
                range.setStart(text, 0); range.setEnd(text, Math.min(text.length, 15));
                const s = window.getSelection(); s.removeAllRanges(); s.addRange(range);
                const r = range.getBoundingClientRect();
                return {x:r.x+8, y:r.y+r.height/2, text:s.toString()};
            }""")

        def start_drag():
            point = select()
            target = body.bounding_box()
            assert target is not None, "文稿正文没有可见投放区域"
            page.evaluate("window.__acceptanceDragEvents = []")
            page.mouse.move(point["x"], point["y"])
            page.mouse.down()
            page.wait_for_timeout(300)  # 按住已选文字后拖动，触发原生文字拖放。
            page.mouse.move(point["x"] + 8, point["y"], steps=3)
            page.mouse.move(target["x"] + 30, target["y"] + 12, steps=15)
            page.mouse.move(target["x"] + 32, target["y"] + 14, steps=2)
            page.wait_for_function(
                "window.__acceptanceDragEvents.some(e => e.type === 'dragstart')", timeout=3000
            )
            checks["native_drag_triggered"] = "PASS"
            return point

        report["stage"] = "gesture"
        path = "/api/workspace-documents/" + doc["id"]
        before = request("GET", path)
        start_drag()
        report["stage"] = "product"
        expect(page.get_by_text("插入到第 1 段", exact=True)).to_be_visible()
        page.screenshot(path=str(output / "drag-preview.png"))
        page.keyboard.press("Escape")
        page.mouse.up()
        expect(page.get_by_role("group", name="回答摘录", exact=True)).to_have_count(0)
        assert request("GET", path)["body"] == before["body"]
        checks["escape"] = "PASS"

        report["stage"] = "gesture"
        point = start_drag()
        report["stage"] = "product"
        page.mouse.up()
        page.wait_for_function("window.__acceptanceDragEvents.some(e => e.type === 'drop')")
        expect(page.get_by_role("group", name="回答摘录", exact=True)).to_have_count(1)
        expect(page.get_by_text("已加入摘录，待保存", exact=True)).to_be_visible()
        assert page.evaluate("document.activeElement?.getAttribute('contenteditable')") == "true"
        page.get_by_role("button", name="保存", exact=True).click()
        expect(page.get_by_text(f"已保存 r{before['revision'] + 1}", exact=True)).to_be_visible()
        after = request("GET", path)
        references = [n for n in after["body"] if n["type"] == "answer_reference"]
        plain = [n for n in after["body"] if n["type"] != "answer_reference"]
        assert plain == before["body"], "默认投放重复插入了无来源普通文本"
        assert len(references) == 1
        excerpt = references[0]["excerpt"]
        assert excerpt["content"] == point["text"] and excerpt["is_selection"]
        assert excerpt["message_id"] == messages[0]
        assert excerpt["citations"][0]["url"] == "https://example.com/source-1"
        checks["drop_save_source"] = "PASS"

        page.get_by_role("button", name="预览", exact=True).click()
        report["stage"] = "gesture"
        start_drag()
        report["stage"] = "product"
        expect(page.get_by_text("此处不能添加该选区", exact=True)).to_be_visible()
        page.mouse.up()
        expect(page.get_by_role("group", name="回答摘录", exact=True)).to_have_count(1)
        assert request("GET", path) == after
        checks["readonly"] = "PASS"

        page.get_by_role("button", name="继续编辑", exact=True).click()
        select()
        action = page.get_by_role("button", name="加入工作稿", exact=True).first
        assert_keyboard_order(
            page,
            source.get_by_role("button").first,
            page.get_by_role("button", name="保存为知识点", exact=True).first,
            action,
        )
        page.keyboard.press("Tab")
        expect(action).to_be_focused()
        page.keyboard.press("Enter")
        dialog = page.get_by_role("dialog")
        expect(dialog.get_by_role("button", name="所选文字", exact=True)).to_be_visible()
        page.keyboard.press("Escape")
        expect(dialog).not_to_be_visible()
        expect(action).to_be_focused()
        expect(page.get_by_role("group", name="回答摘录", exact=True)).to_have_count(1)
        assert not report["page_errors"], report["page_errors"]
        checks["keyboard_menu"] = "PASS"
        page.screenshot(path=str(output / "completed.png"))


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--executable", required=True, type=Path)
    parser.add_argument("--config", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--frontend-url", default="http://localhost:1420")
    parser.add_argument("--cdp-port", default=9342, type=int)
    args = parser.parse_args()
    if args.output.exists():
        parser.error("output 必须是新的验收目录，不能覆盖既有结果")
    if not 1 <= args.cdp_port <= 65535:
        parser.error("cdp-port 必须在 1～65535 内")
    report: SmokeReport = {
        "environment": "native_webview2",
        "status": "NOT_RUN",
        "stage": "environment",
        "page_errors": [],
        "checks": dict.fromkeys(
            [
                "environment",
                "native_drag_triggered",
                "escape",
                "drop_save_source",
                "readonly",
                "keyboard_menu",
            ],
            "NOT_RUN",
        ),
    }
    started = time.monotonic()
    try:
        with native_session(args.executable, args.config, args.output, args.cdp_port) as data:
            endpoint = f"http://127.0.0.1:{args.cdp_port}"
            deadline = time.monotonic() + 60
            while time.monotonic() < deadline:
                try:
                    targets = httpx.get(endpoint + "/json/list", timeout=1)
                    targets.raise_for_status()
                    if any(t.get("type") == "page" for t in targets.json()):
                        break
                except (httpx.HTTPError, OSError):
                    pass
                time.sleep(0.2)
            else:
                raise TimeoutError("WebView2 调试端口未就绪；检查 native-error.log")
            with sync_playwright() as playwright:
                browser = playwright.chromium.connect_over_cdp(
                    endpoint, headers={"Origin": "http://localhost"}
                )
                page = browser.contexts[0].pages[0]
                try:
                    exercise(page, data, args.frontend_url, args.output, report)
                except Exception:
                    report["drag_events"] = page.evaluate("window.__acceptanceDragEvents ?? []")
                    page.screenshot(path=str(args.output / "failure.png"))
                    raise
                finally:
                    page.keyboard.press("Escape")
                    page.mouse.up()
        report["status"] = summarize_checks(report["checks"].values())
    except Exception as error:
        report["status"] = "FAIL"
        report["error"] = str(error)
    finally:
        report["elapsed_seconds"] = round(time.monotonic() - started, 2)
        # 启动前拒绝的请求不复用或覆盖已有输出目录。
        if (args.output / "environment.json").exists():
            (args.output / "result.json").write_text(
                json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8"
            )
        print(
            f"{report['status']}: {args.output} "
            f"({report['elapsed_seconds']:.2f}s; {report['stage']})"
        )
    raise SystemExit(0 if report["status"] == "PASS" else 1)


if __name__ == "__main__":
    main()
