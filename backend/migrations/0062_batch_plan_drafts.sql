CREATE TABLE batch_plan_drafts (
    id TEXT PRIMARY KEY,
    proposal_id TEXT NOT NULL UNIQUE REFERENCES agent_proposals(id),
    revision INTEGER NOT NULL DEFAULT 1 CHECK (revision > 0),
    approved_revision INTEGER,
    payload_json TEXT NOT NULL,
    snapshot_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
