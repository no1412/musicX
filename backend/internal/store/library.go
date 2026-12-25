package store

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"unicode/utf8"
)

const trackSelectCols = `t.id, t.library_id, t.title, t.artist_display, t.album_id, al.title, t.album_artist,
	t.disc_no, t.track_no, t.year, t.duration_ms, t.bitrate, t.sample_rate, t.bit_depth, t.channels,
	t.format, t.codec, t.genre, t.has_embedded_cover, t.cover_path, t.created_at, t.updated_at,
	t.file_path, t.file_mtime, t.file_size, t.lyrics,
	COALESCE((SELECT GROUP_CONCAT(name, char(31)) FROM (
		SELECT ar.name AS name FROM track_artists ta JOIN artists ar ON ar.id = ta.artist_id
		WHERE ta.track_id = t.id ORDER BY ta.position
	)), '') AS artist_names,
	COALESCE((SELECT GROUP_CONCAT(artist_id, char(31)) FROM (
		SELECT ta.artist_id AS artist_id FROM track_artists ta
		WHERE ta.track_id = t.id ORDER BY ta.position
	)), '') AS artist_ids,
	EXISTS(SELECT 1 FROM favorites fav WHERE fav.user_id = ? AND fav.track_id = t.id) AS is_fav,
	COALESCE(pp.position_ms, 0) AS progress_ms`

const trackFrom = ` FROM tracks t
	JOIN albums al ON al.id = t.album_id
	LEFT JOIN playback_positions pp ON pp.user_id = ? AND pp.track_id = t.id`

type rowScanner interface {
	Scan(dest ...any) error
}

func scanTrack(sc rowScanner) (*Track, error) {
	var t Track
	var embedded int
	var names, ids string
	if err := sc.Scan(
		&t.ID, &t.LibraryID, &t.Title, &t.ArtistDisplay, &t.AlbumID, &t.AlbumTitle, &t.AlbumArtist,
		&t.DiscNo, &t.TrackNo, &t.Year, &t.DurationMS, &t.Bitrate, &t.SampleRate, &t.BitDepth, &t.Channels,
		&t.Format, &t.Codec, &t.Genre, &embedded, &t.CoverPath, &t.CreatedAt, &t.UpdatedAt,
		&t.FilePath, &t.FileMtime, &t.FileSize, &t.Lyrics, &names, &ids, &t.IsFavorite, &t.ProgressMS,
	); err != nil {
		return nil, err
	}
	t.Embedded = embedded != 0
	t.HasCover = t.Embedded || strings.TrimSpace(t.CoverPath) != ""
	if names != "" {
		t.Artists = strings.Split(names, "\x1f")
	} else if t.ArtistDisplay != "" {
		t.Artists = []string{t.ArtistDisplay}
	} else {
		t.Artists = []string{}
	}
	if ids != "" {
		t.ArtistIDs = strings.Split(ids, "\x1f")
	} else {
		t.ArtistIDs = []string{}
	}
	return &t, nil
}

func likeContains(q string) string {
	r := strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`)
	return "%" + r.Replace(q) + "%"
}

func (s *Store) collectTracks(ctx context.Context, query string, args ...any) ([]Track, error) {
	rows, err := s.read.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]Track, 0)
	for rows.Next() {
		t, err := scanTrack(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, *t)
	}
	return out, rows.Err()
}

func trackOrder(sort string) string {
	switch sort {
	case "recent":
		return "t.created_at DESC, t.id DESC"
	case "artist":
		return "t.artist_display COLLATE NOCASE ASC, t.title COLLATE NOCASE ASC, t.id ASC"
	case "album":
		return "al.title COLLATE NOCASE ASC, t.disc_no ASC, t.track_no ASC, t.id ASC"
	default:
		return "t.title COLLATE NOCASE ASC, t.id ASC"
	}
}

func buildTrackWhere(a Access, f TrackFilter) ([]string, []any) {
	where := []string{"t.missing = 0"}
	args := []any{}
	scope, scopeArgs := accessibleSQL(a, "t")
	where = append(where, scope)
	args = append(args, scopeArgs...)
	q := strings.TrimSpace(f.Query)
	if q != "" {
		pat := likeContains(q)
		where = append(where, `(t.title LIKE ? ESCAPE '\' OR t.artist_display LIKE ? ESCAPE '\' OR al.title LIKE ? ESCAPE '\')`)
		args = append(args, pat, pat, pat)
	}
	if f.AlbumID != "" {
		where = append(where, "t.album_id = ?")
		args = append(args, f.AlbumID)
	}
	if f.ArtistID != "" {
		where = append(where, "EXISTS (SELECT 1 FROM track_artists tx WHERE tx.track_id = t.id AND tx.artist_id = ?)")
		args = append(args, f.ArtistID)
	}
	if f.Favorite {
		where = append(where, "EXISTS (SELECT 1 FROM favorites ff WHERE ff.user_id = ? AND ff.track_id = t.id)")
		args = append(args, a.UserID)
	}
	return where, args
}

