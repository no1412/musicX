-- 歌单手动封面（迁移 006）：支持选择歌单内歌曲海报或上传自定义图片。
ALTER TABLE playlists ADD COLUMN cover_track_id TEXT NOT NULL DEFAULT '';
ALTER TABLE playlists ADD COLUMN cover_image TEXT NOT NULL DEFAULT '';
