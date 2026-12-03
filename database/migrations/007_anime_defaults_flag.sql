-- Additive migration: one-time flag so bundled default anime rules seed exactly
-- once per account. Deleting all rules afterwards must not resurrect them.
-- Safe to run repeatedly.
USE media_platform;

SET @col := (SELECT COUNT(*) FROM information_schema.COLUMNS
 WHERE TABLE_SCHEMA='media_platform' AND TABLE_NAME='user' AND COLUMN_NAME='anime_defaults_seeded');
SET @sql := IF(@col=0, 'ALTER TABLE `user` ADD COLUMN anime_defaults_seeded BOOLEAN NOT NULL DEFAULT FALSE', 'SELECT 1');
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;