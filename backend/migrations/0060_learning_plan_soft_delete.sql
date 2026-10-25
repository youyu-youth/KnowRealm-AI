ALTER TABLE learning_plans ADD COLUMN deleted_at TEXT;

DROP INDEX idx_learning_plans_one_active;
CREATE UNIQUE INDEX idx_learning_plans_one_active
    ON learning_plans(goal_id)
    WHERE status = 'ACTIVE' AND deleted_at IS NULL;
