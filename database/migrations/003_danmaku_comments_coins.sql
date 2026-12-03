-- Additive migration: danmaku, comments and coins. Safe to run repeatedly.
USE media_platform;
CREATE TABLE IF NOT EXISTS danmaku (
 id BIGINT PRIMARY KEY AUTO_INCREMENT,video_id BIGINT NOT NULL,user_id BIGINT NOT NULL,
 offset_ms BIGINT NOT NULL,mode TINYINT NOT NULL DEFAULT 1,color VARCHAR(9) NOT NULL DEFAULT '',
 content VARCHAR(100) NOT NULL,create_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 INDEX ix_danmaku_video(video_id,offset_ms,id),INDEX ix_danmaku_user_time(user_id,create_time,id),
 FOREIGN KEY(video_id) REFERENCES video(id) ON DELETE CASCADE,
 FOREIGN KEY(user_id) REFERENCES `user`(id) ON DELETE CASCADE
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS `comment` (
 id BIGINT PRIMARY KEY AUTO_INCREMENT,video_id BIGINT NOT NULL,user_id BIGINT NOT NULL,
 parent_id BIGINT,content VARCHAR(500) NOT NULL,
 create_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 INDEX ix_comment_video(video_id,id),INDEX ix_comment_user_time(user_id,create_time,id),
 FOREIGN KEY(video_id) REFERENCES video(id) ON DELETE CASCADE,
 FOREIGN KEY(user_id) REFERENCES `user`(id) ON DELETE CASCADE,
 CONSTRAINT fk_comment_parent FOREIGN KEY(parent_id) REFERENCES `comment`(id) ON DELETE CASCADE
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS coin (
 id BIGINT PRIMARY KEY AUTO_INCREMENT,video_id BIGINT NOT NULL,user_id BIGINT NOT NULL,
 amount TINYINT NOT NULL DEFAULT 1,create_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE KEY uk_coin(user_id,video_id),INDEX ix_coin_video(video_id),
 FOREIGN KEY(video_id) REFERENCES video(id) ON DELETE CASCADE,
 FOREIGN KEY(user_id) REFERENCES `user`(id) ON DELETE CASCADE
) ENGINE=InnoDB;
