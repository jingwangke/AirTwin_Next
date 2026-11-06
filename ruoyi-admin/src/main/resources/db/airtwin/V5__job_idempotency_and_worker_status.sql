ALTER TABLE at_job ADD request_key VARCHAR(64) NULL;
CREATE UNIQUE INDEX uq_job_request ON at_job(created_by, request_key);
CREATE TABLE at_worker_status (
    id VARCHAR(32) NOT NULL PRIMARY KEY,
    last_seen TIMESTAMP(3) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