func (s *Store) ListTracks(ctx context.Context, a Access, f TrackFilter) ([]Track, int, error) {
	page, size := normalizePage(f.Page, f.PageSize)
	where, wargs := buildTrackWhere(a, f)
	whereSQL := strings.Join(where, " AND ")
	var total int
	if err := s.read.QueryRowContext(ctx, `SELECT COUNT(1) FROM tracks t JOIN albums al ON al.id = t.album_id WHERE `+whereSQL, wargs...).Scan(&total); err != nil {
		return nil, 0, err
	}
	query := `SELECT ` + trackSelectCols + trackFrom + ` WHERE ` + whereSQL + ` ORDER BY ` + trackOrder(f.Sort) + ` LIMIT ? OFFSET ?`
	args := make([]any, 0, 2+len(wargs)+2)
	args = append(args, a.UserID, a.UserID)
	args = append(args, wargs...)
	args = append(args, size, (page-1)*size)
	tracks, err := s.collectTracks(ctx, query, args...)
	if err != nil {
		return nil, 0, err
	}
	return tracks, total, nil
}

// ListRandomTracks returns a deterministic pseudo-random ordering of all accessible tracks
// for the given seed. Stable paging lets clients lazily extend a shuffled queue without
// loading the entire library up front. Excluded track IDs are removed from every page.
func (s *Store) ListRandomTracks(ctx context.Context, a Access, seed int64, page, pageSize int, exclude []string) ([]Track, int, error) {
	page, size := normalizePage(page, pageSize)
	if size > 200 {
		size = 200
	}
	if seed <= 0 {
		seed = 1
	}
	seed = seed % 2147483647
	if seed <= 0 {
		seed += 2147483646
	}
	where := []string{"t.missing = 0"}
	args := []any{}
	scope, scopeArgs := accessibleSQL(a, "t")
	where = append(where, scope)
	args = append(args, scopeArgs...)
	if len(exclude) > 0 {
		if len(exclude) > 200 {
			exclude = exclude[:200]
		}
		placeholders := make([]string, 0, len(exclude))
		for _, id := range exclude {
			id = strings.TrimSpace(id)
			if id == "" {
				continue
			}
			placeholders = append(placeholders, "?")
			args = append(args, id)
		}
		if len(placeholders) > 0 {
			where = append(where, "t.id NOT IN ("+strings.Join(placeholders, ",")+")")
		}
	}
	whereSQL := strings.Join(where, " AND ")
	var total int
	if err := s.read.QueryRowContext(ctx, `SELECT COUNT(1) FROM tracks t JOIN albums al ON al.id = t.album_id WHERE `+whereSQL, args...).Scan(&total); err != nil {
		return nil, 0, err
	}
	// original/"0" means keep the source bitrate; a nonlinear xorshift/multiply mix of the
	// rowid and seed scatters tracks across the library for any seed while staying
	// deterministic so pages never overlap or skip. SQLite has no XOR operator, so
	// a ^ b is expressed as (a | b) - (a & b).
	orderExpr, orderArgs := randomOrderExpr(seed)
	query := `SELECT ` + trackSelectCols + trackFrom + ` WHERE ` + whereSQL +
		` ORDER BY ` + orderExpr + ` ASC, t.id ASC LIMIT ? OFFSET ?`
	qargs := make([]any, 0, 2+len(args)+len(orderArgs)+2)
	qargs = append(qargs, a.UserID, a.UserID)
	qargs = append(qargs, args...)
	qargs = append(qargs, orderArgs...)
	qargs = append(qargs, size, (page-1)*size)
	tracks, err := s.collectTracks(ctx, query, qargs...)
	if err != nil {
		return nil, 0, err
	}
	return tracks, total, nil
}

