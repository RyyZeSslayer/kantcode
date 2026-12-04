-- Additive migration. Does not alter stats, appeal_rankings or appeal_groups.
CREATE TABLE IF NOT EXISTS systemic_buildings (
    building_key CHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
    municipality VARCHAR(255) NOT NULL,
    address VARCHAR(512) NOT NULL,
    management_company VARCHAR(255) NULL,
    agency_company VARCHAR(255) NULL,
    latitude DECIMAL(10,7) NULL,
    longitude DECIMAL(10,7) NULL,
    coordinate_source VARCHAR(32) NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS systemic_appeals (
    appeal_id BIGINT NOT NULL PRIMARY KEY,
    building_key CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
    appeal_day DATE NULL,
    problem_codes VARCHAR(255) NOT NULL,
    address_reason VARCHAR(32) NOT NULL,
    input_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    KEY systemic_day (appeal_day),
    KEY systemic_building_day (building_key, appeal_day)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Populate only from the actual workflow (not the complaint text or answer).
-- All datetimes here are local Kaliningrad time. due_at can override 3-day SLA.
CREATE TABLE IF NOT EXISTS systemic_workflow (
    appeal_id BIGINT NOT NULL PRIMARY KEY,
    forwarded_at DATETIME NOT NULL,
    due_at DATETIME NULL,
    response_at DATETIME NULL,
    closed_at DATETIME NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS systemic_snapshot (
    id TINYINT UNSIGNED NOT NULL PRIMARY KEY,
    refreshed_at DATETIME NOT NULL,
    classifier VARCHAR(128) NOT NULL,
    source_count BIGINT UNSIGNED NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
