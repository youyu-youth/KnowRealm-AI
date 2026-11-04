"""通过生产配置的真实日志出口验证字段，子进程隔离全局日志设置。"""

import json
import os
import re
import subprocess
import sys
from pathlib import Path

import pytest


@pytest.mark.parametrize("with_file", [False, True])
def test_production_logs_keep_diagnostics_and_exclude_unselected_fields(
    tmp_path: Path, with_file: bool
) -> None:
    script = r"""
import logging
import sys
from pathlib import Path
from loguru import logger
from app.core.logging import setup_logging

setup_logging(Path(sys.argv[1]) if len(sys.argv) > 1 else None)
logger.error(
    "chat_stream_failed",
    error_type="TypeError", error_code="CHAT_STREAM_FAILED",
    turn_id="turn-{one}\nnext", session_id="session-1", job_id=17,
    prompt="private-prompt", api_key="private-key", token="private-token",
    params={"secret": "private-params"}, request_id={"secret": "private-request"},
)
logger.bind(run_id="run-1", content="private-bound-content").warning("run_failed")
logging.getLogger("uvicorn.error").error(
    "standard_failed",
    extra={"error_type": "ValueError", "error_code": "TEST_ERROR",
           "request_id": "request-1", "prompt": "private-standard-prompt"},
)
logging.getLogger("sqlalchemy.engine").info("standard_info")
private_value = "private-local-value"
try:
    1 / 0
except ZeroDivisionError:
    logger.exception("trace_probe", error_code="TEST_TRACE")
logger.info("plain_event")
logger.remove()
"""
    result = subprocess.run(
        [sys.executable, "-c", script, *([str(tmp_path)] if with_file else [])],
        cwd=Path(__file__).resolve().parents[1],
        env={**os.environ, "PYTHONIOENCODING": "utf-8"},
        capture_output=True,
        text=True,
        encoding="utf-8",
        timeout=15,
        check=True,
    )
    outputs = [result.stderr]
    if with_file:
        outputs.append((tmp_path / "logs/backend.log").read_text(encoding="utf-8"))
    for output in outputs:
        output = re.sub(r"\x1b\[[0-9;]*m", "", output)
        lines = output.splitlines()
        failure = next(line for line in lines if " - chat_stream_failed" in line)
        assert json.loads(failure.split(" | diagnostics=", 1)[1]) == {
            "error_type": "TypeError",
            "error_code": "CHAT_STREAM_FAILED",
            "turn_id": "turn-{one}\nnext",
            "session_id": "session-1",
            "job_id": 17,
        }
        standard = next(line for line in lines if " - standard_failed" in line)
        assert json.loads(standard.split(" | diagnostics=", 1)[1]) == {
            "error_type": "ValueError",
            "error_code": "TEST_ERROR",
            "request_id": "request-1",
        }
        assert '"run_id": "run-1"' in output
        assert output.count(" - standard_info") == 1
        assert any(line.endswith(" - plain_event") for line in lines)
        assert "Traceback" in output and "ZeroDivisionError" in output
        assert "private-" not in output
        assert "Logging error" not in output
