-- Keep completed operation audits when their target scene is deleted.
ALTER TABLE at_agent_run DROP FOREIGN KEY fk_agent_scene;
ALTER TABLE at_agent_run MODIFY scene_id CHAR(36) NULL, MODIFY scene_version INT NULL,
 ADD COLUMN operation JSON NULL, ADD COLUMN operation_result JSON NULL;
