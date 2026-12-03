-- Additive migration: user-created playlists. Safe to run repeatedly.
USE media_platform;
CREATE TABLE IF NOT EXISTS playlist (
 id BIGINT PRIMARY KEY AUTO_INCREMENT,user_id BIGINT NOT NULL,
 name VARCHAR(60) NOT NULL,description VARCHAR(500) NOT NULL DEFAULT '',
 create_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 update_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
 UNIQUE KEY uk_playlist_name(user_id,name),
 CONSTRAINT fk_playlist_user FOREIGN KEY(user_id) REFERENCES `user`(id) ON DELETE CASCADE
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS playlist_item (
 id BIGINT PRIMARY KEY AUTO_INCREMENT,playlist_id BIGINT NOT NULL,video_id BIGINT NOT NULL,
 sort_order INT NOT NULL DEFAULT 1,
 create_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE KEY uk_playlist_item(playlist_id,video_id),
 INDEX ix_playlist_order(playlist_id,sort_order,id),
 CONSTRAINT fk_playlist_item_list FOREIGN KEY(playlist_id) REFERENCES playlist(id) ON DELETE CASCADE,
 CONSTRAINT fk_playlist_item_video FOREIGN KEY(video_id) REFERENCES video(id) ON DELETE CASCADE
) ENGINE=InnoDB;
