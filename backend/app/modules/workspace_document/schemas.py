import json
from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, JsonValue, StringConstraints, field_validator

DocumentTitle = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)
]


class WorkspaceDocumentCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    request_id: str = Field(
        min_length=1, max_length=128, description="稳定请求身份，重试保持相同值"
    )
    title: DocumentTitle = Field(description="工作稿标题，不按标题去重")
    course_id: UUID | None = Field(default=None, description="明确要求关联的课程，可不归课程")
    session_id: UUID | None = Field(default=None, description="明确要求关联的对话，可独立存在")


class WorkspaceDocumentSave(BaseModel):
    model_config = ConfigDict(extra="forbid")

    base_revision: int = Field(ge=1)
    title: DocumentTitle
    format_version: Literal[1]
    body: list[dict[str, JsonValue]] = Field(min_length=1, max_length=10000)

    @field_validator("body")
    @classmethod
    def validate_body(cls, body: list[dict[str, JsonValue]]) -> list[dict[str, JsonValue]]:
        if len(json.dumps(body, ensure_ascii=False).encode("utf-8")) > 2_000_000:
            raise ValueError("工作稿正文不能超过 2 MB")
        if any("text" in node for node in body):
            raise ValueError("正文顶层必须是元素节点")
        # 校验 Slate 树的结构，未知类型和属性原样保留，不按当前插件白名单裁剪。
        pending: list[JsonValue] = list(body)
        ids: set[str] = set()
        while pending:
            node = pending.pop()
            if not isinstance(node, dict):
                raise ValueError("正文节点必须是对象")
            if isinstance(node.get("text"), str):
                if "children" in node:
                    raise ValueError("文字节点不能同时包含子节点")
                continue
            children = node.get("children")
            node_id = node.get("id")
            if (
                not isinstance(children, list)
                or not children
                or not isinstance(node_id, str)
                or not node_id
                or not isinstance(node.get("type"), str)
            ):
                raise ValueError("正文元素需要稳定身份和子节点")
            if node_id in ids:
                raise ValueError("正文节点身份不能重复")
            ids.add(node_id)
            pending.extend(children)
        return body


class WorkspaceDocumentOut(BaseModel):
    id: str
    title: str
    body: list[dict[str, JsonValue]]
    format_version: int
    revision: int
    course_id: str | None
    session_id: str | None
    created_at: datetime
    updated_at: datetime


class WorkspaceDocumentCreated(BaseModel):
    document_id: str
    revision: int
