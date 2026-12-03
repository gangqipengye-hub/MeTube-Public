-- Immutable, account-owned checkpoints. No media bytes or credentials are collected by the client.
USE media_platform;
CREATE TABLE IF NOT EXISTS personal_checkpoint (
 id BIGINT PRIMARY KEY AUTO_INCREMENT,
 owner_id BIGINT NOT NULL,
 label VARCHAR(100) NOT NULL,
 content_sha256 CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 payload MEDIUMBLOB NOT NULL,
 payload_size INT NOT NULL,
 created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
 INDEX ix_checkpoint_owner(owner_id,id),
 FOREIGN KEY(owner_id) REFERENCES `user`(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
