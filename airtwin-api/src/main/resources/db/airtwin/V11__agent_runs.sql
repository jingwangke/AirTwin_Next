CREATE TABLE at_agent_run (
 id CHAR(36) NOT NULL PRIMARY KEY,
 project_id CHAR(36) NOT NULL,
 owner_id BIGINT NOT NULL,
 scene_id CHAR(36) NOT NULL,
 scene_version INT NOT NULL,
 request_key VARCHAR(64) NOT NULL,
 request_json JSON NOT NULL,
 state VARCHAR(32) NOT NULL DEFAULT 'QUEUED',
 proposal JSON NULL,
 proposal_hash CHAR(64) NULL,
 job_id CHAR(36) NULL,
 answer TEXT NULL,
 error_message VARCHAR(1000) NULL,
 attempts INT NOT NULL DEFAULT 0,
 lease_token CHAR(36) NULL,
 lease_until TIMESTAMP(3) NULL,
 created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
 UNIQUE KEY uq_agent_request(owner_id,request_key),
 INDEX idx_agent_queue(state,created_at,id),
 INDEX idx_agent_project(project_id,created_at,id),
 CONSTRAINT fk_agent_project FOREIGN KEY(project_id) REFERENCES at_project(id) ON DELETE CASCADE,
 CONSTRAINT fk_agent_scene FOREIGN KEY(scene_id,scene_version) REFERENCES at_scene_revision(scene_id,version) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE at_agent_step (
 id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
 run_id CHAR(36) NOT NULL,
 name VARCHAR(64) NOT NULL,
 payload JSON NOT NULL,
 created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 INDEX idx_agent_step(run_id,id),
 CONSTRAINT fk_agent_step FOREIGN KEY(run_id) REFERENCES at_agent_run(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
