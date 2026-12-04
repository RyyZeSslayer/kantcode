CREATE TABLE IF NOT EXISTS stats (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  subject TEXT, subsubject TEXT, municipality VARCHAR(255),
  description LONGTEXT, answer LONGTEXT, appeal_date DATE,
  applicant_name TEXT, gender_estimate VARCHAR(64), address TEXT, agency TEXT,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY stats_date (appeal_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS pulse_import_rows (
  source_name VARCHAR(128) COLLATE utf8mb4_bin NOT NULL,
  row_hash BINARY(32) NOT NULL,
  occurrence INT UNSIGNED NOT NULL,
  appeal_id BIGINT NULL,
  PRIMARY KEY(source_name,row_hash,occurrence)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS pulse_browser_snapshots (
  snapshot_hash BINARY(32) PRIMARY KEY,
  imported_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  workspace_state JSON NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS pulse_snapshot_files (
  snapshot_hash BINARY(32) NOT NULL,
  file_key VARCHAR(255) COLLATE utf8mb4_bin NOT NULL,
  mime_type VARCHAR(255) NOT NULL,
  content LONGBLOB NOT NULL,
  PRIMARY KEY(snapshot_hash,file_key),
  FOREIGN KEY(snapshot_hash) REFERENCES pulse_browser_snapshots(snapshot_hash)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
