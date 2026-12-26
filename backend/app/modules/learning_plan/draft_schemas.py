"""人工计划编辑稿的公开契约；稳定身份只存在于编辑稿，不扩大模型工具参数。"""

from datetime import date, datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_serializer, field_validator

from app.modules.learning_plan.schemas import (
    PlanRegenerateItem,
    clean_plan_text,
    serialize_plan_time,
)
from app.modules.library.schemas import ProposalStatus


class PlanDraftEditItem(PlanRegenerateItem):
    draft_item_id: UUID | None = None
    client_item_id: UUID | None = None


class PlanDraftEditPhase(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str = Field(min_length=1, max_length=60)
    items: list[PlanDraftEditItem] = Field(min_length=1, max_length=15)

    @field_validator("title")
    @classmethod
    def clean_title(cls, value: str) -> str:
        return clean_plan_text(value, "阶段标题不能为空白")


class PlanDraftContent(BaseModel):
    model_config = ConfigDict(extra="forbid")

    goal_id: UUID
    daily_limit_minutes: int | None = Field(default=None, ge=1, le=1440)
    clear_daily_limit: bool = False
    phases: list[PlanDraftEditPhase] = Field(min_length=1, max_length=16)

    def business_payload(self, *, regenerate: bool = False) -> dict[str, object]:
        result = self.model_dump(
            mode="json",
            exclude={
                "clear_daily_limit": True,
                "phases": {"__all__": {"items": {"__all__": {"draft_item_id", "client_item_id"}}}},
            },
        )

        if regenerate:
            result["clear_daily_limit"] = self.daily_limit_minutes is None
        return result


class PlanDraftSave(BaseModel):
    model_config = ConfigDict(extra="forbid")

    base_revision: int = Field(ge=1)
    payload: PlanDraftContent


class PlanDraftRestore(BaseModel):
    model_config = ConfigDict(extra="forbid")

    base_revision: int = Field(ge=1)
    restore_revision: int = Field(ge=1)


class PlanDraftOut(BaseModel):
    id: str
    proposal_id: str
    goal_id: str
    base_plan_id: str | None
    revision: int
    approved_revision: int | None
    original_available: bool = True
    decision_reason: Literal["DISCARDED", "REPLACED"] | None
    proposal_status: str
    payload: PlanDraftContent
    inherited_locked_item_ids: list[str] = Field(default_factory=list)
    saved_at: datetime

    @field_serializer("saved_at")
    def serialize_saved_at(self, value: datetime) -> str:
        return serialize_plan_time(value)


class PlanDraftReference(BaseModel):
    id: str
    title: str


class PlanDraftReferences(BaseModel):
    records: list[PlanDraftReference]
    concepts: list[PlanDraftReference]
    truncated: bool


class PlanDraftItemChange(BaseModel):
    model_config = ConfigDict(extra="forbid")

    draft_item_id: UUID = Field(description="本轮目标中任务的稳定身份，不能使用数组位置")
    title: str | None = Field(default=None, min_length=1, max_length=200, description="任务名称")
    content: str | None = Field(default=None, min_length=1, max_length=200, description="任务内容")
    scheduled_date: date | None = Field(default=None, description="新的安排日期")
    estimated_minutes: int | None = Field(default=None, ge=1, le=600, description="任务分钟数")
    reason: str | None = Field(default=None, min_length=1, max_length=300, description="安排理由")


class PlanDraftChangePayload(BaseModel):
    model_config = ConfigDict(extra="forbid")

    turn_id: UUID
    draft_id: UUID
    base_revision: int = Field(ge=1)
    item_ids: list[UUID]
    payload: PlanDraftContent


class PlanDraftChangeResult(BaseModel):
    draft_id: str
    proposal_id: str
    goal_id: str
    base_revision: int
    revision: int


class PlanDraftChangeOut(BaseModel):
    id: str
    title: str | None = None
    status: ProposalStatus
    error_code: str | None
    change: PlanDraftChangePayload
    base: PlanDraftContent
    current: PlanDraftOut | None
    cancelled: bool
    result: PlanDraftChangeResult | None
