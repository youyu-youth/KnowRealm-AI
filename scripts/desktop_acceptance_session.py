"""专用桌面调试构建的验收生命周期；不删除验收数据和日志。"""

import json
import os
import socket
import subprocess
from collections.abc import Generator
from contextlib import contextmanager
from pathlib import Path


@contextmanager
def native_session(
    executable: Path, config: Path, output: Path, cdp_port: int
) -> Generator[Path, None, None]:
    executable, config, output = executable.resolve(), config.resolve(), output.resolve()
    if not executable.is_file():
        raise ValueError(f"桌面程序不存在：{executable}")
    if config.name != "desktop.json" or config.parent.name == "ai.knowrealm.desktop":
        raise ValueError("必须使用专用调试构建的 desktop.json，不能使用正式应用配置")
    # 已有监听时不修改配置，也不连接其他验收或用户的浏览器。
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", cdp_port))
    output.mkdir(parents=True, exist_ok=False)
    data = output / "data"
    data.mkdir()
    config.parent.mkdir(parents=True, exist_ok=True)
    original = config.read_bytes() if config.exists() else None
    if original is not None:
        (output / "config-original.bin").write_bytes(original)
    temporary = json.dumps({"data_dir": str(data), "onboarded": True}).encode()
    state: dict[str, str | bool | int | None] = {
        "config": str(config),
        "original_existed": original is not None,
        "data": str(data),
        "pid": None,
        "stopped": False,
        "restored": False,
    }
    process = None
    try:
        config.write_bytes(temporary)
        env = dict(os.environ)
        env["WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS"] = (
            f"--remote-debugging-port={cdp_port} --remote-allow-origins=http://localhost"
        )
        env["WEBVIEW2_USER_DATA_FOLDER"] = str(output / "webview")
        with (
            (output / "native-out.log").open("w") as stdout,
            (output / "native-error.log").open("w") as stderr,
        ):
            process = subprocess.Popen(
                [str(executable)],
                cwd=executable.parent,
                env=env,
                stdout=stdout,
                stderr=stderr,
                creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0,
            )
            state["pid"] = process.pid
            yield data
    finally:
        try:
            if process is not None and process.poll() is None:
                if os.name == "nt":
                    subprocess.run(
                        ["taskkill", "/PID", str(process.pid), "/T", "/F"],
                        check=True,
                        capture_output=True,
                        creationflags=subprocess.CREATE_NO_WINDOW,
                    )
                else:
                    process.terminate()
                process.wait(timeout=10)
            state["stopped"] = True
            if config.read_bytes() != temporary:
                raise RuntimeError("验收配置已被其他操作改动；保留备份，停止自动恢复")
            if original is None:
                config.unlink()
            else:
                config.write_bytes(original)
            state["restored"] = (
                not config.exists() if original is None else config.read_bytes() == original
            )
        finally:
            (output / "environment.json").write_text(
                json.dumps(state, ensure_ascii=False, indent=2), encoding="utf-8"
            )
