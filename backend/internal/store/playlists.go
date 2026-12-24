package store

import (
	"context"
	"database/sql"
	"errors"
	"strings"
)

func scanPlaylistSummary(sc rowScanner) (*PlaylistSummary, error) {
	var p PlaylistSummary
	var autoCover, chosenCover string
	var hasImage, chosenPresent int
	if err := sc.Scan(&p.ID, &p.Name, &p.Description, &p.CreatedAt, &p.UpdatedAt, &p.TrackCount,
		&autoCover, &chosenCover, &hasImage, &chosenPresent); err != nil {
		return nil, err
	}
	p.CoverSource = "auto"
	p.CoverTrackID = autoCover
	if hasImage != 0 {
		p.CoverSource = "image"
		p.CoverTrackID = ""
	} else if chosenCover != "" && chosenPresent != 0 {
		p.CoverSource = "track"
		p.CoverTrackID = chosenCover
	}
	return &p, nil
}

func (s *Store) ListPlaylists(ctx context.Context, a Access, userID string, q string, limit int) ([]PlaylistSummary, error) {
	scope, scopeArgs := accessibleSQL(a, "t")
	query := `
	SELECT p.id, p.name, p.description, p.created_at, p.updated_at,
		COUNT(t.id) AS track_count,
		COALESCE(MAX(CASE WHEN t.cover_path != '' OR t.has_embedded_cover = 1 THEN t.id END), MIN(t.id), '') AS cover_track,
		p.cover_track_id AS chosen_cover_track,
		CASE WHEN p.cover_image != '' THEN 1 ELSE 0 END AS has_cover_image,
		MAX(CASE WHEN t.id = p.cover_track_id THEN 1 ELSE 0 END) AS chosen_present
	FROM playlists p
	LEFT JOIN playlist_tracks pt ON pt.playlist_id = p.id
	LEFT JOIN tracks t ON t.id = pt.track_id AND t.missing = 0 AND ` + scope + `
	WHERE p.user_id = ?`
	args := append([]any{}, scopeArgs...)
	args = append(args, userID)
	if q = strings.TrimSpace(q); q != "" {
		query += ` AND p.name LIKE ? ESCAPE '\'`
		args = append(args, likeContains(q))
	}
	query += ` GROUP BY p.id ORDER BY p.updated_at DESC, p.id DESC`
	if limit > 0 {
		query += ` LIMIT ?`
		args = append(args, limit)
	}
	rows, err := s.read.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]PlaylistSummary, 0)
	for rows.Next() {
		p, err := scanPlaylistSummary(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, *p)
	}
	return out, rows.Err()
}

// ListPlaylistsPage returns one page of the user's playlists together with the total count.
func (s *Store) ListPlaylistsPage(ctx context.Context, a Access, userID, q string, page, pageSize int) ([]PlaylistSummary, int, error) {
	page, size := normalizePage(page, pageSize)
	if size > 200 {
		size = 200
	}
	scope, scopeArgs := accessibleSQL(a, "t")
	q = strings.TrimSpace(q)
	countQuery := `SELECT COUNT(1) FROM playlists p WHERE p.user_id = ?`
	countArgs := []any{userID}
	if q != "" {
		countQuery += ` AND p.name LIKE ? ESCAPE '\'`
		countArgs = append(countArgs, likeContains(q))
	}
	var total int
	if err := s.read.QueryRowContext(ctx, countQuery, countArgs...).Scan(&total); err != nil {
		return nil, 0, err
	}
	query := `
	SELECT p.id, p.name, p.description, p.created_at, p.updated_at,
		COUNT(t.id) AS track_count,
		COALESCE(MAX(CASE WHEN t.cover_path != '' OR t.has_embedded_cover = 1 THEN t.id END), MIN(t.id), '') AS cover_track,
		p.cover_track_id AS chosen_cover_track,
		CASE WHEN p.cover_image != '' THEN 1 ELSE 0 END AS has_cover_image,
		MAX(CASE WHEN t.id = p.cover_track_id THEN 1 ELSE 0 END) AS chosen_present
	FROM playlists p
	LEFT JOIN playlist_tracks pt ON pt.playlist_id = p.id
	LEFT JOIN tracks t ON t.id = pt.track_id AND t.missing = 0 AND ` + scope + `
	WHERE p.user_id = ?`
	args := append([]any{}, scopeArgs...)
	args = append(args, userID)
	if q != "" {
		query += ` AND p.name LIKE ? ESCAPE '\'`
		args = append(args, likeContains(q))
	}
	query += ` GROUP BY p.id ORDER BY p.updated_at DESC, p.id DESC LIMIT ? OFFSET ?`
	args = append(args, size, (page-1)*size)
	rows, err := s.read.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()
	out := make([]PlaylistSummary, 0)
	for rows.Next() {
		p, err := scanPlaylistSummary(rows)
		if err != nil {
			return nil, 0, err
		}
		out = append(out, *p)
	}
	return out, total, rows.Err()
}

