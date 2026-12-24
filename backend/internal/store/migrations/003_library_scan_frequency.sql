-- 媒体库自动扫描频率（默认不启用）。
-- 取值：
--   off      = 不启用自动扫描（仅手动扫描）
--   realtime = 实时监听媒体目录，音频/歌词/封面文件变化后自动触发扫描
--   30m      = 每 30 分钟自动扫描一次
--   6h       = 每 6 小时自动扫描一次
--   12h      = 每 12 小时自动扫描一次
--   24h      = 每 24 小时自动扫描一次
ALTER TABLE libraries ADD COLUMN scan_frequency TEXT NOT NULL DEFAULT 'off'
    CHECK (scan_frequency IN ('off', 'realtime', '30m', '6h', '12h', '24h'));
