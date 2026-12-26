from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, JsonValue, field_validator

from app.modules.agent.schemas import ChatCitationOut


class AnswerExcerptCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    request_id: UUID
    session_id: UUID
    message_id: UUID
    expected_content: str = Field(min_length=1, max_length=2_000_000)
    # 选区是用户显式提供的显示文本快照，不把富文本重新解析成另一份原文。
    selection: str | None = Field(default=None, min_length=1, max_length=100_000)


class AnswerExcerptOut(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str
    session_id: str
    message_id: str
    turn_id: str | None
    content_version: str
    content: str
    is_selection: bool
    citations: list[ChatCitationOut]
    source_ids: list[str]


class AnswerReferenceNode(BaseModel):
    id: str
    type: Literal["answer_reference"]
    excerpt: AnswerExcerptOut
    children: list[dict[str, JsonValue]]

    @field_validator("children")
    @classmethod
    def validate_children(cls, children: list[dict[str, JsonValue]]) -> list[dict[str, JsonValue]]:
        if children != [{"text": ""}] and any("text" in child for child in children):
            raise ValueError("回答摘录正文需要使用段落等块")
        return children


class AnswerCitationStatus(BaseModel):
    citation: ChatCitationOut
    available: bool


class AnswerSourceOut(BaseModel):
    session_id: str
    message_id: str
    content_version: str
    available: bool
    content: str | None
    citations: list[AnswerCitationStatus]
