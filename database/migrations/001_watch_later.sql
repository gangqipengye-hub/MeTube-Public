-- Additive migration: safe to run again; preserves existing videos and users.
USE media_platform;
CREATE TABLE IF NOT EXISTS watch_later (
 id BIGINT PRIMARY KEY AUTO_INCREMENT,user_id BIGINT NOT NULL,video_id BIGINT NOT NULL,
 create_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE KEY uk_watch_later(user_id,video_id),INDEX ix_watch_later_time(user_id,create_time,id),
 FOREIGN KEY(user_id) REFERENCES `user`(id) ON DELETE CASCADE,
 FOREIGN KEY(video_id) REFERENCES video(id) ON DELETE CASCADE
) ENGINE=InnoDB;