// randomOrderExpr builds a SQLite order expression with positional seed placeholders.
func randomOrderExpr(seed int64) (string, []any) {
	seed = seed % 2147483647
	x := `(((t.rowid * 1103515245 + ?) & 2147483647))`
	for i, shift := 0, 15; i < 2; i, shift = i+1, shift-2 {
		shifted := fmt.Sprintf("((%s) >> %d)", x, shift)
		xored := fmt.Sprintf("(((%s) | (%s)) - ((%s) & (%s)))", x, shifted, x, shifted)
		x = fmt.Sprintf("(((%s) * 1103515245) & 2147483647)", xored)
	}
	n := strings.Count(x, "?")
	args := make([]any, n)
	for i := range args {
		args[i] = seed
	}
	return x, args
}

// TrackLocation resolves a display-friendly location: the library name plus the file's
// path relative to the library root. Raw server root paths are never exposed.
func (s *Store) TrackLocation(ctx context.Context, libraryID, filePath string) (string, string, error) {
	var name, root string
	err := s.read.QueryRowContext(ctx, `SELECT name, root_path FROM libraries WHERE id = ?`, libraryID).Scan(&name, &root)
	if errors.Is(err, sql.ErrNoRows) {
		return "", "", nil
	}
	if err != nil {
		return "", "", err
	}
	rel, err := filepath.Rel(root, filePath)
	if err != nil || rel == "." || rel == ".." || strings.HasPrefix(rel, ".."+string(os.PathSeparator)) || filepath.IsAbs(rel) {
		rel = filepath.Base(filePath)
	}
	return name, filepath.ToSlash(rel), nil
}