func (s *Store) playlistSummary(ctx context.Context, a Access, userID, id string) (*PlaylistSummary, error) {
	rows, err := s.ListPlaylists(ctx, a, userID, "", 0)
	if err != nil {
		return nil, err
	}
	for i := range rows {
		if rows[i].ID == id {
			return &rows[i], nil
		}
	}
	return nil, ErrNotFound
}

func (s *Store) GetPlaylist(ctx context.Context, a Access, userID, id string) (*Playlist, error) {
	summary, err := s.playlistSummary(ctx, a, userID, id)
	if err != nil {
		return nil, err
	}
	scope, scopeArgs := accessibleSQL(a, "t")
	query := `SELECT ` + trackSelectCols + `
		FROM playlist_tracks pt
		JOIN tracks t ON t.id = pt.track_id
		JOIN albums al ON al.id = t.album_id
		LEFT JOIN playback_positions pp ON pp.user_id = ? AND pp.track_id = t.id
		WHERE pt.playlist_id = ? AND t.missing = 0 AND ` + scope + `
		ORDER BY pt.position ASC, pt.added_at ASC`
	// Placeholders in order: favorites lookup in trackSelectCols, playback_positions join, playlist id, then scope.
	args := []any{userID, userID, id}
	args = append(args, scopeArgs...)
	tracks, err := s.collectTracks(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	if tracks == nil {
		tracks = []Track{}
	}
	return &Playlist{PlaylistSummary: *summary, Tracks: tracks}, nil
}

func (s *Store) CreatePlaylist(ctx context.Context, userID, name, description string) (*PlaylistSummary, error) {
	name = strings.TrimSpace(name)
	if name == "" {
		return nil, invalidf("歌单名称不能为空")
	}
	if len([]rune(name)) > 80 {
		return nil, invalidf("歌单名称不能超过 80 个字符")
	}
	now := NowMS()
	id := newID()
	if _, err := s.write.ExecContext(ctx, `INSERT INTO playlists(id, user_id, name, description, created_at, updated_at) VALUES(?, ?, ?, ?, ?, ?)`,
		id, userID, name, strings.TrimSpace(description), now, now); err != nil {
		return nil, err
	}
	return &PlaylistSummary{ID: id, Name: name, Description: strings.TrimSpace(description), TrackCount: 0, CoverSource: "auto", CreatedAt: now, UpdatedAt: now}, nil
}

func (s *Store) UpdatePlaylist(ctx context.Context, userID, id, name, description string) (*PlaylistSummary, error) {
	name = strings.TrimSpace(name)
	if name == "" {
		return nil, invalidf("歌单名称不能为空")
	}
	if len([]rune(name)) > 80 {
		return nil, invalidf("歌单名称不能超过 80 个字符")
	}
	res, err := s.write.ExecContext(ctx, `UPDATE playlists SET name = ?, description = ?, updated_at = ? WHERE id = ? AND user_id = ?`,
		name, strings.TrimSpace(description), NowMS(), id, userID)
	if err != nil {
		return nil, err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return nil, ErrNotFound
	}
	a := Access{UserID: userID}
	return s.playlistSummary(ctx, a, userID, id)
}

func (s *Store) DeletePlaylist(ctx context.Context, userID, id string) error {
	res, err := s.write.ExecContext(ctx, `DELETE FROM playlists WHERE id = ? AND user_id = ?`, id, userID)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return ErrNotFound
	}
	return nil
}

