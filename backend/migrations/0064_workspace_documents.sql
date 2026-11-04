CREATE TABLE workspace_documents (
    id TEXT PRIMARY KEY,
    request_id TEXT NOT NULL UNIQUE,
    request_json TEXT NOT NULL,
    title TEXT NOT NULL,
    body_json TEXT NOT NULL,
    format_version INTEGER NOT NULL DEFAULT 1,
    revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
    course_id TEXT REFERENCES courses(id) ON DELETE SET NULL,
    session_id TEXT REFERENCES chat_sessions(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
);
CREATE INDEX idx_workspace_documents_session ON workspace_documents(session_id);
