CREATE TABLE learning_plan_drafts (
    id TEXT PRIMARY KEY,
    proposal_id TEXT NOT NULL UNIQUE REFERENCES agent_proposals(id),
    goal_id TEXT NOT NULL,
    base_plan_id TEXT,
    revision INTEGER NOT NULL CHECK (revision >= 1),
    approved_revision INTEGER,
    original_available INTEGER NOT NULL DEFAULT 1 CHECK (original_available IN (0, 1)),
    decision_reason TEXT CHECK (decision_reason IN ('DISCARDED', 'REPLACED')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
);

CREATE TABLE learning_plan_draft_revisions (
    id TEXT PRIMARY KEY,
    draft_id TEXT NOT NULL REFERENCES learning_plan_drafts(id),
    revision INTEGER NOT NULL CHECK (revision >= 1),
    payload_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    UNIQUE (draft_id, revision)
);
