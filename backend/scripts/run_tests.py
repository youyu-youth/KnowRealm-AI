"""本地与 CI 共用测试参数，保留日志和明确的结束状态。"""

import argparse
import csv
import json
import os
import shutil
import signal
import subprocess
import sys
import time
from datetime import UTC, datetime
from io import TextIOWrapper
from pathlib import Path
from typing import TYPE_CHECKING, BinaryIO, TypedDict, cast
from uuid import uuid4

from filelock import FileLock, Timeout

if TYPE_CHECKING:
    import pytest

ROOT = Path(__file__).resolve().parents[2]
MAX_SUMMARY_LINE_CHARS = 500
MAX_SUMMARY_CHARS = 8000


class Collection(TypedDict):
    complete: bool
    unit: str | None
    items: list[str]


def write_json(path: Path, value: object) -> None:
    temporary = path.with_suffix(".tmp")
    temporary.write_text(json.dumps(value, ensure_ascii=False, indent=2), encoding="utf-8")
    temporary.replace(path)


def pytest_collection_finish(session: "pytest.Session") -> None:
    output = Path(os.environ["KNOWREALM_TEST_DIAGNOSTICS_DIR"])
    write_json(
        output / "collection.json",
        {
            "complete": not session.testsfailed,
            "unit": "test",
            "items": [item.nodeid for item in session.items],
        },
    )


def pytest_runtest_logfinish(nodeid: str) -> None:
    output = Path(os.environ["KNOWREALM_TEST_DIAGNOSTICS_DIR"])
    with (output / "completed.jsonl").open("a", encoding="utf-8") as stream:
        stream.write(json.dumps(nodeid, ensure_ascii=False) + "\n")


def process_alive(pid: int | None) -> bool | None:
    if pid is None:
        return None
    try:
        if os.name == "nt":
            result = subprocess.run(
                ["tasklist", "/FI", f"PID eq {pid}", "/FO", "CSV", "/NH"],
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="replace",
                check=True,
            )
            return any(
                len(row) > 1 and row[1] == str(pid)
                for row in csv.reader(result.stdout.splitlines())
            )
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    except (OSError, subprocess.CalledProcessError):
        return None
    return True


def inspect_run(output: Path) -> dict[str, object]:
    metadata = json.loads((output / "result.json").read_text(encoding="utf-8"))
    collection_path = output / "collection.json"
    collection: Collection = (
        json.loads(collection_path.read_text(encoding="utf-8"))
        if collection_path.exists()
        else {"complete": False, "unit": None, "items": []}
    )
    completed: set[str] = set()
    completed_path = output / "completed.jsonl"
    if completed_path.exists():
        for line in completed_path.read_text(encoding="utf-8").splitlines(keepends=True):
            if line.endswith("\n"):
                completed.add(json.loads(line))
    remaining = (
        [item for item in collection["items"] if item not in completed]
        if collection["complete"]
        else None
    )
    runner_alive = process_alive(metadata.get("runner_pid"))
    child_alive = process_alive(metadata.get("pid"))
    status = metadata["status"]
    if status == "RUNNING" and runner_alive is False and child_alive is False:
        status = "INCOMPLETE"
    report: dict[str, object] = {
        "recorded_status": metadata["status"],
        "observed_status": status,
        "runner_alive": runner_alive,
        "child_alive": child_alive,
        "unit": collection["unit"],
        "collection_complete": collection["complete"],
        "collected_count": len(collection["items"]),
        "completed_count": len(completed.intersection(collection["items"])),
        "remaining_count": len(remaining) if remaining is not None else None,
        "remaining": remaining,
        "original_commit": metadata["commit"],
    }
    write_json(output / "continuation.json", report)
    return report


def lock_path() -> Path:
    common = subprocess.check_output(
        ["git", "rev-parse", "--path-format=absolute", "--git-common-dir"], cwd=ROOT, text=True
    ).strip()
    return Path(common) / "knowrealm-tests.lock"


def stop(process: subprocess.Popen[bytes]) -> None:
    if process.poll() is not None:
        return
    if os.name == "nt":
        subprocess.run(
            ["taskkill", "/PID", str(process.pid), "/T", "/F"],
            check=False,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.STDOUT,
        )
    else:
        os.killpg(process.pid, signal.SIGKILL)
    process.wait(timeout=10)


