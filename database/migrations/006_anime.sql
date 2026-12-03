-- Additive migration: anime rules, series, episodes and per-user progress.
-- Safe to run repeatedly. No source is shipped with the application; rules are
-- imported by the user and only describe how to search a site they can already
-- open in a browser.
USE media_platform;

CREATE TABLE IF NOT EXISTS anime_rule (
 id BIGINT PRIMARY KEY AUTO_INCREMENT,
 user_id BIGINT NOT NULL,
 name VARCHAR(120) NOT NULL,
 version VARCHAR(40) NOT NULL DEFAULT '',
 base_url VARCHAR(800) NOT NULL DEFAULT '',
 search_url VARCHAR(1600) NOT NULL DEFAULT '',
 search_list TEXT,
 search_name TEXT,
 search_result TEXT,
 chapter_roads TEXT,
 chapter_result TEXT,
 search_mode VARCHAR(16) NOT NULL DEFAULT 'xpath',
 chapter_mode VARCHAR(16) NOT NULL DEFAULT 'xpath',
 search_api_config MEDIUMTEXT,
 chapter_api_config MEDIUMTEXT,
 anti_crawler_config MEDIUMTEXT,
 user_agent VARCHAR(800) NOT NULL DEFAULT '',
 referer VARCHAR(800) NOT NULL DEFAULT '',
 enabled BOOLEAN NOT NULL DEFAULT TRUE,
 create_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 update_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
 UNIQUE KEY uk_anime_rule_name(user_id,name),
 INDEX ix_anime_rule_user(user_id,update_time),
 CONSTRAINT fk_anime_rule_user FOREIGN KEY(user_id) REFERENCES `user`(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS anime_series (
 id BIGINT PRIMARY KEY AUTO_INCREMENT,
 user_id BIGINT NOT NULL,
 rule_id BIGINT NOT NULL,
 source_key CHAR(64) NOT NULL,
 title VARCHAR(300) NOT NULL,
 cover VARCHAR(1600) NOT NULL DEFAULT '',
 description TEXT,
 source_url TEXT NOT NULL,
 create_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 last_open_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE KEY uk_anime_series_source(user_id,rule_id,source_key),
 INDEX ix_anime_series_user(user_id,last_open_time),
 CONSTRAINT fk_anime_series_user FOREIGN KEY(user_id) REFERENCES `user`(id) ON DELETE CASCADE,
 CONSTRAINT fk_anime_series_rule FOREIGN KEY(rule_id) REFERENCES anime_rule(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS anime_episode (
 id BIGINT PRIMARY KEY AUTO_INCREMENT,
 series_id BIGINT NOT NULL,
 road_name VARCHAR(300) NOT NULL DEFAULT '',
 episode_name VARCHAR(500) NOT NULL DEFAULT '',
 episode_index INT NOT NULL DEFAULT 0,
 page_url TEXT NOT NULL,
 resolved_url TEXT,
 resolved_kind VARCHAR(16) NOT NULL DEFAULT '',
 resolved_at DATETIME,
 resolve_error VARCHAR(500),
 INDEX ix_anime_episode_series(series_id,episode_index,id),
 CONSTRAINT fk_anime_episode_series FOREIGN KEY(series_id) REFERENCES anime_series(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS anime_progress (
 id BIGINT PRIMARY KEY AUTO_INCREMENT,
 user_id BIGINT NOT NULL,
 series_id BIGINT NOT NULL,
 episode_id BIGINT NOT NULL,
 position_sec DOUBLE NOT NULL DEFAULT 0,
 duration_sec DOUBLE NOT NULL DEFAULT 0,
 last_watch_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE KEY uk_anime_progress_episode(user_id,episode_id),
 INDEX ix_anime_progress_series(user_id,series_id,last_watch_time),
 CONSTRAINT fk_anime_progress_user FOREIGN KEY(user_id) REFERENCES `user`(id) ON DELETE CASCADE,
 CONSTRAINT fk_anime_progress_series FOREIGN KEY(series_id) REFERENCES anime_series(id) ON DELETE CASCADE,
 CONSTRAINT fk_anime_progress_episode FOREIGN KEY(episode_id) REFERENCES anime_episode(id) ON DELETE CASCADE
) ENGINE=InnoDB;