func (s *Store) playlistOwned(ctx context.Context, userID, id string) (bool, error) {
	var n int
	err := s.read.QueryRowContext(ctx, `SELECT COUNT(1) FROM playlists WHERE id = ? AND user_id = ?`, id, userID).Scan(&n)
	return n > 0, err
}

// PlaylistTrackMembership returns the subset of the user's playlists that already contain trackID.
func (s *Store) PlaylistTrackMembership(ctx context.Context, userID, trackID string) (map[string]bool, error) {
	rows, err := s.read.QueryContext(ctx, `SELECT pt.playlist_id
		FROM playlist_tracks pt JOIN playlists p ON p.id = pt.playlist_id
		WHERE p.user_id = ? AND pt.track_id = ?`, userID, trackID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]bool{}
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		out[id] = true
	}
	return out, rows.Err()
}

// AddPlaylistTrack appends a track. Adding the same track twice is a no-op.
// It intentionally leaves playlists.updated_at untouched so adding a song
// does not reorder the user's playlist list.
func (s *Store) AddPlaylistTrack(ctx context.Context, a Access, userID, playlistID, trackID string) error {
	owned, err := s.playlistOwned(ctx, userID, playlistID)
	if err != nil {
		return err
	}
	if !owned {
		return ErrNotFound
	}
	// Authorization: track must be in an accessible, non-missing library.
	scope, scopeArgs := accessibleSQL(a, "t")
	var ok int
	args := append([]any{trackID}, scopeArgs...)
	if err := s.read.QueryRowContext(ctx, `SELECT COUNT(1) FROM tracks t WHERE t.id = ? AND t.missing = 0 AND `+scope, args...).Scan(&ok); err != nil {
		return err
	}
	if ok == 0 {
		return ErrNotFound
	}
	tx, err := s.write.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var exists int
	if err := tx.QueryRowContext(ctx, `SELECT COUNT(1) FROM playlist_tracks WHERE playlist_id = ? AND track_id = ?`, playlistID, trackID).Scan(&exists); err != nil {
		return err
	}
	if exists == 0 {
		var maxPos sql.NullInt64
		if err := tx.QueryRowContext(ctx, `SELECT MAX(position) FROM playlist_tracks WHERE playlist_id = ?`, playlistID).Scan(&maxPos); err != nil {
			return err
		}
		next := int64(0)
		if maxPos.Valid {
			next = maxPos.Int64 + 1
		}
		now := NowMS()
		if _, err := tx.ExecContext(ctx, `INSERT INTO playlist_tracks(playlist_id, track_id, position, added_at) VALUES(?, ?, ?, ?)`,
			playlistID, trackID, next, now); err != nil {
			return err
		}
	}
	return tx.Commit()
}

func (s *Store) RemovePlaylistTrack(ctx context.Context, userID, playlistID, trackID string) error {
	owned, err := s.playlistOwned(ctx, userID, playlistID)
	if err != nil {
		return err
	}
	if !owned {
		return ErrNotFound
	}
	if _, err := s.write.ExecContext(ctx, `DELETE FROM playlist_tracks WHERE playlist_id = ? AND track_id = ?`, playlistID, trackID); err != nil {
		return err
	}
	_, err = s.write.ExecContext(ctx, `UPDATE playlists SET updated_at = ?,
		cover_track_id = CASE WHEN cover_track_id = ? THEN '' ELSE cover_track_id END WHERE id = ?`, NowMS(), trackID, playlistID)
	return err
}

