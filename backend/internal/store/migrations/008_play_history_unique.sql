-- 最近播放按歌曲去重（迁移 008）：每个用户每首歌只保留最近一条播放记录。
-- 听歌排行统计已独立存储在 play_rankings，删除旧记录不会影响排行。
DELETE FROM play_history
WHERE EXISTS (
    SELECT 1 FROM play_history newer
    WHERE newer.user_id = play_history.user_id
      AND newer.track_id = play_history.track_id
      AND (
          newer.played_at > play_history.played_at
          OR (newer.played_at = play_history.played_at AND newer.id > play_history.id)
      )
);
CREATE UNIQUE INDEX idx_history_user_track ON play_history(user_id, track_id);
