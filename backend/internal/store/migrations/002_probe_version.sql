-- 记录扫描探测元数据版本，用于在解析逻辑升级后重新探测未变化文件。
-- probe_version：当前扫描器写入 tracks.probe_version 的版本号，旧版本记录会在下次扫描时重新解析。
ALTER TABLE tracks ADD COLUMN probe_version INTEGER NOT NULL DEFAULT 0;
