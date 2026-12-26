CREATE TABLE workspace_document_history (
    document_id TEXT NOT NULL REFERENCES workspace_documents(id) ON DELETE CASCADE,
    revision INTEGER NOT NULL,
    title TEXT NOT NULL,
    body_json TEXT NOT NULL,
    format_version INTEGER NOT NULL,
    reason TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (document_id, revision)
);

CREATE TABLE workspace_document_sessions (
    document_id TEXT NOT NULL REFERENCES workspace_documents(id) ON DELETE CASCADE,
    session_id TEXT NOT NULL REFERENCES chat_sessions(id) ON DELETE CASCADE,
    is_linked INTEGER NOT NULL DEFAULT 1 CHECK (is_linked IN (0, 1)),
    PRIMARY KEY (document_id, session_id)
);

CREATE TABLE workspace_document_requests (
    request_id TEXT PRIMARY KEY,
    document_id TEXT NOT NULL REFERENCES workspace_documents(id) ON DELETE CASCADE,
    parameters_json TEXT NOT NULL,
    result_json TEXT NOT NULL
);