func (s *Store) GetTrack(ctx context.Context, a Access, userID, id string) (*Track, error) {
	scope, scopeArgs := accessibleSQL(a, "t")
	query := `SELECT ` + trackSelectCols + trackFrom + ` WHERE t.id = ? AND t.missing = 0 AND ` + scope
	args := []any{userID, userID, id}
	args = append(args, scopeArgs...)
	rows, err := s.collectTracks(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	if len(rows) == 0 {
		return nil, ErrNotFound
	}
	return &rows[0], nil
}

const maxRecentHistory = 100

// ListHistory returns the caller's most recently played tracks (one latest entry
// per track), capped at 100 entries.
func (s *Store) ListHistory(ctx context.Context, a Access, page, pageSize int) ([]HistoryEntry, int, error) {
	page, size := normalizePage(page, pageSize)
	if size > 200 {
		size = 200
	}
	scope, scopeArgs := accessibleSQL(a, "t")
	whereSQL := `h.user_id = ? AND t.missing = 0 AND ` + scope
	countArgs := append([]any{a.UserID}, scopeArgs...)
	var rawTotal int
	if err := s.read.QueryRowContext(ctx, `SELECT COUNT(1) FROM play_history h JOIN tracks t ON t.id = h.track_id WHERE `+whereSQL, countArgs...).Scan(&rawTotal); err != nil {
		return nil, 0, err
	}
	total := rawTotal
	if total > maxRecentHistory {
		total = maxRecentHistory
	}
	offset := (page - 1) * size
	if offset >= maxRecentHistory || total == 0 {
		return []HistoryEntry{}, total, nil
	}
	limit := size
	if offset+limit > maxRecentHistory {
		limit = maxRecentHistory - offset
	}
	query := `SELECT h.id, h.played_at, h.ms_played, ` + trackSelectCols + `
		FROM play_history h JOIN tracks t ON t.id = h.track_id
		JOIN albums al ON al.id = t.album_id
		LEFT JOIN playback_positions pp ON pp.user_id = ? AND pp.track_id = t.id
		WHERE ` + whereSQL + ` ORDER BY h.played_at DESC, h.id DESC LIMIT ? OFFSET ?`
	args := []any{a.UserID, a.UserID}
	args = append(args, countArgs...)
	args = append(args, limit, offset)
	rows, err := s.read.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()
	out := make([]HistoryEntry, 0)
	for rows.Next() {
		var e HistoryEntry
		var embedded int
		var names, ids string
		if err := rows.Scan(&e.ID, &e.PlayedAt, &e.MSPlayed,
			&e.Track.ID, &e.Track.LibraryID, &e.Track.Title, &e.Track.ArtistDisplay, &e.Track.AlbumID, &e.Track.AlbumTitle, &e.Track.AlbumArtist,
			&e.Track.DiscNo, &e.Track.TrackNo, &e.Track.Year, &e.Track.DurationMS, &e.Track.Bitrate, &e.Track.SampleRate, &e.Track.BitDepth, &e.Track.Channels,
			&e.Track.Format, &e.Track.Codec, &e.Track.Genre, &embedded, &e.Track.CoverPath, &e.Track.CreatedAt, &e.Track.UpdatedAt,
			&e.Track.FilePath, &e.Track.FileMtime, &e.Track.FileSize, &e.Track.Lyrics, &names, &ids, &e.Track.IsFavorite, &e.Track.ProgressMS,
		); err != nil {
			return nil, 0, err
		}
		e.Track.Embedded = embedded != 0
		e.Track.HasCover = e.Track.Embedded || strings.TrimSpace(e.Track.CoverPath) != ""
		if names != "" {
			e.Track.Artists = strings.Split(names, "\x1f")
		} else {
			e.Track.Artists = []string{e.Track.ArtistDisplay}
		}
		if ids != "" {
			e.Track.ArtistIDs = strings.Split(ids, "\x1f")
		} else {
			e.Track.ArtistIDs = []string{}
		}
		out = append(out, e)
	}
	return out, total, rows.Err()
}

// ListHistoryRanking returns the caller's all-time play stats per track, ordered
// by total play count (highest first). It reads the dedicated play_rankings table
// so clearing the recent-play list does not erase ranking history.
func (s *Store) ListHistoryRanking(ctx context.Context, a Access, page, pageSize int) ([]HistoryRanking, int, error) {
	page, size := normalizePage(page, pageSize)
	if size > 200 {
		size = 200
	}
	scope, scopeArgs := accessibleSQL(a, "t")
	whereSQL := `pr.user_id = ? AND t.missing = 0 AND ` + scope
	countArgs := append([]any{a.UserID}, scopeArgs...)
	var total int
	if err := s.read.QueryRowContext(ctx, `SELECT COUNT(1) FROM play_rankings pr JOIN tracks t ON t.id = pr.track_id WHERE `+whereSQL, countArgs...).Scan(&total); err != nil {
		return nil, 0, err
	}
	query := `SELECT pr.track_id, pr.play_count, pr.total_ms_played, pr.last_played_at, ` + trackSelectCols + `
		FROM play_rankings pr JOIN tracks t ON t.id = pr.track_id
		JOIN albums al ON al.id = t.album_id
		LEFT JOIN playback_positions pp ON pp.user_id = ? AND pp.track_id = t.id
		WHERE ` + whereSQL + `
		ORDER BY pr.play_count DESC, pr.last_played_at DESC, t.title COLLATE NOCASE ASC, t.id ASC
		LIMIT ? OFFSET ?`
	// Placeholder order: favorites (trackSelectCols) -> progress join -> ranking user -> scope args.
	args := []any{a.UserID, a.UserID}
	args = append(args, countArgs...)
	args = append(args, size, (page-1)*size)
	rows, err := s.read.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()
	out := make([]HistoryRanking, 0)
	for rows.Next() {
		var r HistoryRanking
		var embedded int
		var names, ids string
		if err := rows.Scan(&r.Track.ID, &r.PlayCount, &r.TotalMSPlayed, &r.LastPlayedAt,
			&r.Track.ID, &r.Track.LibraryID, &r.Track.Title, &r.Track.ArtistDisplay, &r.Track.AlbumID, &r.Track.AlbumTitle, &r.Track.AlbumArtist,
			&r.Track.DiscNo, &r.Track.TrackNo, &r.Track.Year, &r.Track.DurationMS, &r.Track.Bitrate, &r.Track.SampleRate, &r.Track.BitDepth, &r.Track.Channels,
			&r.Track.Format, &r.Track.Codec, &r.Track.Genre, &embedded, &r.Track.CoverPath, &r.Track.CreatedAt, &r.Track.UpdatedAt,
			&r.Track.FilePath, &r.Track.FileMtime, &r.Track.FileSize, &r.Track.Lyrics, &names, &ids, &r.Track.IsFavorite, &r.Track.ProgressMS,
		); err != nil {
			return nil, 0, err
		}
		r.Track.Embedded = embedded != 0
		r.Track.HasCover = r.Track.Embedded || strings.TrimSpace(r.Track.CoverPath) != ""
		if names != "" {
			r.Track.Artists = strings.Split(names, "\x1f")
		} else if r.Track.ArtistDisplay != "" {
			r.Track.Artists = []string{r.Track.ArtistDisplay}
		} else {
			r.Track.Artists = []string{}
		}
		if ids != "" {
			r.Track.ArtistIDs = strings.Split(ids, "\x1f")
		} else {
			r.Track.ArtistIDs = []string{}
		}
		out = append(out, r)
	}
	return out, total, rows.Err()
}

// AddHistory records the latest play of a track in the recent list and updates the
// all-time ranking stats. A track keeps a single recent entry per user.
func (s *Store) AddHistory(ctx context.Context, userID, trackID string, msPlayed int64) error {
	tx, err := s.write.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	now := NowMS()
	if _, err := tx.ExecContext(ctx, `INSERT INTO play_history(id, user_id, track_id, played_at, ms_played) VALUES(?, ?, ?, ?, ?)
		ON CONFLICT(user_id, track_id) DO UPDATE SET
			played_at = excluded.played_at,
			ms_played = excluded.ms_played`,
		newID(), userID, trackID, now, msPlayed); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, `INSERT INTO play_rankings(user_id, track_id, play_count, total_ms_played, last_played_at)
		VALUES(?, ?, 1, ?, ?)
		ON CONFLICT(user_id, track_id) DO UPDATE SET
			play_count = play_rankings.play_count + 1,
			total_ms_played = play_rankings.total_ms_played + excluded.total_ms_played,
			last_played_at = excluded.last_played_at`,
		userID, trackID, msPlayed, now); err != nil {
		return err
	}
	return tx.Commit()
}

