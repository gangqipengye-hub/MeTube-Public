-- Personal video workspace; never changes existing media bytes, playback progress or shared metadata.
USE media_platform;
CREATE TABLE IF NOT EXISTS video_workspace (
 owner_id BIGINT NOT NULL,
 video_id BIGINT NOT NULL,
 revision BIGINT NOT NULL,
 rating TINYINT NOT NULL DEFAULT 0,
 watch_status VARCHAR(16) NOT NULL DEFAULT 'none',
 summary VARCHAR(2000) NOT NULL DEFAULT '',
 updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
 PRIMARY KEY(owner_id,video_id),
 INDEX ix_workspace_status(owner_id,watch_status,video_id),
 FOREIGN KEY(owner_id) REFERENCES `user`(id) ON DELETE CASCADE,
 FOREIGN KEY(video_id) REFERENCES video(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE IF NOT EXISTS video_workspace_tag (
 owner_id BIGINT NOT NULL,
 video_id BIGINT NOT NULL,
 tag_key VARCHAR(96) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
 tag_name VARCHAR(32) NOT NULL,
 PRIMARY KEY(owner_id,video_id,tag_key),
 INDEX ix_workspace_tag(owner_id,tag_key,video_id),
 FOREIGN KEY(owner_id,video_id) REFERENCES video_workspace(owner_id,video_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE IF NOT EXISTS video_workspace_note (
 owner_id BIGINT NOT NULL,
 video_id BIGINT NOT NULL,
 note_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 start_ms INT NOT NULL,
 end_ms INT NULL,
 title VARCHAR(100) NOT NULL,
 body TEXT NOT NULL,
 color VARCHAR(16) NOT NULL,
 PRIMARY KEY(owner_id,video_id,note_id),
 INDEX ix_workspace_note_time(owner_id,video_id,start_ms,note_id),
 FOREIGN KEY(owner_id,video_id) REFERENCES video_workspace(owner_id,video_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE IF NOT EXISTS video_workspace_note_tag (
 owner_id BIGINT NOT NULL,
 video_id BIGINT NOT NULL,
 note_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 tag_key VARCHAR(96) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
 tag_name VARCHAR(24) NOT NULL,
 PRIMARY KEY(owner_id,video_id,note_id,tag_key),
 FOREIGN KEY(owner_id,video_id,note_id) REFERENCES video_workspace_note(owner_id,video_id,note_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
