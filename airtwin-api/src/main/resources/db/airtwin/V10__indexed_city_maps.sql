ALTER TABLE at_asset ADD COLUMN indexed_map BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE at_city_map_entry (
    asset_id CHAR(36) NOT NULL,
    entry_name VARCHAR(80) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    content MEDIUMBLOB NOT NULL,
    PRIMARY KEY (asset_id, entry_name),
    CONSTRAINT fk_city_map_asset FOREIGN KEY (asset_id) REFERENCES at_asset(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
