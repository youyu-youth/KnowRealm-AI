"""按保存修订定位可编辑文字，业务节点和格式属性不进入修改载荷。"""

import json
from collections.abc import Iterator
from typing import cast

from pydantic import JsonValue, ValidationError
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.workspace_document.schemas import (
    DocumentEditFragment,
    DocumentEditPreview,
    DocumentEditSnapshot,
    DocumentEditTarget,
    DocumentReadSelection,
    DocumentTextChange,
    DocumentTextRange,
    WorkspaceDocumentOut,
    WorkspaceDocumentSave,
)
from app.modules.workspace_document.service import WorkspaceDocumentService
from app.shared.errors import CodedHTTPException

# 只进入 Plate 支持的文字元素，跳过业务、公式及未知节点。
TEXT_ELEMENTS = frozenset(
    (
        "p",
        "h1",
        "h2",
        "h3",
        "h4",
        "h5",
        "h6",
        "blockquote",
        "ul",
        "ol",
        "li",
        "lic",
        "code_block",
        "code_line",
        "a",
        "table",
        "tr",
        "td",
        "th",
    )
)


def invalid_selection(detail: str) -> CodedHTTPException:
    return CodedHTTPException(
        code="WORKSPACE_DOCUMENT_SELECTION_INVALID", status_code=422, detail=detail
    )


def text_children(
    nodes: list[dict[str, JsonValue]],
) -> Iterator[tuple[tuple[str, int], dict[str, JsonValue]]]:
    for node in nodes:
        kind = node.get("type")
        if kind == "answer_reference":
            yield from text_children(cast(list[dict[str, JsonValue]], node["children"]))
            continue
        if not isinstance(kind, str) or kind not in TEXT_ELEMENTS:
            continue
        identity = cast(str, node["id"])
        children = cast(list[dict[str, JsonValue]], node["children"])
        for index, child in enumerate(children):
            if isinstance(child.get("text"), str):
                yield (identity, index), child
            else:
                yield from text_children([child])


async def freeze_document_edit(
    session: AsyncSession, target: DocumentEditTarget
) -> DocumentEditSnapshot:
    document = await WorkspaceDocumentService.get(session, str(target.document_id))
    if document.revision != target.revision or document.format_version != 1:
        raise CodedHTTPException(
            code="WORKSPACE_DOCUMENT_REVISION_CONFLICT",
            status_code=409,
            detail="工作稿已变化，请重新选择修改范围",
        )
    leaves = dict(text_children(json.loads(document.body_json)))
    selection = await WorkspaceDocumentService.read_selection(
        session,
        DocumentReadSelection(
            document_id=target.document_id,
            revision=target.revision,
            node_ids=list(dict.fromkeys(r.node_id for r in target.ranges)),
        ),
        references_only=True,
    )
    requested = {(r.node_id, r.child_index): r for r in target.ranges}
    if len(requested) != len(target.ranges) or not requested.keys() <= leaves.keys():
        raise invalid_selection("只能修改指定修订中的可编辑文字，且每段文字只可选择一次")
    ranges = (
        [requested[address] for address in leaves if address in requested]
        if requested
        else [DocumentTextRange(node_id=node_id, child_index=index) for node_id, index in leaves]
    )
    fragments: list[DocumentEditFragment] = []
    for part in ranges:
        address = (part.node_id, part.child_index)
        leaf = leaves[address]
        text = cast(str, leaf["text"])
        end = len(text) if part.end is None else part.end
        if not 0 <= part.start <= end <= len(text) or (part.end is not None and end == part.start):
            raise invalid_selection("选区不属于指定修订")
        fragments.append(DocumentEditFragment(**part.model_dump(), text=text[part.start : end]))
    if not fragments:
        raise invalid_selection("当前稿件没有可编辑文字")
    return DocumentEditSnapshot(
        **target.model_dump(),
        title=selection.title,
        fragments=fragments,
        source_ids=selection.source_ids,
        reference_context=(selection.content or None) if not target.ranges else None,
    )


def preview_document_changes(
    snapshot: DocumentEditSnapshot, changes: list[DocumentTextChange]
) -> list[DocumentEditPreview]:
    fragments = {(p.node_id, p.child_index): p.text for p in snapshot.fragments}
    seen: set[tuple[str, int]] = set()
    result: list[DocumentEditPreview] = []
    for change in changes:
        address = (change.node_id, change.child_index)
        if address in seen or address not in fragments:
            raise invalid_selection("修改超出已选文字范围或重复指定同一段文字")
        seen.add(address)
        before = fragments[address]
        if before != change.text:
            result.append(DocumentEditPreview(**change.model_dump(), before=before))
    if not result:
        raise invalid_selection("建议没有实际文字变化")
    return result


def edit_document_body(
    document: WorkspaceDocumentOut,
    snapshot: DocumentEditSnapshot,
    changes: list[DocumentEditPreview],
) -> WorkspaceDocumentSave:
    parts = {(p.node_id, p.child_index): p for p in snapshot.fragments}
    leaves = dict(text_children(document.body))
    for change in changes:
        address = (change.node_id, change.child_index)
        part = parts.get(address)
        leaf = leaves.get(address)
        if part is None or leaf is None:
            raise invalid_selection("建议无法定位到所选文字")
        text = cast(str, leaf["text"])
        if text[part.start : part.end] != change.before or part.text != change.before:
            raise invalid_selection("建议与选区原文不一致")
        leaf["text"] = (
            text[: part.start] + change.text + (text[part.end :] if part.end is not None else "")
        )
    try:
        return WorkspaceDocumentSave(
            base_revision=snapshot.revision,
            title=document.title,
            body=document.body,
            format_version=1,
        )
    except ValidationError as exc:
        raise invalid_selection("修改后的正文超出工作稿限制") from exc
