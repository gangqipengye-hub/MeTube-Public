-- Serialize first-account enrollment across transactions. Safe to replay.
USE media_platform;
CREATE TABLE IF NOT EXISTS registration_guard (
 id TINYINT NOT NULL PRIMARY KEY
) ENGINE=InnoDB;
INSERT IGNORE INTO registration_guard(id) VALUES (1);
