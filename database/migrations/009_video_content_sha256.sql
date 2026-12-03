-- Additive, idempotent: fingerprints for new uploads only; do not rewrite existing media.
USE media_platform;
SET @col := (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA='media_platform' AND TABLE_NAME='video' AND COLUMN_NAME='content_sha256');
SET @sql := IF(@col=0, 'ALTER TABLE video ADD COLUMN content_sha256 CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL', 'SELECT 1');
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;
SET @idx := (SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA='media_platform' AND TABLE_NAME='video' AND INDEX_NAME='ix_video_owner_sha256');
SET @sql := IF(@idx=0, 'CREATE INDEX ix_video_owner_sha256 ON video(user_id,content_sha256)', 'SELECT 1');
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;