// ReorderPlaylist assigns positions in the given order. Unknown IDs are ignored;
// tracks not listed keep their relative order after the listed ones.
func (s *Store) ReorderPlaylist(ctx context.Context, userID, playlistID string, trackIDs []string) error {
	owned, err := s.playlistOwned(ctx, userID, playlistID)
	if err != nil {
		return err
	}
	if !owned {
		return ErrNotFound
	}
	tx, err := s.write.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	rows, err := tx.QueryContext(ctx, `SELECT track_id FROM playlist_tracks WHERE playlist_id = ? ORDER BY position ASC, added_at ASC`, playlistID)
	if err != nil {
		return err
	}
	existing := make([]string, 0)
	for rows.Next() {
		var tid string
		if err := rows.Scan(&tid); err != nil {
			rows.Close()
			return err
		}
		existing = append(existing, tid)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	known := map[string]bool{}
	for _, tid := range existing {
		known[tid] = true
	}
	final := make([]string, 0, len(existing))
	seen := map[string]bool{}
	for _, tid := range trackIDs {
		if known[tid] && !seen[tid] {
			final = append(final, tid)
			seen[tid] = true
		}
	}
	for _, tid := range existing {
		if !seen[tid] {
			final = append(final, tid)
		}
	}
	for i, tid := range final {
		if _, err := tx.ExecContext(ctx, `UPDATE playlist_tracks SET position = ? WHERE playlist_id = ? AND track_id = ?`, i, playlistID, tid); err != nil {
			return err
		}
	}
	if _, err := tx.ExecContext(ctx, `UPDATE playlists SET updated_at = ? WHERE id = ?`, NowMS(), playlistID); err != nil {
		return err
	}
	return tx.Commit()
}

// SetPlaylistCover updates a playlist's cover. Provide trackID (a track in the
// playlist with artwork) or an image data URL; both empty resets to the
// automatic cover.
func (s *Store) SetPlaylistCover(ctx context.Context, a Access, userID, playlistID, trackID, image string) (*PlaylistSummary, error) {
	owned, err := s.playlistOwned(ctx, userID, playlistID)
	if err != nil {
		return nil, err
	}
	if !owned {
		return nil, ErrNotFound
	}
	if trackID != "" {
		scope, scopeArgs := accessibleSQL(a, "t")
		args := make([]any, 0, 2+len(scopeArgs))
		args = append(args, playlistID, trackID)
		args = append(args, scopeArgs...)
		var hasCover int
		err := s.read.QueryRowContext(ctx, `SELECT CASE WHEN t.cover_path != '' OR t.has_embedded_cover = 1 THEN 1 ELSE 0 END
			FROM playlist_tracks pt JOIN tracks t ON t.id = pt.track_id
			WHERE pt.playlist_id = ? AND pt.track_id = ? AND t.missing = 0 AND `+scope, args...).Scan(&hasCover)
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrNotFound
		}
		if err != nil {
			return nil, err
		}
		if hasCover == 0 {
			return nil, invalidf("所选歌曲没有可用的封面海报")
		}
	}
	now := NowMS()
	var res sql.Result
	switch {
	case trackID != "":
		res, err = s.write.ExecContext(ctx,
			`UPDATE playlists SET cover_track_id = ?, cover_image = '', updated_at = ? WHERE id = ? AND user_id = ?`,
			trackID, now, playlistID, userID)
	case image != "":
		res, err = s.write.ExecContext(ctx,
			`UPDATE playlists SET cover_track_id = '', cover_image = ?, updated_at = ? WHERE id = ? AND user_id = ?`,
			image, now, playlistID, userID)
	default:
		res, err = s.write.ExecContext(ctx,
			`UPDATE playlists SET cover_track_id = '', cover_image = '', updated_at = ? WHERE id = ? AND user_id = ?`,
			now, playlistID, userID)
	}
	if err != nil {
		return nil, err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return nil, ErrNotFound
	}
	return s.playlistSummary(ctx, a, userID, playlistID)
}

