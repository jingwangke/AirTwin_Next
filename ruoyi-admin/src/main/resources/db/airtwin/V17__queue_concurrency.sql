CREATE TABLE at_compute_worker (
 id VARCHAR(64) NOT NULL PRIMARY KEY,
 radio_capable BOOLEAN NOT NULL DEFAULT FALSE,
 last_seen TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 INDEX idx_compute_worker_seen(last_seen,radio_capable)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE INDEX idx_job_owner_active ON at_job(created_by,state);
CREATE INDEX idx_job_expired_lease ON at_job(state,lease_until);
CREATE INDEX idx_agent_owner_active ON at_agent_run(owner_id,state);
CREATE INDEX idx_agent_expired_lease ON at_agent_run(state,lease_until);
