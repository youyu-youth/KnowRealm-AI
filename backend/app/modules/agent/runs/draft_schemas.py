"""批量编辑稿只开放计划项，不接收授权或执行状态。"""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.modules.agent.runs.schemas import (
    MAX_BATCH_PLAN_ITEMS,
    BatchPlanItemPayload,
    BatchPlanPayload,
    BatchPlanSnapshot,
)
from app.modules.library.schemas import ProposalStatus


class BatchDraftSave(BaseModel):
    model_config = ConfigDict(extra="forbid")

    base_revision: int = Field(ge=1)
    items: list[BatchPlanItemPayload] = Field(min_length=1, max_length=MAX_BATCH_PLAN_ITEMS)

    @field_validator("items")
    @classmethod
    def reject_null(cls, items: list[BatchPlanItemPayload]) -> list[BatchPlanItemPayload]:
        if any(getattr(item, name) is None for item in items for name in item.model_fields_set):
            raise ValueError("编辑稿不接受显式 null，请省略不修改的字段")
        return items


class BatchDraftOut(BaseModel):
    id: str
    proposal_id: str
    revision: int
    approved_revision: int | None
    proposal_status: ProposalStatus
    error_code: str | None
    payload: BatchPlanPayload
    snapshot: BatchPlanSnapshot
    saved_at: datetime
    source_proposal_id: str | None = None


class BatchRepreviewRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    intent: Literal["NEW", "EXTEND"]
    run_id: str | None = Field(default=None, pattern=r"^[0-9a-fA-F-]{36}$")
    base_plan_version: int | None = Field(default=None, ge=1)
