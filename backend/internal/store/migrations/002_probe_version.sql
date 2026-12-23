-- Track probe metadata version, so scanner upgrades can re-probe unchanged files.
ALTER TABLE tracks ADD COLUMN probe_version INTEGER NOT NULL DEFAULT 0;
