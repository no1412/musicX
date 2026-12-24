-- MusicX 初始数据库结构（SQLite，STRICT 表，UTC 毫秒时间戳）。
-- 说明：SQLite 不支持 MySQL 风格的列级 COMMENT 语法，字段备注统一写在建表语句的行内注释中，
-- 并在 docs/database.md 维护完整的数据字典。

-- 用户账号表
CREATE TABLE users (
    id            TEXT PRIMARY KEY,                     -- 用户 ID（UUID 字符串）
    username      TEXT NOT NULL COLLATE NOCASE UNIQUE,  -- 登录用户名（忽略大小写唯一）
    display_name  TEXT NOT NULL,                        -- 显示昵称
    password_hash TEXT NOT NULL,                        -- Argon2id 密码哈希
    role          TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('admin', 'user')), -- 角色：admin 管理员 / user 普通用户
    disabled      INTEGER NOT NULL DEFAULT 0 CHECK (disabled IN (0, 1)),          -- 是否禁用：0 正常 / 1 已禁用
    created_at    INTEGER NOT NULL,                     -- 创建时间（Unix 毫秒）
    updated_at    INTEGER NOT NULL                      -- 最后更新时间（Unix 毫秒）
) STRICT;

-- 登录会话表
CREATE TABLE sessions (
    id         TEXT PRIMARY KEY,                        -- 会话 ID（UUID 字符串）
    user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, -- 所属用户 ID
    token_hash TEXT NOT NULL UNIQUE,                    -- 会话令牌的 SHA-256 哈希
    user_agent TEXT NOT NULL DEFAULT '',                -- 登录时的浏览器 User-Agent
    created_at INTEGER NOT NULL,                        -- 创建时间（Unix 毫秒）
    expires_at INTEGER NOT NULL                         -- 过期时间（Unix 毫秒）
) STRICT;
CREATE INDEX idx_sessions_user ON sessions(user_id);
CREATE INDEX idx_sessions_expires ON sessions(expires_at);

-- 媒体库表
-- 字段 scan_frequency（自动扫描频率）由迁移 003_library_scan_frequency.sql 追加：
-- off 不启用 / realtime 实时 / 30m / 6h / 12h / 24h。
CREATE TABLE libraries (
    id         TEXT PRIMARY KEY,                        -- 媒体库 ID（UUID 字符串）
    name       TEXT NOT NULL,                           -- 媒体库名称
    root_path  TEXT NOT NULL UNIQUE,                    -- 服务器上的媒体根目录绝对路径（只读挂载）
    created_at INTEGER NOT NULL,                        -- 创建时间（Unix 毫秒）
    updated_at INTEGER NOT NULL                         -- 最后更新时间（Unix 毫秒）
) STRICT;

-- 媒体库授权表（普通用户与媒体库的多对多关系）
CREATE TABLE library_users (
    library_id TEXT NOT NULL REFERENCES libraries(id) ON DELETE CASCADE, -- 媒体库 ID
    user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,     -- 用户 ID
    created_at INTEGER NOT NULL,                                         -- 授权时间（Unix 毫秒）
    PRIMARY KEY (library_id, user_id)
) STRICT;
CREATE INDEX idx_library_users_user ON library_users(user_id);

-- 歌手表（按名称去重）
CREATE TABLE artists (
    id         TEXT PRIMARY KEY,                        -- 歌手 ID（名称 UUIDv5 或随机 UUID）
    name       TEXT NOT NULL COLLATE NOCASE UNIQUE,     -- 歌手名称（忽略大小写唯一）
    sort_name  TEXT NOT NULL COLLATE NOCASE,            -- 用于排序的名称（小写）
    created_at INTEGER NOT NULL                         -- 创建时间（Unix 毫秒）
) STRICT;

-- 专辑表（按专辑名 + 专辑歌手去重）
CREATE TABLE albums (
    id           TEXT PRIMARY KEY,                      -- 专辑 ID
    title        TEXT NOT NULL COLLATE NOCASE,          -- 专辑名称
    album_artist TEXT NOT NULL COLLATE NOCASE,          -- 专辑歌手（未知时为“未知歌手”）
    year         INTEGER NOT NULL DEFAULT 0,            -- 发行年份（0 表示未知）
    created_at   INTEGER NOT NULL,                      -- 创建时间（Unix 毫秒）
    UNIQUE (title, album_artist)
) STRICT;

