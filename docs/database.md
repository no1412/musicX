# MusicX 数据库字段说明

数据库使用 SQLite（`STRICT` 表、WAL 模式），时间戳统一为 UTC Unix 毫秒（`INTEGER`）。SQLite 不支持 MySQL 风格的列级 `COMMENT` 语法，因此表与字段备注保存在：

- 迁移文件 [`backend/internal/store/migrations/`](../backend/internal/store/migrations/) 的建表 SQL 行内注释中（`001_init.sql`、`002_probe_version.sql`、`002_settings.sql`、`003_library_scan_frequency.sql`、`004_user_avatar.sql`、`005_library_grant_all_users.sql`、`006_playlist_cover.sql`、`007_play_rankings.sql`）；
- 本文档维护的完整数据字典。

> 说明：已上线的数据库不会重新执行旧迁移；字段备注属于文档与 Schema 源码层面的说明，不影响已有数据。

## 表一览

| 表名 | 用途 |
| --- | --- |
| `users` | 用户账号与权限角色 |
| `sessions` | 登录会话 |
| `libraries` | 媒体库（只读音乐目录）、自动扫描频率与普通用户可见设置 |
| `library_users` | 媒体库对普通用户的显式授权关系 |
| `artists` | 歌手 |
| `albums` | 专辑 |
| `tracks` | 歌曲元数据与音频参数 |
| `track_artists` | 歌曲与歌手的多对多关系 |
| `tracks_fts` | 歌曲全文搜索虚拟表（FTS5 trigram） |
| `favorites` | 用户收藏 |
| `playlists` | 歌单（用户私有） |
| `playlist_tracks` | 歌单曲目与排序 |
| `play_history` | 播放历史（最近播放列表数据源，每个用户每首歌保留最新一条，接口最多返回最近 100 首） |
| `play_rankings` | 听歌排行统计（与播放历史分离，清空最近播放不影响排行） |
| `playback_positions` | 用户播放进度 |
| `scan_jobs` | 媒体库扫描任务与进度 |
| `scan_errors` | 扫描错误明细 |
| `settings` | 服务端全局键值配置 |
| `schema_migrations` | 已执行的迁移版本记录 |

## 字段明细

### users — 用户账号

| 字段 | 类型 | 约束/默认值 | 备注 |
| --- | --- | --- | --- |
| `id` | TEXT | PRIMARY KEY | 用户 ID（UUID 字符串） |
| `username` | TEXT | NOT NULL, UNIQUE, NOCASE | 登录用户名（忽略大小写唯一） |
| `display_name` | TEXT | NOT NULL | 显示昵称 |
| `avatar` | TEXT | NOT NULL, DEFAULT `''` | 用户头像（迁移 004 新增）：图片 data URL，空字符串表示使用系统默认头像 |
| `password_hash` | TEXT | NOT NULL | Argon2id 密码哈希 |
| `role` | TEXT | NOT NULL, DEFAULT `'user'` | 角色：`admin` 管理员 / `user` 普通用户 |
| `disabled` | INTEGER | NOT NULL, DEFAULT 0 | 是否禁用：0 正常 / 1 已禁用 |
| `created_at` | INTEGER | NOT NULL | 创建时间（Unix 毫秒） |
| `updated_at` | INTEGER | NOT NULL | 最后更新时间（Unix 毫秒） |

### sessions — 登录会话

| 字段 | 类型 | 约束/默认值 | 备注 |
| --- | --- | --- | --- |
| `id` | TEXT | PRIMARY KEY | 会话 ID（UUID 字符串） |
| `user_id` | TEXT | NOT NULL, FK → users.id | 所属用户 ID，用户删除时级联删除 |
| `token_hash` | TEXT | NOT NULL, UNIQUE | 会话令牌的 SHA-256 哈希 |
| `user_agent` | TEXT | NOT NULL, DEFAULT `''` | 登录时的浏览器 User-Agent |
| `created_at` | INTEGER | NOT NULL | 创建时间（Unix 毫秒） |
| `expires_at` | INTEGER | NOT NULL | 过期时间（Unix 毫秒） |

### libraries — 媒体库

| 字段 | 类型 | 约束/默认值 | 备注 |
| --- | --- | --- | --- |
| `id` | TEXT | PRIMARY KEY | 媒体库 ID（UUID 字符串） |
| `name` | TEXT | NOT NULL | 媒体库名称 |
| `root_path` | TEXT | NOT NULL, UNIQUE | 服务器上的媒体根目录绝对路径（只读挂载） |
| `scan_frequency` | TEXT | NOT NULL, DEFAULT `'off'` | 自动扫描频率（迁移 003 新增）：`off` 不启用 / `realtime` 实时监听 / `30m` / `6h` / `12h` / `24h` |
| `grant_all_users` | INTEGER | NOT NULL, DEFAULT `0` | 是否授权给所有普通用户（迁移 005 新增）：`1` 所有普通用户（含之后新建用户）无需单独授权即可访问；`0` 仅管理员与显式授权用户可见 |
| `created_at` | INTEGER | NOT NULL | 创建时间（Unix 毫秒） |
| `updated_at` | INTEGER | NOT NULL | 最后更新时间（Unix 毫秒） |

