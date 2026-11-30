ALTER TABLE at_agent_run
 ADD COLUMN runtime_json JSON NULL,
 ADD COLUMN runtime_seq INT NOT NULL DEFAULT 0,
 ADD COLUMN execution_round INT NOT NULL DEFAULT 0;

CREATE TABLE at_agent_span (
 run_id CHAR(36) NOT NULL,
 execution_round INT NOT NULL,
 seq INT NOT NULL,
 kind VARCHAR(24) NOT NULL,
 name VARCHAR(64) NOT NULL,
 status VARCHAR(24) NOT NULL,
 started_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 ended_at TIMESTAMP(3) NULL,
 duration_ms BIGINT NOT NULL DEFAULT 0,
 prompt_tokens BIGINT NOT NULL DEFAULT 0,
 completion_tokens BIGINT NOT NULL DEFAULT 0,
 tokens_known BOOLEAN NOT NULL DEFAULT TRUE,
 estimated_cost DECIMAL(18,8) NULL,
 currency VARCHAR(8) NULL,
 error_code VARCHAR(64) NULL,
 PRIMARY KEY(run_id,execution_round,seq),
 CONSTRAINT fk_agent_span FOREIGN KEY(run_id) REFERENCES at_agent_run(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE at_agent_worker (
 id CHAR(36) NOT NULL PRIMARY KEY,
 last_seen TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 INDEX idx_agent_worker_seen(last_seen)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
