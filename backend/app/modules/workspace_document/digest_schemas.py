"""对话总结的明确范围、冻结输入与持久结果。"""

from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator

from app.modules.agent.schemas import ChatCitationOut
from app.modules.workspace_document.schemas import DocumentTextChange, DocumentTitle

DigestParagraph = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=8000)
]


class DigestRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    message_ids: list[UUID] = Field(min_length=1, max_length=100)
    destination: Literal["new", "append", "organize"] = "new"

    @field_validator("message_ids")
    @classmethod
    def unique_messages(cls, ids: list[UUID]) -> list[UUID]:
        if len(set(ids)) != len(ids):
            raise ValueError("每条消息只可选择一次")
        return ids


class DigestMessage(BaseModel):
    message_id: UUID
    version: str
    role: Literal["USER", "ASSISTANT"]
    content: str
    created_at: datetime
    citations: list[ChatCitationOut]


class DigestSnapshot(DigestRequest):
    messages: list[DigestMessage]


class DigestOutput(BaseModel):
    """模型只提交正文建议。身份、来源和授权由程序处理。"""

    model_config = ConfigDict(extra="forbid")

    title: DocumentTitle | None = Field(default=None, description="新稿标题，仅新稿需要")
    paragraphs: list[DigestParagraph] = Field(
        default_factory=list[DigestParagraph],
        max_length=60,
        description="总结段落，仅新稿和追加使用",
    )
    changes: list[DocumentTextChange] = Field(
        default_factory=list[DocumentTextChange],
        max_length=100,
        description="仅整理已有稿时提交文字修改",
    )


class DigestSourceMessage(BaseModel):
    message_id: UUID
    version: str
    role: Literal["USER", "ASSISTANT"]
    created_at: datetime
    available: bool
    error_code: str | None = None
    citations: list[ChatCitationOut]


class DocumentDigestSources(BaseModel):
    turn_id: str
    session_id: str
    revision: int
    messages: list[DigestSourceMessage]
