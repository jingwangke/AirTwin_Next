CREATE TABLE at_agent_conversation (
 id CHAR(36) NOT NULL PRIMARY KEY,
 project_id CHAR(36) NOT NULL,
 owner_id BIGINT NOT NULL,
 title VARCHAR(160) NOT NULL,
 created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 deleted_at TIMESTAMP(3) NULL,
 INDEX idx_agent_chat_owner(owner_id,project_id,updated_at),
 CONSTRAINT fk_agent_chat_project FOREIGN KEY(project_id) REFERENCES at_project(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT INTO at_agent_conversation(id,project_id,owner_id,title,created_at,updated_at,deleted_at)
 SELECT id,project_id,owner_id,LEFT(JSON_UNQUOTE(JSON_EXTRACT(request_json,'$.message')),160),created_at,updated_at,deleted_at FROM at_agent_run;
ALTER TABLE at_agent_run ADD COLUMN conversation_id CHAR(36) NULL,ADD COLUMN turn_number INT NOT NULL DEFAULT 1;
UPDATE at_agent_run SET conversation_id=id;
ALTER TABLE at_agent_run MODIFY conversation_id CHAR(36) NOT NULL,
 ADD UNIQUE KEY uq_agent_chat_turn(conversation_id,turn_number),
 ADD CONSTRAINT fk_agent_run_chat FOREIGN KEY(conversation_id) REFERENCES at_agent_conversation(id) ON DELETE CASCADE;
