-- Personal, ordered music collections. No media bytes or original metadata are changed.
USE media_platform;
CREATE TABLE IF NOT EXISTS music_collection (
 id BIGINT PRIMARY KEY AUTO_INCREMENT,
 owner_id BIGINT NOT NULL,
 name VARCHAR(80) NOT NULL,
 description VARCHAR(500) NOT NULL DEFAULT '',
 revision BIGINT NOT NULL DEFAULT 1,
 created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
 updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
 INDEX ix_music_collection_owner(owner_id,id),
 FOREIGN KEY(owner_id) REFERENCES `user`(id) ON DELETE CASCADE
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS music_collection_item (
 collection_id BIGINT NOT NULL,
 music_id BIGINT NOT NULL,
 position INT NOT NULL,
 PRIMARY KEY(collection_id,music_id),
 UNIQUE KEY ux_music_collection_position(collection_id,position),
 INDEX ix_music_collection_item_music(music_id),
 FOREIGN KEY(collection_id) REFERENCES music_collection(id) ON DELETE CASCADE,
 FOREIGN KEY(music_id) REFERENCES music(id) ON DELETE CASCADE
) ENGINE=InnoDB;
