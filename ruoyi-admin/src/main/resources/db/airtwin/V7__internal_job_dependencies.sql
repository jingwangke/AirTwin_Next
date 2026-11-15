ALTER TABLE at_job ADD COLUMN internal_dependency BOOLEAN NOT NULL DEFAULT FALSE;

-- Older workbench submissions supplied a request key; generated coverage did not.
UPDATE at_job s JOIN at_job_dependency d ON d.source_job_id=s.id
SET s.internal_dependency=TRUE
WHERE s.kind='RADIO_MAP' AND s.request_key IS NULL;
