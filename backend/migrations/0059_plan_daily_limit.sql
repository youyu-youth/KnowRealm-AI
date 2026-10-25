ALTER TABLE learning_plans ADD COLUMN daily_limit_minutes INTEGER
    CHECK (daily_limit_minutes IS NULL OR daily_limit_minutes BETWEEN 1 AND 1440);