func (s *Store) Stats(ctx context.Context, a Access, userID string) (HomeStats, error) {
	st := HomeStats{}
	scope, scopeArgs := accessibleSQL(a, "t")
	base := ` FROM tracks t JOIN albums al ON al.id = t.album_id WHERE t.missing = 0 AND ` + scope
	if err := s.read.QueryRowContext(ctx, `SELECT COUNT(1)`+base, scopeArgs...).Scan(&st.Tracks); err != nil {
		return st, err
	}
	if err := s.read.QueryRowContext(ctx, `SELECT COUNT(DISTINCT t.album_id)`+base, scopeArgs...).Scan(&st.Albums); err != nil {
		return st, err
	}
	if err := s.read.QueryRowContext(ctx, `SELECT COUNT(DISTINCT ta.artist_id) FROM track_artists ta JOIN tracks t ON t.id = ta.track_id JOIN albums al ON al.id = t.album_id WHERE t.missing = 0 AND `+scope, scopeArgs...).Scan(&st.Artists); err != nil {
		return st, err
	}
	if err := s.read.QueryRowContext(ctx, `SELECT COUNT(1) FROM playlists WHERE user_id = ?`, userID).Scan(&st.Playlists); err != nil {
		return st, err
	}
	return st, nil
}

// --- albums ---

const albumAggSelect = `SELECT al.id, al.title, al.album_artist,
	COALESCE(MAX(NULLIF(t.year, 0)), al.year, 0) AS yr,
	COUNT(DISTINCT t.id) AS track_count,
	COALESCE(SUM(t.duration_ms), 0) AS duration_ms,
	COALESCE(MAX(CASE WHEN t.cover_path != '' OR t.has_embedded_cover = 1 THEN t.id END), MIN(t.id)) AS cover_track
	FROM albums al JOIN tracks t ON t.album_id = al.id`

func scanAlbum(sc rowScanner) (*AlbumSummary, error) {
	var al AlbumSummary
	if err := sc.Scan(&al.ID, &al.Title, &al.AlbumArtist, &al.Year, &al.TrackCount, &al.DurationMS, &al.CoverTrackID); err != nil {
		return nil, err
	}
	return &al, nil
}

