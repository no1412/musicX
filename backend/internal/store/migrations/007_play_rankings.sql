-- 听歌排行统计（迁移 007）：与播放历史分离，清空最近播放记录不会影响听歌排行。
CREATE TABLE play_rankings (
    user_id         TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,  -- 用户 ID
    track_id        TEXT NOT NULL REFERENCES tracks(id) ON DELETE CASCADE, -- 歌曲 ID
    play_count      INTEGER NOT NULL DEFAULT 0,                            -- 累计播放次数
    total_ms_played INTEGER NOT NULL DEFAULT 0,                            -- 累计播放时长（毫秒）
    last_played_at  INTEGER NOT NULL DEFAULT 0,                            -- 最近一次播放时间（Unix 毫秒）
    PRIMARY KEY (user_id, track_id)
) STRICT;
CREATE INDEX idx_play_rankings_user ON play_rankings(user_id, play_count DESC, last_played_at DESC);

-- 回填已有播放历史的排行统计。
INSERT INTO play_rankings(user_id, track_id, play_count, total_ms_played, last_played_at)
SELECT user_id, track_id, COUNT(1), COALESCE(SUM(ms_played), 0), MAX(played_at)
FROM play_history
GROUP BY user_id, track_id;
