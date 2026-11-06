-- Adopt the Phase 2a table without removing existing project rows.
CREATE TABLE IF NOT EXISTS at_project (
    id CHAR(36) NOT NULL PRIMARY KEY,
    owner_id BIGINT NOT NULL,
    name VARCHAR(100) NOT NULL,
    description VARCHAR(2000) NOT NULL DEFAULT '',
    created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    INDEX idx_project_owner_created (owner_id, created_at, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
