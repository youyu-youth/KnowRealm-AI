"""用临时配置和替代进程检查验收环境恢复，不启动用户应用。"""

import json
import os
import socket
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

from desktop_acceptance_session import native_session


class NativeSessionTest(unittest.TestCase):
    def setUp(self) -> None:
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.executable = self.root / "dedicated.exe"
        self.executable.touch()
        self.config = self.root / "test-app" / "desktop.json"
        self.config.parent.mkdir()
        self.original = b'{"data_dir":"original", "onboarded":false}\r\n'
        self.config.write_bytes(self.original)
        self.output = self.root / "run"

    def test_launch_failure_restores_exact_original_config(self) -> None:
        with patch("desktop_acceptance_session.subprocess.Popen", side_effect=OSError("launch")):
            with self.assertRaisesRegex(OSError, "launch"):
                with native_session(self.executable, self.config, self.output, 0):
                    self.fail("启动失败不应执行场景")
        self.assertEqual(self.config.read_bytes(), self.original)
        self.assertTrue(json.loads((self.output / "environment.json").read_text())["restored"])

    def test_scenario_failure_stops_only_owned_process_and_restores(self) -> None:
        process = Mock(pid=12345)
        process.poll.return_value = None
        with (
            patch("desktop_acceptance_session.subprocess.Popen", return_value=process),
            patch("desktop_acceptance_session.subprocess.run") as stop,
        ):
            with self.assertRaisesRegex(RuntimeError, "scenario"):
                with native_session(self.executable, self.config, self.output, 0) as data:
                    self.assertEqual(Path(json.loads(self.config.read_bytes())["data_dir"]), data)
                    raise RuntimeError("scenario")
        if os.name == "nt":
            self.assertEqual(stop.call_args.args[0], ["taskkill", "/PID", "12345", "/T", "/F"])
        else:
            process.terminate.assert_called_once()
        process.wait.assert_called_once_with(timeout=10)
        self.assertEqual(self.config.read_bytes(), self.original)
        self.assertTrue((self.output / "data").is_dir())

    def test_new_config_is_removed_after_session(self) -> None:
        self.config.unlink()
        process = Mock(pid=12345)
        process.poll.return_value = 0
        with patch("desktop_acceptance_session.subprocess.Popen", return_value=process):
            with native_session(self.executable, self.config, self.output, 0):
                pass
        self.assertFalse(self.config.exists())

    def test_busy_port_leaves_config_untouched(self) -> None:
        with socket.socket() as occupied:
            occupied.bind(("127.0.0.1", 0))
            occupied.listen()
            with self.assertRaises(OSError):
                with native_session(
                    self.executable, self.config, self.output, occupied.getsockname()[1]
                ):
                    self.fail("占用端口不应启动")
        self.assertEqual(self.config.read_bytes(), self.original)
        self.assertFalse(self.output.exists())

    def test_external_config_change_is_preserved(self) -> None:
        process = Mock(pid=12345)
        process.poll.return_value = 0
        with patch("desktop_acceptance_session.subprocess.Popen", return_value=process):
            with self.assertRaisesRegex(RuntimeError, "其他操作"):
                with native_session(self.executable, self.config, self.output, 0):
                    self.config.write_bytes(b"external change")
        self.assertEqual(self.config.read_bytes(), b"external change")
        self.assertEqual((self.output / "config-original.bin").read_bytes(), self.original)

    def test_stop_failure_keeps_temporary_config_and_reports_incomplete_cleanup(self) -> None:
        process = Mock(pid=12345)
        process.poll.return_value = None
        process.wait.side_effect = subprocess.TimeoutExpired("dedicated.exe", 10)
        with (
            patch("desktop_acceptance_session.subprocess.Popen", return_value=process),
            patch("desktop_acceptance_session.subprocess.run"),
        ):
            with self.assertRaises(subprocess.TimeoutExpired):
                with native_session(self.executable, self.config, self.output, 0):
                    pass
        self.assertNotEqual(self.config.read_bytes(), self.original)
        state = json.loads((self.output / "environment.json").read_text())
        self.assertFalse(state["stopped"])
        self.assertFalse(state["restored"])


if __name__ == "__main__":
    unittest.main()
