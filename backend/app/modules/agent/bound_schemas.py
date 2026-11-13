"""单轮对象目标与显式材料；材料不授予关联读取或业务写权限。"""

from __future__ import annotations

from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.modules.learning_plan.draft_schemas import PlanDraftContent
from app.modules.workspace_document.digest_schemas import DigestRequest, DigestSnapshot
from app.modules.workspace_document.schemas import (
    DocumentEditSnapshot,
    DocumentEditTarget,
    DocumentReadSelection,
    DocumentReadSnapshot,
)


class BoundObject(BaseModel):
    model_config = ConfigDict(extra="forbid")
    object_type: Literal["PLAN_DRAFT"] = "PLAN_DRAFT"
    object_id: UUID
    revision: int = Field(ge=1)
    # 覆盖编辑稿/重生成的 16 阶段 × 每阶段 15 项。
    item_ids: list[UUID] = Field(default_factory=list[UUID], max_length=16 * 15)

    @model_validator(mode="after")
    def unique_items(self) -> BoundObject:
        if len(set(self.item_ids)) != len(self.item_ids):
            raise ValueError("duplicate items")
        return self


class BoundMaterial(BaseModel):
    model_config = ConfigDict(extra="forbid")
    source_id: str = Field(min_length=1, max_length=200)
    source_version: str = Field(min_length=1, max_length=128)
    offset: int = Field(default=0, ge=0)
    content: str | None = Field(default=None, min_length=1, max_length=16000)


class BoundInputRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    target: BoundObject | None = None
    document_target: DocumentEditTarget | None = None
    digest: DigestRequest | None = Field(default=None, exclude_if=lambda value: value is None)
    materials: list[BoundMaterial] = Field(default_factory=list[BoundMaterial], max_length=8)
    documents: list[DocumentReadSelection] = Field(
        default_factory=list[DocumentReadSelection], max_length=8
    )

    @model_validator(mode="after")
    def one_target(self) -> BoundInputRequest:
        if self.target and self.document_target:
            raise ValueError("每轮只能指定一个修改目标")
        if self.digest and (
            self.target
            or self.materials
            or self.documents
            or (self.digest.destination == "new") != (self.document_target is None)
            or (self.document_target and self.document_target.ranges)
        ):
            raise ValueError("总结须单独指定消息和目标稿件")
        return self


class BoundMaterialSnapshot(BaseModel):
    source_id: str
    source_version: str
    offset: int = 0
    title: str
    content: str


class BoundInputSnapshot(BaseModel):
    request_id: str
    target: BoundObject | None = None
    target_title: str | None = None
    target_content: PlanDraftContent | None = None
    document_target: DocumentEditSnapshot | None = None
    digest: DigestSnapshot | None = Field(default=None, exclude_if=lambda value: value is None)
    source_ids: list[str] = Field(default_factory=list[str])
    materials: list[BoundMaterialSnapshot] = Field(default_factory=list[BoundMaterialSnapshot])
    documents: list[DocumentReadSnapshot] = Field(default_factory=list[DocumentReadSnapshot])

    @model_validator(mode="after")
    def one_target(self) -> BoundInputSnapshot:
        if self.target and self.document_target:
            raise ValueError("每轮只能指定一个修改目标")
        return self
