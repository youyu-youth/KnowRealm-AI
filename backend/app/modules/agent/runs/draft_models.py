"""批量计划的当前编辑稿及重新预览来源；批准和执行复用原提案账本。"""

from datetime import datetime
from uuid import uuid4

from sqlalchemy import ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, ISODateTime, utcnow


class BatchPlanDraft(Base):
    __tablename__ = "batch_plan_drafts"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
    proposal_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("agent_proposals.id"), unique=True
    )
    source_proposal_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("agent_proposals.id"), unique=True, default=None
    )
    revision: Mapped[int] = mapped_column(Integer, default=1)
    approved_revision: Mapped[int | None] = mapped_column(Integer, default=None)
    payload_json: Mapped[str] = mapped_column(Text)
    snapshot_json: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(ISODateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(ISODateTime, default=utcnow)
