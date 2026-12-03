-- Private collections of references to existing video time ranges, no media copies.
USE media_platform;
CREATE TABLE IF NOT EXISTS video_clip_collection (
 id BIGINT PRIMARY KEY AUTO_INCREMENT,
 owner_id BIGINT NOT NULL,
 revision BIGINT NOT NULL,
 name VARCHAR(80) NOT NULL,
 description VARCHAR(500) NOT NULL DEFAULT '',
 updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
 INDEX ix_clip_collection_owner(owner_id,id),
 FOREIGN KEY(owner_id) REFERENCES `user`(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE IF NOT EXISTS video_clip_item (
 collection_id BIGINT NOT NULL,
 item_key VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 video_id BIGINT NOT NULL,
 position INT NOT NULL,
 start_ms INT NOT NULL,
 end_ms INT NOT NULL,
 repeats TINYINT NOT NULL,
 title VARCHAR(100) NOT NULL,
 PRIMARY KEY(collection_id,item_key),
 UNIQUE KEY ux_clip_position(collection_id,position),
 INDEX ix_clip_video(video_id),
 FOREIGN KEY(collection_id) REFERENCES video_clip_collection(id) ON DELETE CASCADE,
 FOREIGN KEY(video_id) REFERENCES video(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
