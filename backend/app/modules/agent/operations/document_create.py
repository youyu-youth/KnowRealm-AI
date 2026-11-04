"""空白工作稿创建复用受控 Operation，正文由确定性程序产生。"""

from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.agent.operations.registry import OperationLevel, OperationSpec, register_operation
from app.modules.library.schemas import ProposalType
from app.modules.workspace_document.schemas import WorkspaceDocumentCreate, WorkspaceDocumentCreated
from app.modules.workspace_document.service import WorkspaceDocumentService


async def apply_document_create(
    session: AsyncSession, payload: WorkspaceDocumentCreate, _execution_id: str
) -> WorkspaceDocumentCreated:
    document = await WorkspaceDocumentService.create_core(session, payload)
    return WorkspaceDocumentCreated(document_id=document.id, revision=document.revision)


CREATE_DOCUMENT_ACTION = "create_workspace_document"


register_operation(
    OperationSpec(
        action=CREATE_DOCUMENT_ACTION,
        proposal_type=ProposalType.OP_DOCUMENT_CREATE,
        level=OperationLevel.L1,
        payload_schema=WorkspaceDocumentCreate,
        result_schema=WorkspaceDocumentCreated,
        applier=apply_document_create,
        submission_validator=WorkspaceDocumentService.validate_links,
        undo_reason="工作稿保留为独立文稿，本期不提供自动撤销创建",
    )
)