func (s *Store) ListAlbums(ctx context.Context, a Access, q string, page, pageSize int) ([]AlbumSummary, int, error) {
	page, size := normalizePage(page, pageSize)
	where := []string{"t.missing = 0"}
	args := []any{}
	scope, scopeArgs := accessibleSQL(a, "t")
	where = append(where, scope)
	args = append(args, scopeArgs...)
	if q = strings.TrimSpace(q); q != "" {
		pat := likeContains(q)
		where = append(where, `(al.title LIKE ? ESCAPE '\' OR al.album_artist LIKE ? ESCAPE '\')`)
		args = append(args, pat, pat)
	}
	whereSQL := strings.Join(where, " AND ")
	var total int
	if err := s.read.QueryRowContext(ctx, `SELECT COUNT(1) FROM (SELECT al.id`+` FROM albums al JOIN tracks t ON t.album_id = al.id WHERE `+whereSQL+` GROUP BY al.id)`, args...).Scan(&total); err != nil {
		return nil, 0, err
	}
	query := albumAggSelect + ` WHERE ` + whereSQL + ` GROUP BY al.id ORDER BY al.title COLLATE NOCASE ASC, al.id ASC LIMIT ? OFFSET ?`
	qargs := append(append([]any{}, args...), size, (page-1)*size)
	rows, err := s.read.QueryContext(ctx, query, qargs...)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()
	out := make([]AlbumSummary, 0)
	for rows.Next() {
		al, err := scanAlbum(rows)
		if err != nil {
			return nil, 0, err
		}
		out = append(out, *al)
	}
	return out, total, rows.Err()
}

func (s *Store) GetAlbum(ctx context.Context, a Access, albumID string) (*AlbumSummary, []Track, error) {
	scope, scopeArgs := accessibleSQL(a, "t")
	query := albumAggSelect + ` WHERE t.missing = 0 AND al.id = ? AND ` + scope + ` GROUP BY al.id`
	args := append([]any{albumID}, scopeArgs...)
	al, err := scanAlbum(s.read.QueryRowContext(ctx, query, args...))
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil, ErrNotFound
	}
	if err != nil {
		return nil, nil, err
	}
	tracks, _, err := s.ListTracks(ctx, a, TrackFilter{AlbumID: albumID, Sort: "album", Page: 1, PageSize: 500})
	if err != nil {
		return nil, nil, err
	}
	return al, tracks, nil
}

func (s *Store) AlbumsByArtist(ctx context.Context, a Access, artistID string) ([]AlbumSummary, error) {
	scope, scopeArgs := accessibleSQL(a, "t")
	query := albumAggSelect + ` JOIN track_artists ta ON ta.track_id = t.id AND ta.artist_id = ?
		WHERE t.missing = 0 AND ` + scope + ` GROUP BY al.id ORDER BY al.year DESC, al.title COLLATE NOCASE ASC`
	args := append([]any{artistID}, scopeArgs...)
	rows, err := s.read.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]AlbumSummary, 0)
	for rows.Next() {
		al, err := scanAlbum(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, *al)
	}
	return out, rows.Err()
}

// --- artists ---

const artistAggSelect = `SELECT ar.id, ar.name, COUNT(DISTINCT t.id) AS track_count, COUNT(DISTINCT t.album_id) AS album_count,
	COALESCE(MAX(CASE WHEN t.cover_path != '' OR t.has_embedded_cover = 1 THEN t.id END), MIN(t.id)) AS cover_track
	FROM artists ar JOIN track_artists ta ON ta.artist_id = ar.id JOIN tracks t ON t.id = ta.track_id`

func scanArtist(sc rowScanner) (*ArtistSummary, error) {
	var ar ArtistSummary
	if err := sc.Scan(&ar.ID, &ar.Name, &ar.TrackCount, &ar.AlbumCount, &ar.CoverTrackID); err != nil {
		return nil, err
	}
	return &ar, nil
}

