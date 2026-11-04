"""测试入口只使用临时进程验证状态和诊断，不运行产品服务。"""

import json
import subprocess
import sys
import time
from pathlib import Path

import pytest

from scripts import run_tests
from scripts.run_tests import run


@pytest.mark.parametrize("exit_code", [0, 7])
def test_runner_keeps_command_exit_and_live_output(tmp_path: Path, exit_code: int) -> None:
    output = tmp_path / "result"
    command = [sys.executable, "-u", "-c", f"print('case-id'); raise SystemExit({exit_code})"]
    assert run(command, tmp_path, output, 10) == exit_code
    metadata = json.loads((output / "result.json").read_text(encoding="utf-8"))
    assert metadata["status"] == ("PASSED" if exit_code == 0 else "FAILED")
    assert metadata["exit_code"] == exit_code and metadata["command"] == command
    assert metadata["elapsed_seconds"] >= 0 and metadata["finished_at"]
    assert metadata["commit"] and metadata["dirty_worktree"] in (True, False)
    assert "case-id" in (output / "tests.log").read_text(encoding="utf-8")


@pytest.mark.parametrize(
    ("width", "count", "truncated"),
    [(500, 1, False), (501, 1, True), (390, 20, False), (400, 20, True), (20000, 41, True)],
)
def test_failure_summary_limits_keep_full_log(
    tmp_path: Path, capsys: pytest.CaptureFixture[str], width: int, count: int, truncated: bool
) -> None:
    output = tmp_path / "summary"
    command = [
        sys.executable,
        "-u",
        "-c",
        f"print(('文' * {width} + '\\n') * {count} + 'last-error'); raise SystemExit(7)",
    ]
    assert run(command, tmp_path, output, 10) == 7
    console = capsys.readouterr().out.split("\n", 2)[2]
    summary = console.split("摘要已截断，完整日志：", 1)[0]
    assert max(len(line) for line in summary.splitlines()) <= 500
    assert len(summary.rstrip("\n")) <= 8000
    assert summary.endswith("last-error\n")
    assert ("摘要已截断，完整日志：" in console) is truncated
    if truncated:
        assert "…" in summary and str(output / "tests.log") in console
    expected = ("文" * width + "\n") * count + "last-error\n"
    assert (output / "tests.log").read_text(encoding="utf-8") == expected
    if not truncated:
        assert summary == expected


def test_runner_timeout_keeps_diagnostics_and_stops_its_child(tmp_path: Path) -> None:
    output = tmp_path / "timeout"
    child = [sys.executable, "-u", "-c", "import time; print('hanging-child'); time.sleep(60)"]
    script = (
        "import subprocess, time; "
        f"child=subprocess.Popen({child!r}); "
        "print(child.pid, flush=True); time.sleep(60)"
    )
    assert run([sys.executable, "-u", "-c", script], tmp_path, output, 2) == 124
    metadata = json.loads((output / "result.json").read_text(encoding="utf-8"))
    assert metadata["status"] == "TIMED_OUT" and metadata["exit_code"] != 0
    lines = (output / "tests.log").read_text(encoding="utf-8").splitlines()
    assert "hanging-child" in lines
    if sys.platform == "win32":
        pid = next(line for line in lines if line.isdigit())
        listing = subprocess.check_output(["tasklist", "/FI", f"PID eq {pid}", "/FO", "CSV"])
        assert f'"{pid}"'.encode() not in listing


def test_runner_start_failure_is_not_a_test_failure(tmp_path: Path) -> None:
    output = tmp_path / "missing"
    assert run([str(tmp_path / "missing-command")], tmp_path, output, 10) == 1
    metadata = json.loads((output / "result.json").read_text(encoding="utf-8"))
    assert metadata["status"] == "START_FAILED" and metadata["exit_code"] is None


