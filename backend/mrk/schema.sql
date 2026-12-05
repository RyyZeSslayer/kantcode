CREATE TABLE IF NOT EXISTS mrk_territories (
 id VARCHAR(20) PRIMARY KEY, name VARCHAR(120) NOT NULL,
 inspector VARCHAR(100), inspector_name VARCHAR(180), neighbors JSON,
 omsu_email VARCHAR(254)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE IF NOT EXISTS mrk_contacts (
 appeal_id BIGINT PRIMARY KEY, citizen VARCHAR(254), uk VARCHAR(254),
 area VARCHAR(20), FOREIGN KEY(area) REFERENCES mrk_territories(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE IF NOT EXISTS mrk_cases (
 appeal_id BIGINT PRIMARY KEY, payload JSON NOT NULL, summary JSON NOT NULL,
 inspector VARCHAR(100), home_inspector VARCHAR(100), stage VARCHAR(24) NOT NULL,
 has_mail BOOLEAN NOT NULL DEFAULT FALSE,
 KEY inspector_queue(inspector,stage), KEY home_queue(home_inspector), KEY mail_queue(has_mail)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE IF NOT EXISTS mrk_lock (id INT PRIMARY KEY) ENGINE=InnoDB;
INSERT IGNORE INTO mrk_lock VALUES(1);
CREATE TABLE IF NOT EXISTS mrk_building_contacts (
 municipality VARCHAR(32) NOT NULL, address VARCHAR(255) NOT NULL,
 area VARCHAR(20) NOT NULL, uk VARCHAR(254) NOT NULL,
 PRIMARY KEY(municipality,address), FOREIGN KEY(area) REFERENCES mrk_territories(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE IF NOT EXISTS mrk_inspectors (
 login VARCHAR(100) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
 display_name VARCHAR(180) NOT NULL,
 salt CHAR(32) NOT NULL,
 password_hash CHAR(128) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS mrk_retired_inspectors (
 login VARCHAR(100) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE IF NOT EXISTS mrk_assignment_history (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, area VARCHAR(20) NOT NULL,
 previous_name VARCHAR(180), next_name VARCHAR(180), admin_login VARCHAR(100) NOT NULL,
 recipients JSON NOT NULL, changed_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 KEY area_history(area,id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
