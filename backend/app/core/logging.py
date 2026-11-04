import json
import logging
import sys
from pathlib import Path
from typing import TYPE_CHECKING

from loguru import logger

if TYPE_CHECKING:
    from loguru import HandlerConfig, Record

DIAGNOSTIC_FIELDS = (
    "error_type",
    "error_code",
    "request_id",
    "session_id",
    "turn_id",
    "run_id",
    "job_id",
    "record_id",
    "operation_id",
    "proposal_id",
    "execution_id",
    "tool",
)


def diagnostic_format(record: "Record") -> str:
    fields = {
        key: value
        for key in DIAGNOSTIC_FIELDS
        if isinstance(value := record["extra"].get(key), (str, int, float, bool))
    }
    record["extra"]["_diagnostics"] = (
        " | diagnostics=" + json.dumps(fields, ensure_ascii=False) if fields else ""
    )
    return (
        "<green>{time:YYYY-MM-DD HH:mm:ss.SSS}</green> | <level>{level: <8}</level> | "
        "<cyan>{name}</cyan>:<cyan>{function}</cyan>:<cyan>{line}</cyan> - "
        "<level>{message}</level>{extra[_diagnostics]}\n{exception}"
    )


class InterceptHandler(logging.Handler):
    def emit(self, record: logging.LogRecord) -> None:
        try:
            level = logger.level(record.levelname).name
        except ValueError:
            level = str(record.levelno)
        fields = {key: record.__dict__[key] for key in DIAGNOSTIC_FIELDS if key in record.__dict__}
        logger.bind(**fields).opt(exception=record.exc_info).log(level, record.getMessage())


def setup_logging(data_dir: Path | None = None) -> None:
    handler = InterceptHandler()
    logging.basicConfig(handlers=[handler], level=0, force=True)
    for name in ("uvicorn", "uvicorn.error", "uvicorn.access", "sqlalchemy.engine"):
        named = logging.getLogger(name)
        named.handlers = [handler]
        named.propagate = False
    sinks: list[HandlerConfig] = [
        {
            "sink": sys.stderr,
            "level": "INFO",
            "format": diagnostic_format,
            "backtrace": False,
            "diagnose": False,
        }
    ]
    if data_dir is not None:
        logs_dir = data_dir / "logs"
        logs_dir.mkdir(parents=True, exist_ok=True)
        sinks.append(
            {
                "sink": logs_dir / "backend.log",
                "level": "INFO",
                "format": diagnostic_format,
                "backtrace": False,
                "diagnose": False,
                "rotation": "10 MB",
                "retention": 5,
                "encoding": "utf-8",
            }
        )
    logger.configure(handlers=sinks)
