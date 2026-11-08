from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

ReferenceKind = Literal["knowledge_point", "quiz"]


class ObjectReference(BaseModel):
    model_config = ConfigDict(extra="forbid")

    kind: ReferenceKind
    object_id: UUID
    record_id: UUID
    title: str = Field(max_length=500)
    updated_at: datetime


class ReferenceText(BaseModel):
    model_config = ConfigDict(extra="forbid")
    text: Literal[""]


class ObjectReferenceNode(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str
    type: Literal["object_reference"]
    reference: ObjectReference
    children: list[ReferenceText] = Field(min_length=1, max_length=1)


class ObjectReferenceList(BaseModel):
    items: list[ObjectReference]
    truncated: bool


class ObjectReferencePreview(BaseModel):
    reference: ObjectReference
    record_title: str
    generation_status: Literal["DRAFT", "ACTIVE"]
    detail: str
    options: list[str]
    answered: bool
