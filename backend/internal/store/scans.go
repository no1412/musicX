package store

import (
	"context"
	"database/sql"
	"errors"
	"strings"
	"time"

	"github.com/google/uuid"
)

var (
	albumNamespace  = uuid.MustParse("5f2f06e2-6c9f-4d7e-9d0a-7b6e9a1c2a01")
	artistNamespace = uuid.MustParse("5f2f06e2-6c9f-4d7e-9d0a-7b6e9a1c2a02")
)

// ScannedTrack is the normalized output of probing one audio file.
type ScannedTrack struct {
	FilePath      string
	FileSize      int64
	FileMtime     int64
	Format        string
	Codec         string
	SampleRate    int
	BitDepth      int
	Bitrate       int
	Channels      int
	DurationMS    int64
	Title         string
	Artists       []string
	AlbumTitle    string
	AlbumArtist   string
	DiscNo        int
	TrackNo       int
	Year          int
	Genre         string
	Lyrics        string
	CoverPath     string
	EmbeddedCover bool
	ProbeVersion  int
}

type ExistingFile struct {
	ID           string
	Size         int64
	Mtime        int64
	ProbeVersion int
	Missing      bool
}

func (s *Store) LibraryFiles(ctx context.Context, libraryID string) (map[string]ExistingFile, error) {
	rows, err := s.read.QueryContext(ctx, `SELECT id, file_path, file_size, file_mtime, probe_version, missing FROM tracks WHERE library_id = ?`, libraryID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]ExistingFile{}
	for rows.Next() {
		var path string
		var f ExistingFile
		var missing int
		if err := rows.Scan(&f.ID, &path, &f.Size, &f.Mtime, &f.ProbeVersion, &missing); err != nil {
			return nil, err
		}
		f.Missing = missing != 0
		out[path] = f
	}
	return out, rows.Err()
}

func (s *Store) artistIDFor(name string) string {
	return uuid.NewSHA1(artistNamespace, []byte(strings.ToLower(strings.TrimSpace(name)))).String()
}