### library_users — 媒体库显式授权

| 字段 | 类型 | 约束/默认值 | 备注 |
| --- | --- | --- | --- |
| `library_id` | TEXT | NOT NULL, FK → libraries.id | 媒体库 ID，随媒体库删除级联删除 |
| `user_id` | TEXT | NOT NULL, FK → users.id | 用户 ID，随用户删除级联删除 |
| `created_at` | INTEGER | NOT NULL | 授权时间（Unix 毫秒） |

### artists — 歌手

| 字段 | 类型 | 约束/默认值 | 备注 |
| --- | --- | --- | --- |
| `id` | TEXT | PRIMARY KEY | 歌手 ID（名称 UUIDv5 或随机 UUID） |
| `name` | TEXT | NOT NULL, UNIQUE, NOCASE | 歌手名称（忽略大小写唯一） |
| `sort_name` | TEXT | NOT NULL, NOCASE | 用于排序的名称（小写） |
| `created_at` | INTEGER | NOT NULL | 创建时间（Unix 毫秒） |

### albums — 专辑

| 字段 | 类型 | 约束/默认值 | 备注 |
| --- | --- | --- | --- |
| `id` | TEXT | PRIMARY KEY | 专辑 ID |
| `title` | TEXT | NOT NULL, NOCASE | 专辑名称 |
| `album_artist` | TEXT | NOT NULL, NOCASE | 专辑歌手（未知时为“未知歌手”） |
| `year` | INTEGER | NOT NULL, DEFAULT 0 | 发行年份（0 表示未知） |
| `created_at` | INTEGER | NOT NULL | 创建时间（Unix 毫秒） |

唯一约束：`(title, album_artist)`。

### tracks — 歌曲

| 字段 | 类型 | 约束/默认值 | 备注 |
| --- | --- | --- | --- |
| `id` | TEXT | PRIMARY KEY | 歌曲 ID（UUID 字符串） |
| `library_id` | TEXT | NOT NULL, FK → libraries.id | 所属媒体库 ID，随媒体库删除级联删除 |
| `file_path` | TEXT | NOT NULL, UNIQUE | 音频文件绝对路径 |
| `file_size` | INTEGER | NOT NULL | 文件大小（字节），用于增量扫描判断 |
| `file_mtime` | INTEGER | NOT NULL | 文件修改时间（Unix 毫秒），用于增量扫描判断 |
| `format` | TEXT | NOT NULL, DEFAULT `''` | 容器格式，如 `mp3` / `flac` / `m4a` |
| `codec` | TEXT | NOT NULL, DEFAULT `''` | 音频编码，如 `mp3` / `flac` / `aac` |
| `sample_rate` | INTEGER | NOT NULL, DEFAULT 0 | 采样率（Hz） |
| `bit_depth` | INTEGER | NOT NULL, DEFAULT 0 | 位深（bit，有损格式通常为 0） |
| `bitrate` | INTEGER | NOT NULL, DEFAULT 0 | 码率（bps） |
| `channels` | INTEGER | NOT NULL, DEFAULT 0 | 声道数 |
| `duration_ms` | INTEGER | NOT NULL, DEFAULT 0 | 时长（毫秒） |
| `title` | TEXT | NOT NULL | 歌曲标题（缺失时为文件名） |
| `artist_display` | TEXT | NOT NULL | 歌手展示名（多个歌手用 ` / ` 连接） |
| `album_id` | TEXT | NOT NULL, FK → albums.id | 所属专辑 ID |
| `album_artist` | TEXT | NOT NULL | 专辑歌手名称 |
| `disc_no` | INTEGER | NOT NULL, DEFAULT 1 | 碟片序号 |
| `track_no` | INTEGER | NOT NULL, DEFAULT 0 | 音轨序号 |
| `year` | INTEGER | NOT NULL, DEFAULT 0 | 年份（0 表示未知） |
| `genre` | TEXT | NOT NULL, DEFAULT `''` | 流派 |
| `lyrics` | TEXT | NOT NULL, DEFAULT `''` | 内嵌或同名 `.lrc` 歌词原文 |
| `cover_path` | TEXT | NOT NULL, DEFAULT `''` | 外部封面图片路径 |
| `has_embedded_cover` | INTEGER | NOT NULL, DEFAULT 0 | 是否有内嵌封面：0 否 / 1 是 |
| `probe_version` | INTEGER | NOT NULL, DEFAULT 0 | 扫描探测元数据版本（迁移 002_probe_version 新增），用于升级后重新解析 |
| `missing` | INTEGER | NOT NULL, DEFAULT 0 | 文件是否已缺失：0 正常 / 1 缺失（缺失记录不在列表和搜索结果中展示） |
| `created_at` | INTEGER | NOT NULL | 首次入库时间（Unix 毫秒） |
| `updated_at` | INTEGER | NOT NULL | 最后更新时间（Unix 毫秒） |

