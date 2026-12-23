package store

import (
	"context"
	"database/sql"
	"errors"
	"os"
	"path/filepath"
	"strings"

	"github.com/google/uuid"
)

// accessibleSQL returns a SQL predicate limiting rows alias.library_id to the caller's grants.
// Admins see every library. Placeholders are always positional (?) for portability.
func accessibleSQL(a Access, alias string) (string, []any) {
	if a.IsAdmin {
		return "1 = 1", nil
	}
	return alias + ".library_id IN (SELECT library_id FROM library_users WHERE user_id = ?)", []any{a.UserID}
}

func (s *Store) ListLibraries(ctx context.Context) ([]Library, error) {
	rows, err := s.read.QueryContext(ctx, `SELECT l.id, l.name, l.root_path, l.created_at, l.updated_at,
		(SELECT COUNT(1) FROM tracks t WHERE t.library_id = l.id AND t.missing = 0)
		FROM libraries l ORDER BY l.created_at ASC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	libs := make([]Library, 0)
	index := map[string]int{}
	for rows.Next() {
		var l Library
		if err := rows.Scan(&l.ID, &l.Name, &l.RootPath, &l.CreatedAt, &l.UpdatedAt, &l.TrackCount); err != nil {
			return nil, err
		}
		l.UserIDs = []string{}
		index[l.ID] = len(libs)
		libs = append(libs, l)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	grantRows, err := s.read.QueryContext(ctx, `SELECT library_id, user_id FROM library_users`)
	if err != nil {
		return nil, err
	}
	defer grantRows.Close()
	for grantRows.Next() {
		var lid, uid string
		if err := grantRows.Scan(&lid, &uid); err != nil {
			return nil, err
		}
		if i, ok := index[lid]; ok {
			libs[i].UserIDs = append(libs[i].UserIDs, uid)
		}
	}
	return libs, grantRows.Err()
}

func (s *Store) GetLibrary(ctx context.Context, id string) (*Library, error) {
	libs, err := s.ListLibraries(ctx)
	if err != nil {
		return nil, err
	}
	for i := range libs {
		if libs[i].ID == id {
			return &libs[i], nil
		}
	}
	return nil, ErrNotFound
}

func (s *Store) EnsureLibrary(ctx context.Context, name, rootPath string) (*Library, error) {
	abs, err := filepath.Abs(rootPath)
	if err != nil {
		return nil, err
	}
	abs = filepath.Clean(abs)
	var existingID string
	err = s.read.QueryRowContext(ctx, `SELECT id FROM libraries WHERE root_path = ?`, abs).Scan(&existingID)
	if err == nil {
		return s.GetLibrary(ctx, existingID)
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return nil, err
	}
	return s.CreateLibrary(ctx, name, abs)
}

func validateNewRoot(ctx context.Context, q interface {
	QueryContext(context.Context, string, ...any) (*sql.Rows, error)
}, abs string) error {
	st, err := os.Stat(abs)
	if err != nil {
		if os.IsNotExist(err) {
			return invalidf("目录不存在")
		}
		return err
	}
	if !st.IsDir() {
		return invalidf("路径不是目录")
	}
	rows, err := q.QueryContext(ctx, `SELECT root_path FROM libraries`)
	if err != nil {
		return err
	}
	defer rows.Close()
	pathSep := string(os.PathSeparator)
	for rows.Next() {
		var other string
		if err := rows.Scan(&other); err != nil {
			return err
		}
		if other == abs {
			return invalidf("该目录已经是一个媒体库")
		}
		// Reject nested roots to avoid scanning the same files twice.
		if strings.HasPrefix(abs+pathSep, other+pathSep) || strings.HasPrefix(other+pathSep, abs+pathSep) {
			return invalidf("媒体目录不能与其他媒体库的目录互相包含")
		}
	}
	return rows.Err()
}

func (s *Store) CreateLibrary(ctx context.Context, name, rootPath string) (*Library, error) {
	abs, err := filepath.Abs(rootPath)
	if err != nil {
		return nil, err
	}
	abs = filepath.Clean(abs)
	if err := validateNewRoot(ctx, s.read, abs); err != nil {
		return nil, err
	}
	now := NowMS()
	l := &Library{ID: uuid.NewString(), Name: strings.TrimSpace(name), RootPath: abs, UserIDs: []string{}, CreatedAt: now, UpdatedAt: now}
	if l.Name == "" {
		l.Name = filepath.Base(abs)
	}
	_, err = s.write.ExecContext(ctx, `INSERT INTO libraries(id, name, root_path, created_at, updated_at) VALUES(?, ?, ?, ?, ?)`,
		l.ID, l.Name, l.RootPath, now, now)
	if err != nil {
		if isUniqueViolation(err) {
			return nil, ErrConflict
		}
		return nil, err
	}
	return l, nil
}

func (s *Store) UpdateLibrary(ctx context.Context, id, name string) (*Library, error) {
	name = strings.TrimSpace(name)
	if name == "" {
		return nil, invalidf("媒体库名称不能为空")
	}
	if len([]rune(name)) > 80 {
		return nil, invalidf("媒体库名称不能超过 80 个字符")
	}
	res, err := s.write.ExecContext(ctx, `UPDATE libraries SET name = ?, updated_at = ? WHERE id = ?`, name, NowMS(), id)
	if err != nil {
		return nil, err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return nil, ErrNotFound
	}
	return s.GetLibrary(ctx, id)
}

func (s *Store) DeleteLibrary(ctx context.Context, id string) error {
	tx, err := s.write.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var exists int
	if err := tx.QueryRowContext(ctx, `SELECT COUNT(1) FROM libraries WHERE id = ?`, id).Scan(&exists); err != nil {
		return err
	}
	if exists == 0 {
		return ErrNotFound
	}
	// FTS5 is a virtual table and is not covered by foreign-key cascades.
	if _, err := tx.ExecContext(ctx, `DELETE FROM tracks_fts WHERE track_id IN (SELECT id FROM tracks WHERE library_id = ?)`, id); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, `DELETE FROM libraries WHERE id = ?`, id); err != nil {
		return err
	}
	return tx.Commit()
}

// CanAccessLibrary reports whether the user may read the given library.
func (s *Store) CanAccessLibrary(ctx context.Context, a Access, libraryID string) (bool, error) {
	if a.IsAdmin {
		var ok int
		err := s.read.QueryRowContext(ctx, `SELECT COUNT(1) FROM libraries WHERE id = ?`, libraryID).Scan(&ok)
		return ok > 0, err
	}
	var ok int
	err := s.read.QueryRowContext(ctx, `SELECT COUNT(1) FROM library_users lu JOIN libraries l ON l.id = lu.library_id
		WHERE lu.library_id = ? AND lu.user_id = ?`, libraryID, a.UserID).Scan(&ok)
	return ok > 0, err
}
