-- Optional private music resume history. Disabled by default; no public listen counters.
USE media_platform;
CREATE TABLE IF NOT EXISTS music_history_setting (
 owner_id BIGINT PRIMARY KEY,
 enabled BOOLEAN NOT NULL DEFAULT FALSE,
 revision BIGINT NOT NULL DEFAULT 1,
 FOREIGN KEY(owner_id) REFERENCES `user`(id) ON DELETE CASCADE
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS music_recent_play (
 owner_id BIGINT NOT NULL,
 music_id BIGINT NOT NULL,
 session_token CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 sequence_no BIGINT NOT NULL DEFAULT 0,
 position_ms BIGINT NOT NULL DEFAULT 0,
 duration_ms BIGINT NOT NULL DEFAULT 0,
 last_played DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
 PRIMARY KEY(owner_id,music_id),
 INDEX ix_music_recent(owner_id,last_played,music_id),
 FOREIGN KEY(owner_id) REFERENCES `user`(id) ON DELETE CASCADE,
 FOREIGN KEY(music_id) REFERENCES music(id) ON DELETE CASCADE
) ENGINE=InnoDB;