### track_artists — 歌曲歌手关系

| 字段 | 类型 | 约束/默认值 | 备注 |
| --- | --- | --- | --- |
| `track_id` | TEXT | NOT NULL, FK → tracks.id | 歌曲 ID，随歌曲删除级联删除 |
| `artist_id` | TEXT | NOT NULL, FK → artists.id | 歌手 ID，随歌手删除级联删除 |
| `position` | INTEGER | NOT NULL, DEFAULT 0 | 歌手在歌曲中的展示顺序 |

### tracks_fts — 歌曲全文搜索（FTS5 虚拟表）

| 字段 | 备注 |
| --- | --- |
| `track_id` | 歌曲 ID（UNINDEXED，不参与分词） |
| `title` | 歌曲标题 |
| `artist` | 歌手展示名 |
| `album` | 专辑名称 |

分词器：`trigram`；短查询由业务层回退到 `LIKE` 匹配。

### favorites — 收藏

| 字段 | 类型 | 约束/默认值 | 备注 |
| --- | --- | --- | --- |
| `user_id` | TEXT | NOT NULL, FK → users.id | 用户 ID |
| `track_id` | TEXT | NOT NULL, FK → tracks.id | 歌曲 ID |
| `created_at` | INTEGER | NOT NULL | 收藏时间（Unix 毫秒） |

### playlists — 歌单

| 字段 | 类型 | 约束/默认值 | 备注 |
| --- | --- | --- | --- |
| `id` | TEXT | PRIMARY KEY | 歌单 ID（UUID 字符串） |
| `user_id` | TEXT | NOT NULL, FK → users.id | 所属用户 ID（歌单仅本人可见） |
| `name` | TEXT | NOT NULL | 歌单名称 |
| `description` | TEXT | NOT NULL, DEFAULT `''` | 歌单简介 |
| `cover_track_id` | TEXT | NOT NULL, DEFAULT `''` | 手动指定的歌单封面歌曲 ID（迁移 006 新增）：非空时优先使用该歌曲封面；空字符串表示自动选择歌单内带封面的歌曲 |
| `cover_image` | TEXT | NOT NULL, DEFAULT `''` | 上传的自定义歌单封面图片 data URL（迁移 006 新增）：非空时优先于 `cover_track_id` |
| `created_at` | INTEGER | NOT NULL | 创建时间（Unix 毫秒） |
| `updated_at` | INTEGER | NOT NULL | 最后更新时间（Unix 毫秒），修改歌单信息/封面/排序时更新 |

### playlist_tracks — 歌单曲目

| 字段 | 类型 | 约束/默认值 | 备注 |
| --- | --- | --- | --- |
| `playlist_id` | TEXT | NOT NULL, FK → playlists.id | 歌单 ID |
| `track_id` | TEXT | NOT NULL, FK → tracks.id | 歌曲 ID |
| `position` | INTEGER | NOT NULL | 歌曲在歌单中的排序位置 |
| `added_at` | INTEGER | NOT NULL | 加入歌单时间（Unix 毫秒） |

### play_history — 播放历史

| 字段 | 类型 | 约束/默认值 | 备注 |
| --- | --- | --- | --- |
| `id` | TEXT | PRIMARY KEY | 播放记录 ID（UUID 字符串） |
| `user_id` | TEXT | NOT NULL, FK → users.id | 用户 ID |
| `track_id` | TEXT | NOT NULL, FK → tracks.id | 歌曲 ID |
| `played_at` | INTEGER | NOT NULL | 播放时间（Unix 毫秒） |
| `ms_played` | INTEGER | NOT NULL, DEFAULT 0 | 最近一次播放时长（毫秒） |

唯一索引 `(user_id, track_id)`（迁移 008 新增并清理旧的同曲重复记录）：每个用户每首歌只保留最近一次播放记录，重复播放会更新 `played_at` 与 `ms_played`；听歌次数累计在 `play_rankings` 中维护。