func (s *Store) ListArtists(ctx context.Context, a Access, q string, page, pageSize int) ([]ArtistSummary, int, error) {
	page, size := normalizePage(page, pageSize)
	where := []string{"t.missing = 0"}
	args := []any{}
	scope, scopeArgs := accessibleSQL(a, "t")
	where = append(where, scope)
	args = append(args, scopeArgs...)
	if q = strings.TrimSpace(q); q != "" {
		where = append(where, `ar.name LIKE ? ESCAPE '\'`)
		args = append(args, likeContains(q))
	}
	whereSQL := strings.Join(where, " AND ")
	var total int
	if err := s.read.QueryRowContext(ctx, `SELECT COUNT(1) FROM (SELECT ar.id FROM artists ar JOIN track_artists ta ON ta.artist_id = ar.id JOIN tracks t ON t.id = ta.track_id WHERE `+whereSQL+` GROUP BY ar.id)`, args...).Scan(&total); err != nil {
		return nil, 0, err
	}
	query := artistAggSelect + ` WHERE ` + whereSQL + ` GROUP BY ar.id ORDER BY ar.name COLLATE NOCASE ASC LIMIT ? OFFSET ?`
	qargs := append(append([]any{}, args...), size, (page-1)*size)
	rows, err := s.read.QueryContext(ctx, query, qargs...)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()
	out := make([]ArtistSummary, 0)
	for rows.Next() {
		ar, err := scanArtist(rows)
		if err != nil {
			return nil, 0, err
		}
		out = append(out, *ar)
	}
	return out, total, rows.Err()
}

func (s *Store) GetArtist(ctx context.Context, a Access, artistID string) (*ArtistSummary, error) {
	scope, scopeArgs := accessibleSQL(a, "t")
	query := artistAggSelect + ` WHERE t.missing = 0 AND ar.id = ? AND ` + scope + ` GROUP BY ar.id`
	args := append([]any{artistID}, scopeArgs...)
	ar, err := scanArtist(s.read.QueryRowContext(ctx, query, args...))
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	return ar, err
}

// --- search ---

func ftsQuery(terms []string) string {
	parts := make([]string, 0, len(terms))
	for _, term := range terms {
		parts = append(parts, `"`+strings.ReplaceAll(term, `"`, `""`)+`"`)
	}
	return strings.Join(parts, " AND ")
}

// SearchTracks uses the FTS5 trigram index when every term has at least 3 characters,
// and falls back to per-term LIKE predicates for shorter queries (common with CJK).
func (s *Store) SearchTracks(ctx context.Context, a Access, q string, limit int) ([]Track, error) {
	q = strings.TrimSpace(q)
	if q == "" {
		return []Track{}, nil
	}
	if limit <= 0 || limit > 100 {
		limit = 30
	}
	terms := strings.Fields(q)
	where := []string{"t.missing = 0"}
	args := []any{}
	scope, scopeArgs := accessibleSQL(a, "t")
	where = append(where, scope)
	args = append(args, scopeArgs...)

	useFTS := len(terms) > 0
	for _, term := range terms {
		if utf8.RuneCountInString(term) < 3 {
			useFTS = false
			break
		}
	}
	if strings.ContainsAny(q, `"*():^`) {
		// Quoting protects most syntax; fall back for pathological input.
		if strings.Contains(q, `"`) {
			useFTS = false
		}
	}
	if useFTS {
		where = append(where, "t.id IN (SELECT track_id FROM tracks_fts WHERE tracks_fts MATCH ?)")
		args = append(args, ftsQuery(terms))
	} else {
		for _, term := range terms {
			pat := likeContains(term)
			where = append(where, `(t.title LIKE ? ESCAPE '\' OR t.artist_display LIKE ? ESCAPE '\' OR al.title LIKE ? ESCAPE '\')`)
			args = append(args, pat, pat, pat)
		}
	}
	whereSQL := strings.Join(where, " AND ")
	query := `SELECT ` + trackSelectCols + trackFrom + ` WHERE ` + whereSQL + ` ORDER BY t.title COLLATE NOCASE ASC LIMIT ?`
	qargs := make([]any, 0, 2+len(args)+1)
	qargs = append(qargs, a.UserID, a.UserID)
	qargs = append(qargs, args...)
	qargs = append(qargs, limit)
	return s.collectTracks(ctx, query, qargs...)
}

// AccessibleTrackIDs is used by tests and admin tooling.
func (s *Store) AccessibleTrackIDs(ctx context.Context, a Access) ([]string, error) {
	scope, scopeArgs := accessibleSQL(a, "t")
	rows, err := s.read.QueryContext(ctx, `SELECT t.id FROM tracks t WHERE t.missing = 0 AND `+scope, scopeArgs...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	ids := make([]string, 0)
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		ids = append(ids, id)
	}
	return ids, rows.Err()
}

func (s *Store) String() string { return fmt.Sprintf("store(%s)", s.path) }