// UpsertScannedTracks writes one batch in a single short transaction.
func (s *Store) UpsertScannedTracks(ctx context.Context, libraryID string, items []ScannedTrack) (added, updated int, err error) {
	if len(items) == 0 {
		return 0, 0, nil
	}
	tx, err := s.write.BeginTx(ctx, nil)
	if err != nil {
		return 0, 0, err
	}
	defer tx.Rollback()

	now := NowMS()
	artistCache := map[string]string{}
	albumCache := map[string]string{}
	artistStmt, err := tx.PrepareContext(ctx, `INSERT INTO artists(id, name, sort_name, created_at) VALUES(?, ?, ?, ?)
		ON CONFLICT(name) DO UPDATE SET name = excluded.name RETURNING id`)
	if err != nil {
		return 0, 0, err
	}
	defer artistStmt.Close()
	albumStmt, err := tx.PrepareContext(ctx, `INSERT INTO albums(id, title, album_artist, year, created_at) VALUES(?, ?, ?, ?, ?)
		ON CONFLICT(title, album_artist) DO UPDATE SET year = CASE WHEN excluded.year > 0 THEN excluded.year ELSE albums.year END
		RETURNING id`)
	if err != nil {
		return 0, 0, err
	}
	defer albumStmt.Close()

	getArtist := func(name string) (string, error) {
		key := strings.ToLower(strings.TrimSpace(name))
		if id, ok := artistCache[key]; ok {
			return id, nil
		}
		var id string
		if err := artistStmt.QueryRowContext(ctx, s.artistIDFor(name), name, key, now).Scan(&id); err != nil {
			return "", err
		}
		artistCache[key] = id
		return id, nil
	}

	for _, it := range items {
		albumArtist := strings.TrimSpace(it.AlbumArtist)
		if albumArtist == "" {
			albumArtist = "未知歌手"
		}
		albumTitle := strings.TrimSpace(it.AlbumTitle)
		if albumTitle == "" {
			albumTitle = "未知专辑"
		}
		albumKey := strings.ToLower(albumArtist) + "\x00" + strings.ToLower(albumTitle)
		albumID, ok := albumCache[albumKey]
		if !ok {
			if err := albumStmt.QueryRowContext(ctx, uuid.NewSHA1(albumNamespace, []byte(albumKey)).String(), albumTitle, albumArtist, it.Year, now).Scan(&albumID); err != nil {
				return 0, 0, err
			}
			albumCache[albumKey] = albumID
		}
		artists := it.Artists
		if len(artists) == 0 {
			artists = []string{"未知歌手"}
		}
		artistDisplay := strings.Join(artists, " / ")
		if artistDisplay == "" {
			artistDisplay = "未知歌手"
		}
		// Album artist must also exist as an artist entity.
		if _, err := getArtist(albumArtist); err != nil {
			return 0, 0, err
		}

		var existingID string
		err := tx.QueryRowContext(ctx, `SELECT id FROM tracks WHERE file_path = ?`, it.FilePath).Scan(&existingID)
		trackID := existingID
		embedded := 0
		if it.EmbeddedCover {
			embedded = 1
		}
		if errors.Is(err, sql.ErrNoRows) {
			trackID = newID()
			_, err = tx.ExecContext(ctx, `INSERT INTO tracks(
				id, library_id, file_path, file_size, file_mtime, format, codec, sample_rate, bit_depth, bitrate, channels,
				duration_ms, title, artist_display, album_id, album_artist, disc_no, track_no, year, genre, lyrics,
				cover_path, has_embedded_cover, probe_version, missing, created_at, updated_at)
				VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
				trackID, libraryID, it.FilePath, it.FileSize, it.FileMtime, it.Format, it.Codec, it.SampleRate, it.BitDepth, it.Bitrate, it.Channels,
				it.DurationMS, it.Title, artistDisplay, albumID, albumArtist, it.DiscNo, it.TrackNo, it.Year, it.Genre, it.Lyrics,
				it.CoverPath, embedded, it.ProbeVersion, now, now)
			if err != nil {
				return 0, 0, err
			}
			added++
		} else if err != nil {
			return 0, 0, err
		} else {
			_, err = tx.ExecContext(ctx, `UPDATE tracks SET
				library_id = ?, file_size = ?, file_mtime = ?, format = ?, codec = ?, sample_rate = ?, bit_depth = ?, bitrate = ?,
				channels = ?, duration_ms = ?, title = ?, artist_display = ?, album_id = ?, album_artist = ?, disc_no = ?, track_no = ?,
				year = ?, genre = ?, lyrics = ?, cover_path = ?, has_embedded_cover = ?, probe_version = ?, missing = 0, updated_at = ?
				WHERE id = ?`,
				libraryID, it.FileSize, it.FileMtime, it.Format, it.Codec, it.SampleRate, it.BitDepth, it.Bitrate,
				it.Channels, it.DurationMS, it.Title, artistDisplay, albumID, albumArtist, it.DiscNo, it.TrackNo,
				it.Year, it.Genre, it.Lyrics, it.CoverPath, embedded, it.ProbeVersion, now, trackID)
			if err != nil {
				return 0, 0, err
			}
			updated++
		}

		// Refresh FTS row and track_artists relations.
		if _, err := tx.ExecContext(ctx, `DELETE FROM tracks_fts WHERE track_id = ?`, trackID); err != nil {
			return 0, 0, err
		}
		if _, err := tx.ExecContext(ctx, `INSERT INTO tracks_fts(track_id, title, artist, album) VALUES(?, ?, ?, ?)`,
			trackID, it.Title, artistDisplay, albumTitle); err != nil {
			return 0, 0, err
		}
		if _, err := tx.ExecContext(ctx, `DELETE FROM track_artists WHERE track_id = ?`, trackID); err != nil {
			return 0, 0, err
		}
		seenArtist := map[string]bool{}
		pos := 0
		for _, name := range artists {
			name = strings.TrimSpace(name)
			if name == "" {
				continue
			}
			aid, err := getArtist(name)
			if err != nil {
				return 0, 0, err
			}
			if seenArtist[aid] {
				continue
			}
			seenArtist[aid] = true
			if _, err := tx.ExecContext(ctx, `INSERT INTO track_artists(track_id, artist_id, position) VALUES(?, ?, ?)`, trackID, aid, pos); err != nil {
				return 0, 0, err
			}
			pos++
		}
	}
	if err := tx.Commit(); err != nil {
		return 0, 0, err
	}
	return added, updated, nil
}

// CleanupOrphanEntities removes albums and artists that are no longer
// referenced by any track after metadata updates (for example when repaired
// tag encodings cause tracks to move to the corrected album/artist).
func (s *Store) CleanupOrphanEntities(ctx context.Context) error {
	tx, err := s.write.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err := tx.ExecContext(ctx, `DELETE FROM albums WHERE NOT EXISTS (
		SELECT 1 FROM tracks t WHERE t.album_id = albums.id)`); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, `DELETE FROM artists WHERE NOT EXISTS (
		SELECT 1 FROM track_artists ta WHERE ta.artist_id = artists.id)`); err != nil {
		return err
	}
	return tx.Commit()
}

// MarkLibraryMissing flags tracks whose files disappeared. Returns the number newly marked missing.
func (s *Store) MarkLibraryMissing(ctx context.Context, libraryID string, seen map[string]bool) (int, error) {
	rows, err := s.read.QueryContext(ctx, `SELECT id, file_path FROM tracks WHERE library_id = ? AND missing = 0`, libraryID)
	if err != nil {
		return 0, err
	}
	type pair struct{ id, path string }
	var gone []pair
	for rows.Next() {
		var p pair
		if err := rows.Scan(&p.id, &p.path); err != nil {
			rows.Close()
			return 0, err
		}
		if !seen[p.path] {
			gone = append(gone, p)
		}
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return 0, err
	}
	if len(gone) == 0 {
		return 0, nil
	}
	tx, err := s.write.BeginTx(ctx, nil)
	if err != nil {
		return 0, err
	}
	defer tx.Rollback()
	stmt, err := tx.PrepareContext(ctx, `UPDATE tracks SET missing = 1, updated_at = ? WHERE id = ?`)
	if err != nil {
		return 0, err
	}
	defer stmt.Close()
	now := NowMS()
	for _, p := range gone {
		if _, err := stmt.ExecContext(ctx, now, p.id); err != nil {
			return 0, err
		}
	}
	if err := tx.Commit(); err != nil {
		return 0, err
	}
	return len(gone), nil
}

// --- scan jobs ---

const scanJobCols = `j.id, j.library_id, COALESCE(l.name, ''), j.status, j.total, j.processed, j.added, j.updated, j.skipped, j.missing, j.errors, j.current_path, j.message, j.started_at, j.finished_at, j.created_at`

func scanJob(sc rowScanner) (*ScanJob, error) {
	var j ScanJob
	if err := sc.Scan(&j.ID, &j.LibraryID, &j.LibraryName, &j.Status, &j.Total, &j.Processed, &j.Added, &j.Updated, &j.Skipped, &j.Missing, &j.Errors,
		&j.CurrentPath, &j.Message, &j.StartedAt, &j.FinishedAt, &j.CreatedAt); err != nil {
		return nil, err
	}
	return &j, nil
}

func (s *Store) CreateScanJob(ctx context.Context, libraryID string) (*ScanJob, error) {
	now := NowMS()
	j := &ScanJob{ID: newID(), LibraryID: libraryID, Status: "queued", CreatedAt: now}
	_, err := s.write.ExecContext(ctx, `INSERT INTO scan_jobs(id, library_id, status, created_at) VALUES(?, ?, 'queued', ?)`, j.ID, libraryID, now)
	if err != nil {
		return nil, err
	}
	return j, nil
}

func (s *Store) GetScanJob(ctx context.Context, id string) (*ScanJob, error) {
	j, err := scanJob(s.read.QueryRowContext(ctx, `SELECT `+scanJobCols+` FROM scan_jobs j LEFT JOIN libraries l ON l.id = j.library_id WHERE j.id = ?`, id))
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	return j, err
}

func (s *Store) ListScanJobs(ctx context.Context, libraryID string, limit int) ([]ScanJob, error) {
	if limit <= 0 || limit > 100 {
		limit = 30
	}
	query := `SELECT ` + scanJobCols + ` FROM scan_jobs j LEFT JOIN libraries l ON l.id = j.library_id`
	args := []any{}
	if libraryID != "" {
		query += ` WHERE j.library_id = ?`
		args = append(args, libraryID)
	}
	query += ` ORDER BY j.created_at DESC LIMIT ?`
	args = append(args, limit)
	rows, err := s.read.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]ScanJob, 0)
	for rows.Next() {
		j, err := scanJob(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, *j)
	}
	return out, rows.Err()
}

// LatestScanAt returns the creation time (Unix ms) of the newest scan job for a library,
// or 0 when the library has never been scanned.
func (s *Store) LatestScanAt(ctx context.Context, libraryID string) (int64, error) {
	var at int64
	err := s.read.QueryRowContext(ctx, `SELECT COALESCE(MAX(created_at), 0) FROM scan_jobs WHERE library_id = ?`, libraryID).Scan(&at)
	return at, err
}

func (s *Store) UpdateScanJob(ctx context.Context, j *ScanJob) error {
	_, err := s.write.ExecContext(ctx, `UPDATE scan_jobs SET status = ?, total = ?, processed = ?, added = ?, updated = ?, skipped = ?, missing = ?,
		errors = ?, current_path = ?, message = ?, started_at = ?, finished_at = ? WHERE id = ?`,
		j.Status, j.Total, j.Processed, j.Added, j.Updated, j.Skipped, j.Missing, j.Errors, j.CurrentPath, j.Message, j.StartedAt, j.FinishedAt, j.ID)
	return err
}

func (s *Store) AddScanError(ctx context.Context, jobID, path, message string) error {
	_, err := s.write.ExecContext(ctx, `INSERT INTO scan_errors(job_id, path, message, created_at) VALUES(?, ?, ?, ?)`, jobID, path, message, NowMS())
	return err
}

func (s *Store) ListScanErrors(ctx context.Context, jobID string, limit int) ([]ScanError, error) {
	if limit <= 0 || limit > 500 {
		limit = 100
	}
	rows, err := s.read.QueryContext(ctx, `SELECT id, job_id, path, message, created_at FROM scan_errors WHERE job_id = ? ORDER BY id ASC LIMIT ?`, jobID, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]ScanError, 0)
	for rows.Next() {
		var e ScanError
		if err := rows.Scan(&e.ID, &e.JobID, &e.Path, &e.Message, &e.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, e)
	}
	return out, rows.Err()
}

// RecoverInterruptedScans marks jobs left running by a previous process as failed.
func (s *Store) RecoverInterruptedScans(ctx context.Context) (int64, error) {
	now := time.Now().UTC().UnixMilli()
	res, err := s.write.ExecContext(ctx, `UPDATE scan_jobs SET status = 'failed', message = '服务重启，扫描任务中断', finished_at = ?, current_path = ''
		WHERE status IN ('queued', 'running')`, now)
	if err != nil {
		return 0, err
	}
	return res.RowsAffected()
}

// Ping verifies both pools can reach the database.
func (s *Store) Ping(ctx context.Context) error { return s.ping(ctx) }
