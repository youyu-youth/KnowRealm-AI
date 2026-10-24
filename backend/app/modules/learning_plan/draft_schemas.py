"""人工计划编辑稿的公开契约；稳定身份只存在于编辑稿，不扩大模型工具参数。"""

from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_serializer

from app.modules.learning_plan.schemas import PlanConfirmItem, serialize_plan_time


class PlanDraftEditItem(PlanConfirmItem):
    draft_item_id: UUID | None = None


class PlanDraftEditPhase(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str = Field(min_length=1, max_length=60)
    items: list[PlanDraftEditItem] = Field(min_length=1, max_length=15)


class PlanDraftContent(BaseModel):
    model_config = ConfigDict(extra="forbid")

    goal_id: UUID
    phases: list[PlanDraftEditPhase] = Field(min_length=1, max_length=8)

    def business_payload(self) -> dict[str, object]:
        return self.model_dump(
            mode="json", exclude={"phases": {"__all__": {"items": {"__all__": {"draft_item_id"}}}}}
        )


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
    saved_at: datetime

    @field_serializer("saved_at")
    def serialize_saved_at(self, value: datetime) -> str:
        return serialize_plan_time(value)
