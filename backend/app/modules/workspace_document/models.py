from datetime import datetime
from uuid import uuid4

from sqlalchemy import Boolean, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, ISODateTime, utcnow


class WorkspaceDocument(Base):
    __tablename__ = "workspace_documents"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
    request_id: Mapped[str] = mapped_column(String(128), unique=True)
    request_json: Mapped[str] = mapped_column(Text)
    title: Mapped[str] = mapped_column(String(200))
    body_json: Mapped[str] = mapped_column(Text)
    format_version: Mapped[int] = mapped_column(Integer, default=1)
    revision: Mapped[int] = mapped_column(Integer, default=1)
    course_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("courses.id", ondelete="SET NULL"), default=None
    )
    session_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("chat_sessions.id", ondelete="SET NULL"), default=None
    )
    created_at: Mapped[datetime] = mapped_column(ISODateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(ISODateTime, default=utcnow)
    deleted_at: Mapped[datetime | None] = mapped_column(ISODateTime, default=None)


class WorkspaceDocumentHistory(Base):
    __tablename__ = "workspace_document_history"

    document_id: Mapped[str] = mapped_column(
        ForeignKey("workspace_documents.id", ondelete="CASCADE"), primary_key=True
    )
    revision: Mapped[int] = mapped_column(Integer, primary_key=True)
    title: Mapped[str] = mapped_column(String(200))
    body_json: Mapped[str] = mapped_column(Text)
    format_version: Mapped[int] = mapped_column(Integer)
    reason: Mapped[str] = mapped_column(String(40))
    created_at: Mapped[datetime] = mapped_column(ISODateTime, default=utcnow)


class WorkspaceDocumentSession(Base):
    __tablename__ = "workspace_document_sessions"

    document_id: Mapped[str] = mapped_column(
        ForeignKey("workspace_documents.id", ondelete="CASCADE"), primary_key=True
    )
    session_id: Mapped[str] = mapped_column(
        ForeignKey("chat_sessions.id", ondelete="CASCADE"), primary_key=True
    )
    is_linked: Mapped[bool] = mapped_column(Boolean, default=True)


class WorkspaceDocumentRequest(Base):
    __tablename__ = "workspace_document_requests"

    request_id: Mapped[str] = mapped_column(String(128), primary_key=True)
    document_id: Mapped[str] = mapped_column(
        ForeignKey("workspace_documents.id", ondelete="CASCADE")
    )
    parameters_json: Mapped[str] = mapped_column(Text)
    result_json: Mapped[str] = mapped_column(Text)


class WorkspaceAnswerExcerpt(Base):
    __tablename__ = "workspace_answer_excerpts"

    # 来源身份保留在快照中，不随聊天或资料删除级联清理用户摘录。
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    request_json: Mapped[str] = mapped_column(Text)
    snapshot_json: Mapped[str] = mapped_column(Text)
