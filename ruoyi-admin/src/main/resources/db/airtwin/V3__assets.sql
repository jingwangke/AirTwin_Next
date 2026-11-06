CREATE TABLE at_asset (
    id CHAR(36) NOT NULL PRIMARY KEY,
    project_id CHAR(36) NOT NULL,
    filename VARCHAR(200) NOT NULL,
    kind VARCHAR(32) NOT NULL,
    media_type VARCHAR(100) NOT NULL,
    byte_size BIGINT NOT NULL,
    sha256 CHAR(64) NOT NULL,
    content MEDIUMBLOB NOT NULL,
    created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    INDEX idx_asset_project (project_id, created_at, id),
    CONSTRAINT fk_asset_project FOREIGN KEY (project_id) REFERENCES at_project(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE at_revision_asset (
    scene_id CHAR(36) NOT NULL,
    version INT NOT NULL,
    asset_id CHAR(36) NOT NULL,
    PRIMARY KEY(scene_id, version, asset_id),
    CONSTRAINT fk_asset_revision FOREIGN KEY(scene_id,version) REFERENCES at_scene_revision(scene_id,version) ON DELETE CASCADE,
    CONSTRAINT fk_revision_asset FOREIGN KEY(asset_id) REFERENCES at_asset(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
