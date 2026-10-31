ALTER TABLE batch_plan_drafts ADD COLUMN source_proposal_id TEXT REFERENCES agent_proposals(id);
CREATE UNIQUE INDEX uq_batch_plan_repreview_source ON batch_plan_drafts(source_proposal_id);
