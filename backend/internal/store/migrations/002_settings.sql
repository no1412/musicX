-- 服务端键值配置表（持久化保存跨重启生效的全局设置，例如转码缓存上限与保留天数）。

CREATE TABLE settings (
    key        TEXT PRIMARY KEY,    -- 配置键名
    value      TEXT NOT NULL,       -- 配置值（JSON 或纯文本）
    updated_at INTEGER NOT NULL     -- 最后更新时间（Unix 毫秒）
) STRICT;