// GetPlaylistCoverImage returns the stored uploaded cover data URL, if any.
func (s *Store) GetPlaylistCoverImage(ctx context.Context, userID, playlistID string) (string, error) {
	var image string
	err := s.read.QueryRowContext(ctx, `SELECT cover_image FROM playlists WHERE id = ? AND user_id = ?`, playlistID, userID).Scan(&image)
	if errors.Is(err, sql.ErrNoRows) {
		return "", ErrNotFound
	}
	return image, err
}

// --- favorites & playback positions ---

func (s *Store) AddFavorite(ctx context.Context, a Access, userID, trackID string) error {
	scope, scopeArgs := accessibleSQL(a, "t")
	var ok int
	args := append([]any{trackID}, scopeArgs...)
	if err := s.read.QueryRowContext(ctx, `SELECT COUNT(1) FROM tracks t WHERE t.id = ? AND t.missing = 0 AND `+scope, args...).Scan(&ok); err != nil {
		return err
	}
	if ok == 0 {
		return ErrNotFound
	}
	_, err := s.write.ExecContext(ctx, `INSERT OR IGNORE INTO favorites(user_id, track_id, created_at) VALUES(?, ?, ?)`, userID, trackID, NowMS())
	return err
}

func (s *Store) RemoveFavorite(ctx context.Context, userID, trackID string) error {
	_, err := s.write.ExecContext(ctx, `DELETE FROM favorites WHERE user_id = ? AND track_id = ?`, userID, trackID)
	return err
}

// ListProgressTracks returns tracks with a recent saved playback position, most recent first.
func (s *Store) ListProgressTracks(ctx context.Context, a Access, userID string, limit int) ([]Track, error) {
	if limit <= 0 || limit > 100 {
		limit = 20
	}
	scope, scopeArgs := accessibleSQL(a, "t")
	cutoff := NowMS() - 30*24*3600*1000
	query := `SELECT ` + trackSelectCols + trackFrom + `
		WHERE t.missing = 0 AND pp.position_ms > 0 AND pp.updated_at >= ? AND ` + scope + `
		ORDER BY pp.updated_at DESC LIMIT ?`
	args := []any{userID, userID, cutoff}
	args = append(args, scopeArgs...)
	args = append(args, limit)
	return s.collectTracks(ctx, query, args...)
}

// ClearHistory removes the user's recent play list. All-time ranking stats in
// play_rankings are intentionally kept.
func (s *Store) ClearHistory(ctx context.Context, userID string) error {
	_, err := s.write.ExecContext(ctx, `DELETE FROM play_history WHERE user_id = ?`, userID)
	return err
}

// SavePositions upserts playback positions in a single short transaction.
func (s *Store) SavePositions(ctx context.Context, userID string, positions map[string]int64) error {
	if len(positions) == 0 {
		return nil
	}
	tx, err := s.write.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	now := NowMS()
	stmt, err := tx.PrepareContext(ctx, `INSERT INTO playback_positions(user_id, track_id, position_ms, updated_at) VALUES(?, ?, ?, ?)
		ON CONFLICT(user_id, track_id) DO UPDATE SET position_ms = excluded.position_ms, updated_at = excluded.updated_at`)
	if err != nil {
		return err
	}
	defer stmt.Close()
	for trackID, pos := range positions {
		if pos < 0 {
			pos = 0
		}
		if _, err := stmt.ExecContext(ctx, userID, trackID, pos, now); err != nil {
			return err
		}
	}
	return tx.Commit()
}
