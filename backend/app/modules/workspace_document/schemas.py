import json
from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    JsonValue,
    StringConstraints,
    field_validator,
    model_validator,
)

from app.modules.library.schemas import ProposalStatus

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
            if node.get("type") == "answer_reference":
                from app.modules.workspace_document.excerpt_schemas import AnswerReferenceNode

                AnswerReferenceNode.model_validate(node)
            if node.get("type") == "object_reference":
                from app.modules.workspace_document.reference_schemas import ObjectReferenceNode

                ObjectReferenceNode.model_validate(node)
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
    deleted_at: datetime | None = None
    ai_edit: bool = False


class WorkspaceDocumentCreated(BaseModel):
    document_id: str
    revision: int


class DocumentListQuery(BaseModel):
    scope: Literal["CURRENT", "ALL", "DELETED"] = "CURRENT"
    session_id: UUID | None = None
    query: str = Field(default="", max_length=200)
    offset: int = Field(default=0, ge=0)
    limit: int = Field(default=30, ge=1, le=100)


class DocumentSummary(BaseModel):
    id: str
    title: str
    revision: int
    course_id: str | None
    updated_at: datetime
    deleted_at: datetime | None


class DocumentListOut(BaseModel):
    items: list[DocumentSummary]
    total: int


class DocumentHistorySummary(BaseModel):
    revision: int
    title: str
    reason: str
    created_at: datetime


class DocumentManagement(BaseModel):
    model_config = ConfigDict(extra="forbid")

    request_id: str = Field(min_length=1, max_length=128)
    base_revision: int = Field(ge=1)
    action: Literal["copy", "delete", "restore", "restore_revision", "checkpoint", "link", "unlink"]
    revision: int | None = Field(default=None, ge=1)
    title: DocumentTitle | None = None
    session_id: UUID | None = None

    @model_validator(mode="after")
    def require_action_parameters(self) -> "DocumentManagement":
        if (self.action == "restore_revision") != (self.revision is not None):
            raise ValueError("仅恢复历史时必须指定 revision")
        if self.action in ("link", "unlink") and self.session_id is None:
            raise ValueError("关联操作需要明确 session_id")
        if self.title is not None and self.action != "copy":
            raise ValueError("只有副本可以指定新标题")
        if self.session_id is not None and self.action not in ("copy", "link", "unlink"):
            raise ValueError("此操作不接受 session_id")
        return self


class DocumentManagementResult(WorkspaceDocumentCreated):
    action: str
    deleted: bool


class DocumentReadSelection(BaseModel):
    model_config = ConfigDict(extra="forbid")

    document_id: UUID
    revision: int = Field(ge=1)
    node_ids: list[str] = Field(default_factory=list[str], max_length=100)
    start: int = Field(default=0, ge=0)
    end: int | None = Field(default=None, ge=1)

    @model_validator(mode="after")
    def valid_range(self) -> "DocumentReadSelection":
        if self.end is not None and self.end <= self.start:
            raise ValueError("选区结束必须在起点之后")
        if len(set(self.node_ids)) != len(self.node_ids):
            raise ValueError("节点身份不能重复")
        return self


class DocumentReadSnapshot(DocumentReadSelection):
    title: str
    content: str
    source_ids: list[str] = Field(default_factory=list[str])


class DocumentTextAddress(BaseModel):
    model_config = ConfigDict(extra="forbid")

    node_id: str = Field(min_length=1, description="正文元素的稳定身份")
    child_index: int = Field(ge=0, description="元素下直接文字节点的位置")


class DocumentTextRange(DocumentTextAddress):
    start: int = Field(default=0, ge=0)
    end: int | None = Field(default=None, ge=1)


class DocumentEditTarget(BaseModel):
    model_config = ConfigDict(extra="forbid")

    document_id: UUID
    revision: int = Field(ge=1)
    ranges: list[DocumentTextRange] = Field(default_factory=list[DocumentTextRange], max_length=100)


class DocumentEditFragment(DocumentTextRange):
    text: str


class DocumentEditSnapshot(DocumentEditTarget):
    title: str
    fragments: list[DocumentEditFragment]
    source_ids: list[str]
    reference_context: str | None = None


class DocumentTextChange(DocumentTextAddress):
    text: str = Field(max_length=2_000_000, description="替换所选文字的纯文本，空串表示删除文字")


class DocumentEditPreview(DocumentTextChange):
    before: str


class DocumentChangePayload(BaseModel):
    model_config = ConfigDict(extra="forbid")

    turn_id: UUID
    document_id: UUID
    base_revision: int = Field(ge=1)
    title: DocumentTitle
    changes: list[DocumentEditPreview] = Field(default_factory=list[DocumentEditPreview])
    append_paragraphs: list[str] | None = Field(
        default=None, exclude_if=lambda value: value is None
    )

    @model_validator(mode="after")
    def one_change_kind(self) -> "DocumentChangePayload":
        if bool(self.changes) == bool(self.append_paragraphs):
            raise ValueError("请选择文字修改或追加段落")
        return self


class DocumentChangeOut(BaseModel):
    change: DocumentChangePayload
    status: ProposalStatus
    error_code: str | None
    cancelled: bool
    conflicted: bool
    result: WorkspaceDocumentCreated | None


class DocumentOperation(BaseModel):
    model_config = ConfigDict(extra="forbid")
    document_id: UUID = Field(description="明确的工作稿身份")
    base_revision: int = Field(ge=1, description="实际当前修订，变化后需重新发起")
    request_id: str = Field(min_length=1, max_length=128, description="稳定请求身份")


class DocumentCopy(DocumentOperation):
    title: DocumentTitle | None = None
    session_id: UUID | None = None


class DocumentRestoreRevision(DocumentOperation):
    revision: int = Field(ge=1, description="历史列表中保留的修订")