-- 歌曲表
CREATE TABLE tracks (
    id                  TEXT PRIMARY KEY,               -- 歌曲 ID（UUID 字符串）
    library_id          TEXT NOT NULL REFERENCES libraries(id) ON DELETE CASCADE, -- 所属媒体库 ID
    file_path           TEXT NOT NULL UNIQUE,           -- 音频文件绝对路径
    file_size           INTEGER NOT NULL,               -- 文件大小（字节），用于增量扫描判断
    file_mtime          INTEGER NOT NULL,               -- 文件修改时间（Unix 毫秒），用于增量扫描判断
    format              TEXT NOT NULL DEFAULT '',       -- 容器格式，如 mp3 / flac / m4a
    codec               TEXT NOT NULL DEFAULT '',       -- 音频编码，如 mp3 / flac / aac
    sample_rate         INTEGER NOT NULL DEFAULT 0,     -- 采样率（Hz）
    bit_depth           INTEGER NOT NULL DEFAULT 0,     -- 位深（bit，有损格式通常为 0）
    bitrate             INTEGER NOT NULL DEFAULT 0,     -- 码率（bps）
    channels            INTEGER NOT NULL DEFAULT 0,     -- 声道数
    duration_ms         INTEGER NOT NULL DEFAULT 0,     -- 时长（毫秒）
    title               TEXT NOT NULL,                  -- 歌曲标题（缺失时为文件名）
    artist_display      TEXT NOT NULL,                  -- 歌手展示名（多个歌手用“ / ”连接）
    album_id            TEXT NOT NULL REFERENCES albums(id), -- 所属专辑 ID
    album_artist        TEXT NOT NULL,                  -- 专辑歌手名称
    disc_no             INTEGER NOT NULL DEFAULT 1,     -- 碟片序号
    track_no            INTEGER NOT NULL DEFAULT 0,     -- 音轨序号
    year                INTEGER NOT NULL DEFAULT 0,     -- 年份（0 表示未知）
    genre               TEXT NOT NULL DEFAULT '',       -- 流派
    lyrics              TEXT NOT NULL DEFAULT '',       -- 内嵌或同名 .lrc 歌词原文
    cover_path          TEXT NOT NULL DEFAULT '',       -- 外部封面图片路径
    has_embedded_cover  INTEGER NOT NULL DEFAULT 0 CHECK (has_embedded_cover IN (0, 1)), -- 是否有内嵌封面：0 否 / 1 是
    missing             INTEGER NOT NULL DEFAULT 0 CHECK (missing IN (0, 1)), -- 文件是否已缺失：0 正常 / 1 缺失
    created_at          INTEGER NOT NULL,               -- 首次入库时间（Unix 毫秒）
    updated_at          INTEGER NOT NULL                -- 最后更新时间（Unix 毫秒）
) STRICT;
CREATE INDEX idx_tracks_library ON tracks(library_id, missing);
CREATE INDEX idx_tracks_album ON tracks(album_id, disc_no, track_no);
CREATE INDEX idx_tracks_title ON tracks(title);
CREATE INDEX idx_tracks_created ON tracks(created_at);

-- 歌曲与歌手关联表（一首歌可有多个歌手）
CREATE TABLE track_artists (
    track_id  TEXT NOT NULL REFERENCES tracks(id) ON DELETE CASCADE,  -- 歌曲 ID
    artist_id TEXT NOT NULL REFERENCES artists(id) ON DELETE CASCADE, -- 歌手 ID
    position  INTEGER NOT NULL DEFAULT 0,                             -- 歌手在歌曲中的展示顺序
    PRIMARY KEY (track_id, artist_id)
) STRICT;
CREATE INDEX idx_track_artists_artist ON track_artists(artist_id);

-- 歌曲全文搜索虚拟表（FTS5 trigram 分词，用于标题/歌手/专辑搜索）
CREATE VIRTUAL TABLE tracks_fts USING fts5(
    track_id UNINDEXED, -- 歌曲 ID
    title,              -- 歌曲标题
    artist,             -- 歌手展示名
    album,              -- 专辑名称
    tokenize = 'trigram'
);

-- 用户收藏表
CREATE TABLE favorites (
    user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,  -- 用户 ID
    track_id   TEXT NOT NULL REFERENCES tracks(id) ON DELETE CASCADE,  -- 歌曲 ID
    created_at INTEGER NOT NULL,                                      -- 收藏时间（Unix 毫秒）
    PRIMARY KEY (user_id, track_id)
) STRICT;
CREATE INDEX idx_favorites_user ON favorites(user_id, created_at);

