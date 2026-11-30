-- Persist submission channel independently from agent history retention and caller request keys.
ALTER TABLE at_job ADD COLUMN submission_source VARCHAR(16) NOT NULL DEFAULT 'PLATFORM';
UPDATE at_job j JOIN at_agent_run r ON r.job_id=j.id AND r.project_id=j.project_id AND r.owner_id=j.created_by
SET j.submission_source='AGENT';