def test_slow_test_dumps_stack_without_becoming_a_failure(tmp_path: Path) -> None:
    fixture = tmp_path / "test_slow_fixture.py"
    fixture.write_text("import time\ndef test_slow():\n    time.sleep(0.4)\n", encoding="utf-8")
    output = tmp_path / "stack"
    command = [
        sys.executable,
        "-u",
        "-m",
        "pytest",
        "-vv",
        "-o",
        "faulthandler_timeout=0.1",
        str(fixture),
    ]
    assert run(command, tmp_path, output, 30) == 0
    log = (output / "tests.log").read_text(encoding="utf-8")
    assert "Timeout" in log and "test_slow_fixture.py" in log and "PASSED" in log


def test_all_runs_sequentially_and_keeps_failure(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    commands: list[list[str]] = []

    def execute(command: list[str], cwd: Path, output: Path, timeout: float) -> int:
        commands.append(command)
        return 7 if len(commands) == 1 else 0

    def find_pnpm(name: str) -> str:
        return "pnpm"

    monkeypatch.setattr(sys, "argv", ["run_tests", "all"])
    monkeypatch.setattr(run_tests.shutil, "which", find_pnpm)
    monkeypatch.setattr(run_tests, "run", execute)
    monkeypatch.setattr(run_tests, "lock_path", lambda: tmp_path / "tests.lock")
    monkeypatch.setattr(run_tests, "ROOT", tmp_path)
    assert run_tests.main() == 7
    assert len(commands) == 2 and "--maxWorkers=1" in commands[0]
    assert "pytest" in commands[1] and "faulthandler_timeout=120" in commands[1]


def test_runner_rejects_concurrent_run_and_releases_after_exit(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    path = tmp_path / "tests.lock"
    monkeypatch.setattr(run_tests, "lock_path", lambda: path)
    monkeypatch.setattr(run_tests, "ROOT", tmp_path)
    monkeypatch.setattr(sys, "argv", ["run_tests", "backend"])
    calls: list[list[str]] = []

    def execute(command: list[str], cwd: Path, output: Path, timeout: float) -> int:
        calls.append(command)
        return 0

    monkeypatch.setattr(run_tests, "run", execute)
    child = subprocess.Popen(
        [
            sys.executable,
            "-u",
            "-c",
            "import time; from filelock import FileLock; "
            f"lock=FileLock({str(path)!r}, preserve_lock_file=True); "
            "lock.acquire(); print('locked', flush=True); time.sleep(60)",
        ],
        stdout=subprocess.PIPE,
    )
    try:
        assert child.stdout is not None and child.stdout.readline().strip() == b"locked"
        with pytest.raises(SystemExit) as error:
            run_tests.main()
        assert error.value.code == 2 and not calls
    finally:
        run_tests.stop(child)
        if child.stdout is not None:
            child.stdout.close()
    # 崩溃释放的是 OS 锁；残留锁文件不能阻止下一次运行。
    assert path.exists()
    assert run_tests.main() == 0 and len(calls) == 1


def test_runner_missing_pnpm_keeps_exit_code_two(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    def missing_pnpm(name: str) -> None:
        return None

    monkeypatch.setattr(run_tests, "lock_path", lambda: tmp_path / "tests.lock")
    monkeypatch.setattr(run_tests.shutil, "which", missing_pnpm)
    monkeypatch.setattr(sys, "argv", ["run_tests", "frontend"])
    assert run_tests.main() == 2


def test_runner_lock_is_shared_by_worktrees(tmp_path: Path) -> None:
    repository = tmp_path / "repo"
    subprocess.run(["git", "init", str(repository)], check=True, capture_output=True)
    subprocess.run(
        [
            "git",
            "-C",
            str(repository),
            "-c",
            "user.name=test",
            "-c",
            "user.email=test@example.com",
            "commit",
            "--allow-empty",
            "-m",
            "base",
        ],
        check=True,
        capture_output=True,
    )
    worktree = tmp_path / "worktree"
    subprocess.run(
        ["git", "-C", str(repository), "worktree", "add", "--detach", str(worktree)],
        check=True,
        capture_output=True,
    )
    with pytest.MonkeyPatch.context() as patch:
        patch.setattr(run_tests, "ROOT", repository)
        primary = run_tests.lock_path()
        patch.setattr(run_tests, "ROOT", worktree)
        assert run_tests.lock_path() == primary


@pytest.mark.parametrize(
    "argv", [["all", "test.py"], ["frontend", "test&command"], ["backend", "--timeout", "nan"]]
)
def test_runner_rejects_changed_conditions(
    monkeypatch: pytest.MonkeyPatch, argv: list[str]
) -> None:
    monkeypatch.setattr(sys, "argv", ["run_tests", *argv])
    with pytest.raises(SystemExit) as error:
        run_tests.main()
    assert error.value.code == 2


@pytest.mark.parametrize("interrupted", [False, True])
def test_pytest_progress_keeps_failed_cases_and_unfinished_teardown(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, interrupted: bool
) -> None:
    fixture = tmp_path / "test_progress.py"
    fixture.write_text(
        "import os, pytest\n"
        "def test_pass(): pass\n"
        "def test_fail(): assert False\n"
        "@pytest.mark.skip(reason='fixture')\n"
        "def test_skip(): pass\n"
        "@pytest.fixture\n"
        "def cleanup():\n"
        "    yield\n"
        f"    {'os._exit(9)' if interrupted else 'pass'}\n"
        "def test_teardown(cleanup): pass\n"
        "def test_remaining(): pass\n",
        encoding="utf-8",
    )
    monkeypatch.setenv("PYTHONPATH", str(run_tests.ROOT / "backend"))
    monkeypatch.setenv("PYTEST_DISABLE_PLUGIN_AUTOLOAD", "1")
    output = tmp_path / "progress"
    command = [
        sys.executable,
        "-m",
        "pytest",
        "-p",
        "scripts.run_tests",
        "-vv",
        "--rootdir",
        str(tmp_path),
        str(fixture),
    ]
    assert run(command, tmp_path, output, 20) == (9 if interrupted else 1)
    report = run_tests.inspect_run(output)
    assert report["collection_complete"] is True
    assert report["collected_count"] == 5
    assert report["completed_count"] == (3 if interrupted else 5)
    assert report["remaining"] == (
        ["test_progress.py::test_teardown", "test_progress.py::test_remaining"]
        if interrupted
        else []
    )
    assert report["observed_status"] == "FAILED"
    assert "PASSED" in (output / "tests.log").read_text(encoding="utf-8")


def test_progress_does_not_guess_remaining_when_collection_fails(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    fixture = tmp_path / "test_broken.py"
    fixture.write_text("raise RuntimeError('collection failed')\n", encoding="utf-8")
    monkeypatch.setenv("PYTHONPATH", str(run_tests.ROOT / "backend"))
    monkeypatch.setenv("PYTEST_DISABLE_PLUGIN_AUTOLOAD", "1")
    output = tmp_path / "collection-failed"
    assert (
        run(
            [sys.executable, "-m", "pytest", "-p", "scripts.run_tests", str(fixture)],
            tmp_path,
            output,
            20,
        )
        == 2
    )
    report = run_tests.inspect_run(output)
    assert report["collection_complete"] is False and report["remaining"] is None


def test_status_reads_live_progress_and_detects_killed_runner(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    fixture = tmp_path / "test_killed.py"
    marker = tmp_path / "ready"
    fixture.write_text(
        "import time\nfrom pathlib import Path\n"
        "def test_finished(): pass\n"
        "def test_running():\n"
        f"    Path({str(marker)!r}).touch()\n"
        "    time.sleep(60)\n"
        "def test_later(): pass\n",
        encoding="utf-8",
    )
    output = tmp_path / "killed"
    command = [
        sys.executable,
        "-m",
        "pytest",
        "-p",
        "scripts.run_tests",
        "--rootdir",
        str(tmp_path),
        str(fixture),
    ]
    monkeypatch.setenv("PYTHONPATH", str(run_tests.ROOT / "backend"))
    monkeypatch.setenv("PYTEST_DISABLE_PLUGIN_AUTOLOAD", "1")
    child = subprocess.Popen(
        [
            sys.executable,
            "-c",
            "from pathlib import Path; from scripts.run_tests import run; "
            f"run({command!r}, Path({str(tmp_path)!r}), Path({str(output)!r}), 30)",
        ],
        stdout=subprocess.DEVNULL,
        start_new_session=sys.platform != "win32",
    )
    try:
        deadline = time.monotonic() + 15
        while not marker.exists() and child.poll() is None and time.monotonic() < deadline:
            time.sleep(0.02)
        assert marker.exists(), (output / "tests.log").read_text(encoding="utf-8")
        live = run_tests.inspect_run(output)
        assert live["runner_alive"] is True and live["child_alive"] is True
        assert live["completed_count"] == 1 and live["remaining_count"] == 2
    finally:
        run_tests.stop(child)
    assert run_tests.process_alive(child.pid) is False
    with (output / "completed.jsonl").open("a", encoding="utf-8") as stream:
        stream.write('"test_killed.py::test_finished"\n"partial')
    original = (output / "result.json").read_bytes()
    report = run_tests.inspect_run(output)
    assert report["observed_status"] == "INCOMPLETE"
    assert report["completed_count"] == 1
    assert report["remaining"] == ["test_killed.py::test_running", "test_killed.py::test_later"]
    assert (output / "result.json").read_bytes() == original


def test_status_missing_progress_is_unknown_and_all_lists_unstarted_suite(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    frontend = tmp_path / "frontend"
    frontend.mkdir()
    run_tests.write_json(tmp_path / "plan.json", ["frontend", "backend"])
    run_tests.write_json(frontend / "result.json", {"status": "RUNNING", "commit": "base"})
    monkeypatch.setattr(run_tests, "ROOT", tmp_path.parent)
    monkeypatch.setattr(sys, "argv", ["run_tests", "status", tmp_path.name])
    monkeypatch.setattr(run_tests, "lock_path", lambda: pytest.fail("status must not acquire lock"))
    assert run_tests.main() == 0
    report = json.loads((frontend / "continuation.json").read_text(encoding="utf-8"))
    assert report["remaining"] is None
    assert report["runner_alive"] is None and report["child_alive"] is None
    assert "backend: NOT_STARTED" in capsys.readouterr().out


def test_frontend_reporter_tracks_files_using_native_callbacks(tmp_path: Path) -> None:
    reporter = (run_tests.ROOT / "apps/desktop/scripts/test-progress-reporter.mjs").as_uri()
    script = (
        f"import Reporter from {json.dumps(reporter)};\n"
        "const r = new Reporter();\n"
        "r.onInit({config:{root:process.cwd()}});\n"
        "r.onTestRunStart([{moduleId:process.cwd()+'/first.test.ts'},"
        "{moduleId:process.cwd()+'/unfinished.test.ts'}]);\n"
        "r.onTestModuleEnd({moduleId:process.cwd()+'/first.test.ts'});\n"
    )
    output = tmp_path / "frontend"
    assert run(["node", "--input-type=module", "-e", script], tmp_path, output, 15) == 0
    report = run_tests.inspect_run(output)
    assert report["unit"] == "file" and report["completed_count"] == 1
    assert report["remaining"] == ["unfinished.test.ts"]


def test_status_rejects_missing_record(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(sys, "argv", ["run_tests", "status", str(tmp_path)])
    with pytest.raises(SystemExit) as error:
        run_tests.main()
    assert error.value.code == 2
