CREATE TABLE at_scene (
    id CHAR(36) NOT NULL PRIMARY KEY,
    project_id CHAR(36) NOT NULL,
    name VARCHAR(100) NOT NULL,
    current_version INT NOT NULL,
    created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    INDEX idx_scene_project (project_id, created_at, id),
    CONSTRAINT fk_scene_project FOREIGN KEY (project_id) REFERENCES at_project(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE at_scene_revision (
    scene_id CHAR(36) NOT NULL,
    version INT NOT NULL,
    schema_version INT NOT NULL,
    content JSON NOT NULL,
    content_sha256 CHAR(64) NOT NULL,
    created_by BIGINT NOT NULL,
    created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (scene_id, version),
    CONSTRAINT fk_revision_scene FOREIGN KEY (scene_id) REFERENCES at_scene(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
