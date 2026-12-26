"""文稿管理复用受控提交，历史不携带旧授权。"""

from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.agent.operations.registry import OperationLevel, OperationSpec, register_operation
from app.modules.library.schemas import ProposalType
from app.modules.workspace_document.schemas import (
    DocumentCopy,
    DocumentManagement,
    DocumentManagementResult,
    DocumentOperation,
    DocumentRestoreRevision,
)
from app.modules.workspace_document.service import WorkspaceDocumentService


async def apply_copy(
    session: AsyncSession, payload: DocumentCopy, _: str
) -> DocumentManagementResult:
    return await WorkspaceDocumentService.manage_core(
        session,
        str(payload.document_id),
        DocumentManagement(action="copy", **payload.model_dump(exclude={"document_id"})),
    )


async def apply_delete(
    session: AsyncSession, payload: DocumentOperation, _: str
) -> DocumentManagementResult:
    return await WorkspaceDocumentService.manage_core(
        session,
        str(payload.document_id),
        DocumentManagement(action="delete", **payload.model_dump(exclude={"document_id"})),
    )


async def apply_restore(
    session: AsyncSession, payload: DocumentOperation, _: str
) -> DocumentManagementResult:
    return await WorkspaceDocumentService.manage_core(
        session,
        str(payload.document_id),
        DocumentManagement(action="restore", **payload.model_dump(exclude={"document_id"})),
    )


async def apply_revision(
    session: AsyncSession, payload: DocumentRestoreRevision, _: str
) -> DocumentManagementResult:
    return await WorkspaceDocumentService.manage_core(
        session,
        str(payload.document_id),
        DocumentManagement(
            action="restore_revision", **payload.model_dump(exclude={"document_id"})
        ),
    )


register_operation(
    OperationSpec(
        action="copy_workspace_document",
        proposal_type=ProposalType.OP_DOCUMENT_COPY,
        level=OperationLevel.L1,
        payload_schema=DocumentCopy,
        result_schema=DocumentManagementResult,
        applier=apply_copy,
        target_resolver=lambda p: ("workspace_document", str(p.document_id)),
        undo_reason="副本可从工作稿列表独立删除",
    )
)
register_operation(
    OperationSpec(
        action="delete_workspace_document",
        proposal_type=ProposalType.OP_DOCUMENT_DELETE,
        level=OperationLevel.L3,
        payload_schema=DocumentOperation,
        result_schema=DocumentManagementResult,
        applier=apply_delete,
        target_resolver=lambda p: ("workspace_document", str(p.document_id)),
        undo_reason="可从已删除列表恢复工作稿",
    )
)
register_operation(
    OperationSpec(
        action="restore_workspace_document",
        proposal_type=ProposalType.OP_DOCUMENT_RESTORE,
        level=OperationLevel.L1,
        payload_schema=DocumentOperation,
        result_schema=DocumentManagementResult,
        applier=apply_restore,
        target_resolver=lambda p: ("workspace_document", str(p.document_id)),
        undo_reason="恢复仅作用于文稿，不恢复旧授权或来源权限",
    )
)
register_operation(
    OperationSpec(
        action="restore_workspace_document_revision",
        proposal_type=ProposalType.OP_DOCUMENT_RESTORE_REVISION,
        level=OperationLevel.L3,
        payload_schema=DocumentRestoreRevision,
        result_schema=DocumentManagementResult,
        applier=apply_revision,
        target_resolver=lambda p: ("workspace_document", str(p.document_id)),
        undo_reason="恢复前的当前稿保留在历史中，可再次恢复",
    )
)