def run(command: list[str], cwd: Path, output: Path, timeout: float) -> int:
    output.mkdir(parents=True, exist_ok=False)
    metadata = {
        "command": command,
        "cwd": str(cwd),
        "commit": subprocess.check_output(
            ["git", "rev-parse", "HEAD"],
            cwd=ROOT,
            text=True,
        ).strip(),
        "dirty_worktree": bool(
            subprocess.check_output(
                ["git", "status", "--porcelain"],
                cwd=ROOT,
            )
        ),
        "started_at": datetime.now(UTC).isoformat(),
        "timeout_seconds": timeout,
        "status": "RUNNING",
        "runner_pid": os.getpid(),
        "exit_code": None,
    }
    record = output / "result.json"
    write_json(record, metadata)
    started = time.monotonic()
    print(f"测试日志：{output / 'tests.log'}", flush=True)
    code = 1
    try:
        with (output / "tests.log").open("wb") as log:
            process = subprocess.Popen(
                command,
                cwd=cwd,
                stdout=log,
                stderr=subprocess.STDOUT,
                env={
                    **os.environ,
                    "PYTHONUNBUFFERED": "1",
                    "PYTHONIOENCODING": "utf-8",
                    "KNOWREALM_TEST_DIAGNOSTICS_DIR": str(output.resolve()),
                },
                start_new_session=os.name != "nt",
            )
            metadata["pid"] = process.pid
            write_json(record, metadata)
            try:
                code = process.wait(timeout=timeout)
                metadata["status"] = "PASSED" if code == 0 else "FAILED"
            except subprocess.TimeoutExpired:
                metadata["status"] = "TIMED_OUT"
                code = 124
                stop(process)
            except KeyboardInterrupt:
                metadata["status"] = "INTERRUPTED"
                code = 130
                stop(process)
            metadata["exit_code"] = process.returncode
    except OSError as exc:
        if "pid" not in metadata:
            metadata["status"] = "START_FAILED"
        metadata["error"] = str(exc)
    finally:
        metadata["finished_at"] = datetime.now(UTC).isoformat()
        metadata["elapsed_seconds"] = round(time.monotonic() - started, 2)
        write_json(record, metadata)
        print(f"{metadata['status']}：{record}", flush=True)
        if metadata["status"] != "PASSED":
            log_path = output / "tests.log"
            if log_path.exists():
                lines = log_path.read_text(encoding="utf-8", errors="replace").splitlines()[-40:]
                summary = "\n".join(
                    line[: MAX_SUMMARY_LINE_CHARS - 1] + "…"
                    if len(line) > MAX_SUMMARY_LINE_CHARS
                    else line
                    for line in lines
                )
                truncated = any(len(line) > MAX_SUMMARY_LINE_CHARS for line in lines) or (
                    len(summary) > MAX_SUMMARY_CHARS
                )
                if len(summary) > MAX_SUMMARY_CHARS:
                    summary = "…\n" + summary[-(MAX_SUMMARY_CHARS - 2) :]
                print(summary)
                if truncated:
                    print(f"摘要已截断，完整日志：{log_path}")
    return code


def main() -> int:
    writer = cast("TextIOWrapper[BinaryIO]", sys.stdout)
    if hasattr(writer, "reconfigure"):
        writer.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("suite", choices=("frontend", "backend", "all", "status"))
    parser.add_argument("tests", nargs="*", help="文件或 pytest node ID；all 不接受筛选")
    parser.add_argument("--timeout", type=float, default=3600, help="每套测试的秒数上限")
    args = parser.parse_args()
    if args.suite == "status":
        if len(args.tests) != 1:
            parser.error("status 需要一个运行目录或单套结果目录")
        output = Path(args.tests[0])
        output = (output if output.is_absolute() else ROOT / output).resolve()
        try:
            if (output / "plan.json").exists():
                suites = json.loads((output / "plan.json").read_text(encoding="utf-8"))
                outputs = [output / suite for suite in suites]
            else:
                if not (output / "result.json").exists():
                    parser.error("未找到 plan.json 或 result.json")
                outputs = [output]
            for suite_output in outputs:
                if not (suite_output / "result.json").exists():
                    print(f"{suite_output.name}: NOT_STARTED（尚无用例收集记录）")
                    continue
                report = inspect_run(suite_output)
                print(
                    json.dumps(
                        {key: value for key, value in report.items() if key != "remaining"},
                        ensure_ascii=False,
                    )
                )
                print(f"未完成清单：{suite_output / 'continuation.json'}")
        except (OSError, ValueError, KeyError) as exc:
            parser.exit(2, f"读取运行记录失败：{exc}\n")
        return 0
    if args.timeout <= 0 or not args.timeout < float("inf"):
        parser.error("timeout 必须是有限正数")
    if args.suite == "all" and args.tests:
        parser.error("all 不接受筛选，请选择单个 suite")
    if any(
        not value or value.startswith("-") or any(c in value for c in '&|<>^%"\r\n()!')
        for value in args.tests
    ):
        parser.error("tests 只接受文件或 node ID，不接受命令选项或 Shell 字符")
    lock = FileLock(str(lock_path()), timeout=0, preserve_lock_file=True)
    try:
        lock.acquire()
    except Timeout:
        parser.exit(2, "当前仓库或其 worktree 已有测试运行，请等待其结束后重试。\n")
    try:
        return run_suites(args)
    finally:
        lock.release()


def run_suites(args: argparse.Namespace) -> int:
    run_id = datetime.now(UTC).strftime("%Y%m%dT%H%M%SZ") + "-" + uuid4().hex[:8]
    suites = ("frontend", "backend") if args.suite == "all" else (args.suite,)
    run_output = ROOT / ".pytest-tmp-runs" / run_id
    run_output.mkdir(parents=True)
    (run_output / "plan.json").write_text(json.dumps(suites), encoding="utf-8")
    exit_code = 0
    for suite in suites:
        output = ROOT / ".pytest-tmp-runs" / run_id / suite
        if suite == "frontend":
            pnpm = shutil.which("pnpm")
            if pnpm is None:
                print("未找到 pnpm", file=sys.stderr)
                return 2
            cwd = ROOT / "apps" / "desktop"
            command = [
                pnpm,
                "exec",
                "vitest",
                "run",
                "--maxWorkers=1",
                "--reporter=verbose",
                f"--reporter={cwd / 'scripts' / 'test-progress-reporter.mjs'}",
                *args.tests,
            ]
        else:
            cwd = ROOT / "backend"
            command = [
                sys.executable,
                "-u",
                "-m",
                "pytest",
                "-p",
                "scripts.run_tests",
                "-vv",
                "--tb=short",
                "--durations=10",
                "-o",
                "faulthandler_timeout=120",
                f"--basetemp={cwd / ('.pytest-tmp-run-' + run_id)}",
                *args.tests,
            ]
        result = run(command, cwd, output, args.timeout)
        if result in (124, 130):
            return result
        exit_code = exit_code or result
    return exit_code


if __name__ == "__main__":
    raise SystemExit(main())
