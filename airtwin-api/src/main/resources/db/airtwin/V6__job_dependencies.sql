CREATE TABLE at_job_dependency (
    job_id CHAR(36) NOT NULL PRIMARY KEY,
    source_job_id CHAR(36) NOT NULL,
    INDEX idx_job_dependency_source (source_job_id),
    CONSTRAINT fk_dependency_job FOREIGN KEY (job_id) REFERENCES at_job(id) ON DELETE CASCADE,
    CONSTRAINT fk_dependency_source FOREIGN KEY (source_job_id) REFERENCES at_job(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
