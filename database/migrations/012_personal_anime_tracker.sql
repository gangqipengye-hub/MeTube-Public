-- Additive: plans and manual marks never modify anime_progress or source rules.
USE media_platform;
CREATE TABLE IF NOT EXISTS anime_watch_plan (
 series_id BIGINT PRIMARY KEY,
 revision BIGINT NOT NULL DEFAULT 1,
 watch_status VARCHAR(16) NOT NULL DEFAULT 'none',
 rating TINYINT NOT NULL DEFAULT 0,
 priority TINYINT NOT NULL DEFAULT 0,
 target_date DATE NULL,
 note VARCHAR(2000) NOT NULL DEFAULT '',
 updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
 FOREIGN KEY(series_id) REFERENCES anime_series(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE IF NOT EXISTS anime_watch_mark (
 series_id BIGINT NOT NULL,
 episode_id BIGINT NOT NULL,
 PRIMARY KEY(series_id,episode_id),
 FOREIGN KEY(series_id) REFERENCES anime_watch_plan(series_id) ON DELETE CASCADE,
 FOREIGN KEY(episode_id) REFERENCES anime_episode(id) ON DELETE CASCADE
) ENGINE=InnoDB;
