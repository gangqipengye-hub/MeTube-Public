-- Additive migration: independent cloud music tracks. Safe to run repeatedly.
USE media_platform;
CREATE TABLE IF NOT EXISTS music (
 id BIGINT PRIMARY KEY AUTO_INCREMENT,user_id BIGINT NOT NULL,
 title VARCHAR(120) NOT NULL,artist VARCHAR(80) NOT NULL DEFAULT '',
 file_name VARCHAR(255) NOT NULL,file_path VARCHAR(255) NOT NULL UNIQUE,
 file_size BIGINT NOT NULL,file_type VARCHAR(64) NOT NULL,
 upload_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 INDEX ix_music_uploaded(upload_time,id),INDEX ix_music_user(user_id),
 FOREIGN KEY(user_id) REFERENCES `user`(id) ON DELETE RESTRICT
) ENGINE=InnoDB;
