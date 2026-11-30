ALTER TABLE at_job
    ADD COLUMN record_id CHAR(36) NULL,
    ADD COLUMN run_number INT UNSIGNED NOT NULL DEFAULT 1,
    ADD UNIQUE KEY uq_job_record_run (record_id, run_number);
