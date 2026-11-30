CREATE TABLE at_asset_import (
 id CHAR(36) NOT NULL PRIMARY KEY,project_id CHAR(36) NOT NULL,owner_id BIGINT NOT NULL,
 request_key VARCHAR(64) NOT NULL,filename VARCHAR(200) NOT NULL,byte_size BIGINT NOT NULL,
 state VARCHAR(24) NOT NULL DEFAULT 'UPLOADING',progress INT NOT NULL DEFAULT 0,
 sha256 CHAR(64) NULL,asset_id CHAR(36) NULL,storage_path VARCHAR(180) NULL,
 lease_token CHAR(36) NULL,lease_until TIMESTAMP(3) NULL,attempts INT NOT NULL DEFAULT 0,error_message VARCHAR(1000) NULL,
 created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
 UNIQUE KEY uq_import_request(owner_id,request_key),INDEX idx_import_queue(state,created_at,id),INDEX idx_import_project(project_id,created_at,id),
 CONSTRAINT fk_import_project FOREIGN KEY(project_id) REFERENCES at_project(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
ALTER TABLE at_city_map_entry ADD COLUMN storage_path VARCHAR(180) NULL;
CREATE TABLE at_capacity_slot (
 lane VARCHAR(16) NOT NULL,position INT NOT NULL,job_id CHAR(36) NULL,run_id CHAR(36) NULL,import_id CHAR(36) NULL,
 PRIMARY KEY(lane,position),
 CONSTRAINT fk_slot_job FOREIGN KEY(job_id) REFERENCES at_job(id) ON DELETE SET NULL,
 CONSTRAINT fk_slot_run FOREIGN KEY(run_id) REFERENCES at_agent_run(id) ON DELETE SET NULL,
 CONSTRAINT fk_slot_import FOREIGN KEY(import_id) REFERENCES at_asset_import(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
INSERT INTO at_capacity_slot(lane,position)
 SELECT lanes.lane,n.value FROM (SELECT 'COMPUTE' lane UNION ALL SELECT 'RADIO' UNION ALL SELECT 'AGENT' UNION ALL SELECT 'IMPORT') lanes
 CROSS JOIN (SELECT a.n+10*b.n+100*c.n value FROM
 (SELECT 0 n UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4 UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8 UNION ALL SELECT 9) a
 CROSS JOIN (SELECT 0 n UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4 UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8 UNION ALL SELECT 9) b
 CROSS JOIN (SELECT 0 n UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3) c) n;
-- Seed pre-existing active tasks, so enabling backpressure cannot ignore the old backlog.
UPDATE at_capacity_slot s JOIN (SELECT id,ROW_NUMBER() OVER(ORDER BY created_at,id)-1 pos FROM at_job WHERE state IN ('QUEUED','RUNNING','CANCEL_REQUESTED')) j ON s.lane='COMPUTE' AND s.position=j.pos SET s.job_id=j.id;
UPDATE at_capacity_slot s JOIN (SELECT id,ROW_NUMBER() OVER(ORDER BY created_at,id)-1 pos FROM at_job WHERE kind='RADIO_MAP' AND state IN ('QUEUED','RUNNING','CANCEL_REQUESTED')) j ON s.lane='RADIO' AND s.position=j.pos SET s.job_id=j.id;
UPDATE at_capacity_slot s JOIN (SELECT id,ROW_NUMBER() OVER(ORDER BY created_at,id)-1 pos FROM at_agent_run WHERE state NOT IN ('SUCCEEDED','FAILED','CANCELLED')) r ON s.lane='AGENT' AND s.position=r.pos SET s.run_id=r.id;
