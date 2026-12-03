-- MySQL 8.x / UTF-8. Re-running does not drop or erase data.
CREATE DATABASE IF NOT EXISTS media_platform CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
USE media_platform;
CREATE TABLE IF NOT EXISTS `user` (
 id BIGINT PRIMARY KEY AUTO_INCREMENT, username VARCHAR(32) NOT NULL UNIQUE,
 password VARCHAR(255) NOT NULL, role ENUM('USER','ADMIN') NOT NULL DEFAULT 'USER',
 enabled BOOLEAN NOT NULL DEFAULT TRUE, auth_version INT NOT NULL DEFAULT 0,
 anime_defaults_seeded BOOLEAN NOT NULL DEFAULT FALSE,
 create_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 update_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS category (
 id BIGINT PRIMARY KEY AUTO_INCREMENT, name VARCHAR(40) NOT NULL UNIQUE,
 description VARCHAR(2000) NOT NULL DEFAULT '',create_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS video (
 id BIGINT PRIMARY KEY AUTO_INCREMENT,user_id BIGINT NOT NULL,category_id BIGINT NOT NULL,
 title VARCHAR(120) NOT NULL,description VARCHAR(2000) NOT NULL DEFAULT '',
 file_name VARCHAR(255) NOT NULL,file_path VARCHAR(255) NOT NULL UNIQUE,cover_path VARCHAR(255),
 file_size BIGINT NOT NULL,file_type VARCHAR(64) NOT NULL,play_count BIGINT NOT NULL DEFAULT 0,
 status VARCHAR(16) NOT NULL DEFAULT 'READY',
 upload_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,update_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
 CONSTRAINT fk_video_user FOREIGN KEY(user_id) REFERENCES `user`(id) ON DELETE RESTRICT,
 CONSTRAINT fk_video_category FOREIGN KEY(category_id) REFERENCES category(id) ON DELETE RESTRICT,
 INDEX ix_video_uploaded(upload_time,id),INDEX ix_video_user(user_id),INDEX ix_video_category(category_id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS favorite (
 id BIGINT PRIMARY KEY AUTO_INCREMENT,user_id BIGINT NOT NULL,video_id BIGINT NOT NULL,
 create_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE KEY uk_favorite(user_id,video_id),
 FOREIGN KEY(user_id) REFERENCES `user`(id) ON DELETE CASCADE,
 FOREIGN KEY(video_id) REFERENCES video(id) ON DELETE CASCADE
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS play_history (
 id BIGINT PRIMARY KEY AUTO_INCREMENT,user_id BIGINT NOT NULL,video_id BIGINT NOT NULL,
 progress DOUBLE NOT NULL DEFAULT 0,last_play_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE KEY uk_history(user_id,video_id),INDEX ix_history_time(user_id,last_play_time),
 FOREIGN KEY(user_id) REFERENCES `user`(id) ON DELETE CASCADE,
 FOREIGN KEY(video_id) REFERENCES video(id) ON DELETE CASCADE
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS watch_later (
 id BIGINT PRIMARY KEY AUTO_INCREMENT,user_id BIGINT NOT NULL,video_id BIGINT NOT NULL,
 create_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE KEY uk_watch_later(user_id,video_id),INDEX ix_watch_later_time(user_id,create_time,id),
 FOREIGN KEY(user_id) REFERENCES `user`(id) ON DELETE CASCADE,
 FOREIGN KEY(video_id) REFERENCES video(id) ON DELETE CASCADE
) ENGINE=InnoDB;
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
CREATE TABLE IF NOT EXISTS music (
 id BIGINT PRIMARY KEY AUTO_INCREMENT,user_id BIGINT NOT NULL,
 title VARCHAR(120) NOT NULL,artist VARCHAR(80) NOT NULL DEFAULT '',
 file_name VARCHAR(255) NOT NULL,file_path VARCHAR(255) NOT NULL UNIQUE,
 file_size BIGINT NOT NULL,file_type VARCHAR(64) NOT NULL,
 upload_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 INDEX ix_music_uploaded(upload_time,id),INDEX ix_music_user(user_id),
 CONSTRAINT fk_music_user FOREIGN KEY(user_id) REFERENCES `user`(id) ON DELETE RESTRICT
) ENGINE=InnoDB;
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
INSERT IGNORE INTO category(name,description) VALUES
 ('电影','光影中的故事'),('电视剧','把故事继续看下去'),('动漫','想象力不设边界'),
 ('学习','把知识收进自己的影库'),('纪录片','看见真实的世界'),('音乐','让声音拥有画面'),('其他','值得留下的每一帧');
-- No default account: the first registered user becomes the administrator.

-- Anime is rule-driven. A few verified default rules ship with the app and seed
-- once per account; users manage them in Settings. Tables are additive.
CREATE TABLE IF NOT EXISTS anime_rule (
 id BIGINT PRIMARY KEY AUTO_INCREMENT,user_id BIGINT NOT NULL,name VARCHAR(120) NOT NULL,
 version VARCHAR(40) NOT NULL DEFAULT '',base_url VARCHAR(800) NOT NULL DEFAULT '',
 search_url VARCHAR(1600) NOT NULL DEFAULT '',search_list TEXT,search_name TEXT,search_result TEXT,
 chapter_roads TEXT,chapter_result TEXT,search_mode VARCHAR(16) NOT NULL DEFAULT 'xpath',
 chapter_mode VARCHAR(16) NOT NULL DEFAULT 'xpath',search_api_config MEDIUMTEXT,chapter_api_config MEDIUMTEXT,
 anti_crawler_config MEDIUMTEXT,user_agent VARCHAR(800) NOT NULL DEFAULT '',referer VARCHAR(800) NOT NULL DEFAULT '',
 enabled BOOLEAN NOT NULL DEFAULT TRUE,create_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 update_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
 UNIQUE KEY uk_anime_rule_name(user_id,name),INDEX ix_anime_rule_user(user_id,update_time),
 CONSTRAINT fk_anime_rule_user FOREIGN KEY(user_id) REFERENCES `user`(id) ON DELETE CASCADE
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS anime_series (
 id BIGINT PRIMARY KEY AUTO_INCREMENT,user_id BIGINT NOT NULL,rule_id BIGINT NOT NULL,
 source_key CHAR(64) NOT NULL,title VARCHAR(300) NOT NULL,cover VARCHAR(1600) NOT NULL DEFAULT '',
 description TEXT,source_url TEXT NOT NULL,create_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 last_open_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE KEY uk_anime_series_source(user_id,rule_id,source_key),INDEX ix_anime_series_user(user_id,last_open_time),
 CONSTRAINT fk_anime_series_user FOREIGN KEY(user_id) REFERENCES `user`(id) ON DELETE CASCADE,
 CONSTRAINT fk_anime_series_rule FOREIGN KEY(rule_id) REFERENCES anime_rule(id) ON DELETE CASCADE
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS anime_episode (
 id BIGINT PRIMARY KEY AUTO_INCREMENT,series_id BIGINT NOT NULL,road_name VARCHAR(300) NOT NULL DEFAULT '',
 episode_name VARCHAR(500) NOT NULL DEFAULT '',episode_index INT NOT NULL DEFAULT 0,page_url TEXT NOT NULL,
 resolved_url TEXT,resolved_kind VARCHAR(16) NOT NULL DEFAULT '',resolved_at DATETIME,resolve_error VARCHAR(500),
 INDEX ix_anime_episode_series(series_id,episode_index,id),
 CONSTRAINT fk_anime_episode_series FOREIGN KEY(series_id) REFERENCES anime_series(id) ON DELETE CASCADE
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS anime_progress (
 id BIGINT PRIMARY KEY AUTO_INCREMENT,user_id BIGINT NOT NULL,series_id BIGINT NOT NULL,episode_id BIGINT NOT NULL,
 position_sec DOUBLE NOT NULL DEFAULT 0,duration_sec DOUBLE NOT NULL DEFAULT 0,
 last_watch_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE KEY uk_anime_progress_episode(user_id,episode_id),INDEX ix_anime_progress_series(user_id,series_id,last_watch_time),
 CONSTRAINT fk_anime_progress_user FOREIGN KEY(user_id) REFERENCES `user`(id) ON DELETE CASCADE,
 CONSTRAINT fk_anime_progress_series FOREIGN KEY(series_id) REFERENCES anime_series(id) ON DELETE CASCADE,
 CONSTRAINT fk_anime_progress_episode FOREIGN KEY(episode_id) REFERENCES anime_episode(id) ON DELETE CASCADE
) ENGINE=InnoDB;
