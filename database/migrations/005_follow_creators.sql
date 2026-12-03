-- Additive migration: creator follows, custom follower base and co-created videos. Safe to run repeatedly.
USE media_platform;
CREATE TABLE IF NOT EXISTS `follow` (
 follower_id BIGINT NOT NULL,followee_id BIGINT NOT NULL,
 create_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(follower_id,followee_id),
 INDEX ix_follow_followee(followee_id,create_time),
 CONSTRAINT fk_follow_follower FOREIGN KEY(follower_id) REFERENCES `user`(id) ON DELETE CASCADE,
 CONSTRAINT fk_follow_followee FOREIGN KEY(followee_id) REFERENCES `user`(id) ON DELETE CASCADE
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS user_profile (
 user_id BIGINT PRIMARY KEY,
 follower_boost INT NOT NULL DEFAULT 0,
 update_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
 CONSTRAINT fk_profile_user FOREIGN KEY(user_id) REFERENCES `user`(id) ON DELETE CASCADE
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS video_creator (
 video_id BIGINT NOT NULL,user_id BIGINT NOT NULL,sort_order INT NOT NULL DEFAULT 1,
 PRIMARY KEY(video_id,user_id),
 INDEX ix_video_creator_user(user_id,video_id),
 CONSTRAINT fk_creator_video FOREIGN KEY(video_id) REFERENCES video(id) ON DELETE CASCADE,
 CONSTRAINT fk_creator_user FOREIGN KEY(user_id) REFERENCES `user`(id) ON DELETE CASCADE
) ENGINE=InnoDB;
INSERT IGNORE INTO video_creator(video_id,user_id,sort_order) SELECT v.id,v.user_id,1 FROM video v;
