-- Shared immutable video bytes; video IDs and all dependent rows remain unchanged.
-- Do not run an old application binary against a library after sharing is enabled.
USE media_platform;
SET @idx := (SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA='media_platform' AND TABLE_NAME='video' AND INDEX_NAME='ix_video_file_path');
SET @sql := IF(@idx=0, 'CREATE INDEX ix_video_file_path ON video(file_path)', 'SELECT 1');
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;
SET @idx := (SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA='media_platform' AND TABLE_NAME='video' AND INDEX_NAME='file_path' AND NON_UNIQUE=0);
SET @sql := IF(@idx>0, 'ALTER TABLE video DROP INDEX file_path', 'SELECT 1');
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;
CREATE TABLE IF NOT EXISTS video_storage_guard (
 id TINYINT PRIMARY KEY
) ENGINE=InnoDB;
INSERT IGNORE INTO video_storage_guard(id) VALUES(1);
CREATE TABLE IF NOT EXISTS video_storage_retired (
 id BIGINT PRIMARY KEY AUTO_INCREMENT,
 owner_id BIGINT NOT NULL,
 file_path VARCHAR(255) NOT NULL UNIQUE,
 file_size BIGINT NOT NULL,
 content_sha256 CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 INDEX ix_retired_owner(owner_id,id)
) ENGINE=InnoDB;