-- 歌单表（歌单为每个用户私有）
CREATE TABLE playlists (
    id          TEXT PRIMARY KEY,                      -- 歌单 ID（UUID 字符串）
    user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, -- 所属用户 ID
    name        TEXT NOT NULL,                         -- 歌单名称
    description TEXT NOT NULL DEFAULT '',              -- 歌单简介
    created_at  INTEGER NOT NULL,                      -- 创建时间（Unix 毫秒）
    updated_at  INTEGER NOT NULL                       -- 最后更新时间（Unix 毫秒）
) STRICT;
CREATE INDEX idx_playlists_user ON playlists(user_id, updated_at);

-- 歌单歌曲表
CREATE TABLE playlist_tracks (
    playlist_id TEXT NOT NULL REFERENCES playlists(id) ON DELETE CASCADE, -- 歌单 ID
    track_id    TEXT NOT NULL REFERENCES tracks(id) ON DELETE CASCADE,    -- 歌曲 ID
    position    INTEGER NOT NULL,                                         -- 歌曲在歌单中的顺序
    added_at    INTEGER NOT NULL,                                         -- 加入歌单时间（Unix 毫秒）
    PRIMARY KEY (playlist_id, track_id)
) STRICT;
CREATE INDEX idx_playlist_tracks_order ON playlist_tracks(playlist_id, position);

-- 播放历史表
CREATE TABLE play_history (
    id        TEXT PRIMARY KEY,                        -- 播放记录 ID（UUID 字符串）
    user_id   TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,   -- 用户 ID
    track_id  TEXT NOT NULL REFERENCES tracks(id) ON DELETE CASCADE,  -- 歌曲 ID
    played_at INTEGER NOT NULL,                        -- 播放时间（Unix 毫秒）
    ms_played INTEGER NOT NULL DEFAULT 0               -- 本次播放时长（毫秒）
) STRICT;
CREATE INDEX idx_history_user ON play_history(user_id, played_at DESC);

-- 播放进度表（每个用户每首歌保留最新进度）
CREATE TABLE playback_positions (
    user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,  -- 用户 ID
    track_id    TEXT NOT NULL REFERENCES tracks(id) ON DELETE CASCADE, -- 歌曲 ID
    position_ms INTEGER NOT NULL DEFAULT 0,                            -- 播放进度（毫秒）
    updated_at  INTEGER NOT NULL,                                      -- 更新时间（Unix 毫秒）
    PRIMARY KEY (user_id, track_id)
) STRICT;

-- 扫描任务表
CREATE TABLE scan_jobs (
    id           TEXT PRIMARY KEY,                      -- 扫描任务 ID（UUID 字符串）
    library_id   TEXT NOT NULL REFERENCES libraries(id) ON DELETE CASCADE, -- 媒体库 ID
    status       TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'completed', 'failed')), -- 任务状态：排队中/扫描中/已完成/失败
    total        INTEGER NOT NULL DEFAULT 0,            -- 待处理文件总数
    processed    INTEGER NOT NULL DEFAULT 0,            -- 已处理文件数
    added        INTEGER NOT NULL DEFAULT 0,            -- 新增歌曲数
    updated      INTEGER NOT NULL DEFAULT 0,            -- 更新歌曲数
    skipped      INTEGER NOT NULL DEFAULT 0,            -- 未变化而跳过的歌曲数
    missing      INTEGER NOT NULL DEFAULT 0,            -- 本次标记为缺失的歌曲数
    errors       INTEGER NOT NULL DEFAULT 0,            -- 出错文件数
    current_path TEXT NOT NULL DEFAULT '',              -- 当前处理的文件路径
    message      TEXT NOT NULL DEFAULT '',              -- 任务结果或错误摘要
    started_at   INTEGER NOT NULL DEFAULT 0,            -- 开始时间（Unix 毫秒）
    finished_at  INTEGER NOT NULL DEFAULT 0,            -- 结束时间（Unix 毫秒）
    created_at   INTEGER NOT NULL                       -- 创建时间（Unix 毫秒）
) STRICT;
CREATE INDEX idx_scan_jobs_library ON scan_jobs(library_id, created_at DESC);

-- 扫描错误明细表
CREATE TABLE scan_errors (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,       -- 自增错误记录 ID
    job_id     TEXT NOT NULL REFERENCES scan_jobs(id) ON DELETE CASCADE, -- 所属扫描任务 ID
    path       TEXT NOT NULL,                           -- 出错或无法访问的文件/目录路径
    message    TEXT NOT NULL,                           -- 错误信息
    created_at INTEGER NOT NULL                         -- 记录时间（Unix 毫秒）
) STRICT;
CREATE INDEX idx_scan_errors_job ON scan_errors(job_id);
