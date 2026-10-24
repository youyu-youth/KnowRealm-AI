"""计划人工编辑稿及不可变修订；原提案和执行授权仍由提案框架管理。"""

from datetime import datetime
from uuid import uuid4

from sqlalchemy import Boolean, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, ISODateTime, utcnow


class LearningPlanDraft(Base):
    __tablename__ = "learning_plan_drafts"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
    proposal_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("agent_proposals.id"), unique=True
    )
    goal_id: Mapped[str] = mapped_column(String(36))
    base_plan_id: Mapped[str | None] = mapped_column(String(36), default=None)
    revision: Mapped[int] = mapped_column(Integer, default=1)
    approved_revision: Mapped[int | None] = mapped_column(Integer, default=None)
    original_available: Mapped[bool] = mapped_column(Boolean, default=True)
    decision_reason: Mapped[str | None] = mapped_column(String(20), default=None)
    created_at: Mapped[datetime] = mapped_column(ISODateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(ISODateTime, default=utcnow)
    deleted_at: Mapped[datetime | None] = mapped_column(ISODateTime, default=None)


class LearningPlanDraftRevision(Base):
    __tablename__ = "learning_plan_draft_revisions"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
    draft_id: Mapped[str] = mapped_column(String(36), ForeignKey("learning_plan_drafts.id"))
    revision: Mapped[int] = mapped_column(Integer)
    payload_json: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(ISODateTime, default=utcnow)