### play_rankings — 听歌排行统计

| 字段 | 类型 | 约束/默认值 | 备注 |
| --- | --- | --- | --- |
| `user_id` | TEXT | NOT NULL, FK → users.id | 用户 ID，随用户删除级联删除 |
| `track_id` | TEXT | NOT NULL, FK → tracks.id | 歌曲 ID，随歌曲删除级联删除 |
| `play_count` | INTEGER | NOT NULL, DEFAULT 0 | 累计播放次数（迁移 007 新增） |
| `total_ms_played` | INTEGER | NOT NULL, DEFAULT 0 | 累计播放时长（毫秒） |
| `last_played_at` | INTEGER | NOT NULL, DEFAULT 0 | 最近一次播放时间（Unix 毫秒） |

主键 `(user_id, track_id)`；迁移 007 会从已有 `play_history` 回填历史统计。每次记录播放时与 `play_history` 在同一事务中更新；清空最近播放只删除 `play_history`，不影响本表。

### playback_positions — 播放进度

| 字段 | 类型 | 约束/默认值 | 备注 |
| --- | --- | --- | --- |
| `user_id` | TEXT | NOT NULL, FK → users.id | 用户 ID |
| `track_id` | TEXT | NOT NULL, FK → tracks.id | 歌曲 ID |
| `position_ms` | INTEGER | NOT NULL, DEFAULT 0 | 播放进度（毫秒） |
| `updated_at` | INTEGER | NOT NULL | 更新时间（Unix 毫秒） |

### scan_jobs — 扫描任务

| 字段 | 类型 | 约束/默认值 | 备注 |
| --- | --- | --- | --- |
| `id` | TEXT | PRIMARY KEY | 扫描任务 ID（UUID 字符串） |
| `library_id` | TEXT | NOT NULL, FK → libraries.id | 媒体库 ID |
| `status` | TEXT | NOT NULL, DEFAULT `'queued'` | 任务状态：`queued` 排队中 / `running` 扫描中 / `completed` 已完成 / `failed` 失败 |
| `total` | INTEGER | NOT NULL, DEFAULT 0 | 待处理文件总数 |
| `processed` | INTEGER | NOT NULL, DEFAULT 0 | 已处理文件数 |
| `added` | INTEGER | NOT NULL, DEFAULT 0 | 新增歌曲数 |
| `updated` | INTEGER | NOT NULL, DEFAULT 0 | 更新歌曲数 |
| `skipped` | INTEGER | NOT NULL, DEFAULT 0 | 未变化而跳过的歌曲数 |
| `missing` | INTEGER | NOT NULL, DEFAULT 0 | 本次标记为缺失的歌曲数 |
| `errors` | INTEGER | NOT NULL, DEFAULT 0 | 出错文件数 |
| `current_path` | TEXT | NOT NULL, DEFAULT `''` | 当前处理的文件路径 |
| `message` | TEXT | NOT NULL, DEFAULT `''` | 任务结果或错误摘要 |
| `started_at` | INTEGER | NOT NULL, DEFAULT 0 | 开始时间（Unix 毫秒） |
| `finished_at` | INTEGER | NOT NULL, DEFAULT 0 | 结束时间（Unix 毫秒） |
| `created_at` | INTEGER | NOT NULL | 创建时间（Unix 毫秒） |

### scan_errors — 扫描错误明细

| 字段 | 类型 | 约束/默认值 | 备注 |
| --- | --- | --- | --- |
| `id` | INTEGER | PRIMARY KEY AUTOINCREMENT | 自增错误记录 ID |
| `job_id` | TEXT | NOT NULL, FK → scan_jobs.id | 所属扫描任务 ID |
| `path` | TEXT | NOT NULL | 出错或无法访问的文件/目录路径 |
| `message` | TEXT | NOT NULL | 错误信息 |
| `created_at` | INTEGER | NOT NULL | 记录时间（Unix 毫秒） |

### settings — 服务端配置

| 字段 | 类型 | 约束/默认值 | 备注 |
| --- | --- | --- | --- |
| `key` | TEXT | PRIMARY KEY | 配置键名（如转码缓存上限 `transcode_cache_max_bytes`） |
| `value` | TEXT | NOT NULL | 配置值（JSON 或纯文本） |
| `updated_at` | INTEGER | NOT NULL | 最后更新时间（Unix 毫秒） |

### schema_migrations — 迁移记录

| 字段 | 类型 | 约束/默认值 | 备注 |
| --- | --- | --- | --- |
| `version` | TEXT | PRIMARY KEY | 已执行的迁移文件名，例如 `001_init.sql` |
| `applied_at` | INTEGER | NOT NULL | 执行时间（Unix 毫秒） |
