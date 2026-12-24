package store

import (
	"context"
	"database/sql"
	"errors"
	"strings"

	"github.com/google/uuid"
)

func (s *Store) CountUsers(ctx context.Context) (int, error) {
	var n int
	err := s.read.QueryRowContext(ctx, `SELECT COUNT(1) FROM users`).Scan(&n)
	return n, err
}

func (s *Store) CreateUser(ctx context.Context, username, displayName, passwordHash, role string) (*User, error) {
	username = strings.TrimSpace(username)
	displayName = strings.TrimSpace(displayName)
	if displayName == "" {
		displayName = username
	}
	now := NowMS()
	u := &User{
		ID:           uuid.NewString(),
		Username:     username,
		DisplayName:  displayName,
		PasswordHash: passwordHash,
		Role:         role,
		CreatedAt:    now,
		UpdatedAt:    now,
	}
	_, err := s.write.ExecContext(ctx, `INSERT INTO users(id, username, display_name, password_hash, role, disabled, created_at, updated_at)
		VALUES(?, ?, ?, ?, ?, 0, ?, ?)`, u.ID, u.Username, u.DisplayName, u.PasswordHash, u.Role, now, now)
	if err != nil {
		if isUniqueViolation(err) {
			return nil, ErrConflict
		}
		return nil, err
	}
	return u, nil
}

const userColumns = `id, username, display_name, avatar, password_hash, role, disabled, created_at, updated_at`

func scanUser(sc interface{ Scan(...any) error }) (*User, error) {
	var u User
	var disabled int
	err := sc.Scan(&u.ID, &u.Username, &u.DisplayName, &u.Avatar, &u.PasswordHash, &u.Role, &disabled, &u.CreatedAt, &u.UpdatedAt)
	if err != nil {
		return nil, err
	}
	u.Disabled = disabled != 0
	return &u, nil
}

func (s *Store) GetUserByUsername(ctx context.Context, username string) (*User, error) {
	u, err := scanUser(s.read.QueryRowContext(ctx, `SELECT `+userColumns+` FROM users WHERE username = ? COLLATE NOCASE`, strings.TrimSpace(username)))
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	return u, err
}

func (s *Store) GetUserByID(ctx context.Context, id string) (*User, error) {
	u, err := scanUser(s.read.QueryRowContext(ctx, `SELECT `+userColumns+` FROM users WHERE id = ?`, id))
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	return u, err
}

func (s *Store) ListUsers(ctx context.Context) ([]User, error) {
	rows, err := s.read.QueryContext(ctx, `SELECT `+userColumns+` FROM users ORDER BY created_at ASC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	users := make([]User, 0)
	for rows.Next() {
		u, err := scanUser(rows)
		if err != nil {
			return nil, err
		}
		users = append(users, *u)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	// Attach library grants in one query.
	libRows, err := s.read.QueryContext(ctx, `SELECT user_id, library_id FROM library_users`)
	if err != nil {
		return nil, err
	}
	defer libRows.Close()
	grants := map[string][]string{}
	for libRows.Next() {
		var uid, lid string
		if err := libRows.Scan(&uid, &lid); err != nil {
			return nil, err
		}
		grants[uid] = append(grants[uid], lid)
	}
	if err := libRows.Err(); err != nil {
		return nil, err
	}
	for i := range users {
		users[i].LibraryIDs = grants[users[i].ID]
		if users[i].LibraryIDs == nil {
			users[i].LibraryIDs = []string{}
		}
	}
	return users, nil
}

// UpdateUser updates profile/role/state. It refuses to remove or disable the last active admin.
func (s *Store) UpdateUser(ctx context.Context, id, displayName, role string, disabled bool) (*User, error) {
	tx, err := s.write.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	var currentRole string
	var currentDisabled int
	if err := tx.QueryRowContext(ctx, `SELECT role, disabled FROM users WHERE id = ?`, id).Scan(&currentRole, &currentDisabled); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	losingAdmin := currentRole == "admin" && (role != "admin" || disabled)
	if losingAdmin {
		var admins int
		if err := tx.QueryRowContext(ctx, `SELECT COUNT(1) FROM users WHERE role = 'admin' AND disabled = 0 AND id != ?`, id).Scan(&admins); err != nil {
			return nil, err
		}
		if admins == 0 {
			return nil, ErrLastAdmin
		}
	}
	dis := 0
	if disabled {
		dis = 1
	}
	if _, err := tx.ExecContext(ctx, `UPDATE users SET display_name = ?, role = ?, disabled = ?, updated_at = ? WHERE id = ?`,
		strings.TrimSpace(displayName), role, dis, NowMS(), id); err != nil {
		return nil, err
	}
	// Sign the user out everywhere when the account is disabled or loses admin rights.
	if disabled || losingAdmin {
		if _, err := tx.ExecContext(ctx, `DELETE FROM sessions WHERE user_id = ?`, id); err != nil {
			return nil, err
		}
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetUserByID(ctx, id)
}

// SetUserAvatar updates the stored avatar data URL (empty resets to the default avatar).
func (s *Store) SetUserAvatar(ctx context.Context, id, avatar string) (*User, error) {
	res, err := s.write.ExecContext(ctx, `UPDATE users SET avatar = ?, updated_at = ? WHERE id = ?`, avatar, NowMS(), id)
	if err != nil {
		return nil, err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return nil, ErrNotFound
	}
	return s.GetUserByID(ctx, id)
}

func (s *Store) UpdateUserPassword(ctx context.Context, id, passwordHash string, keepSessionHash string) error {
	tx, err := s.write.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	res, err := tx.ExecContext(ctx, `UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?`, passwordHash, NowMS(), id)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return ErrNotFound
	}
	if keepSessionHash != "" {
		_, err = tx.ExecContext(ctx, `DELETE FROM sessions WHERE user_id = ? AND token_hash != ?`, id, keepSessionHash)
	} else {
		_, err = tx.ExecContext(ctx, `DELETE FROM sessions WHERE user_id = ?`, id)
	}
	if err != nil {
		return err
	}
	return tx.Commit()
}

func (s *Store) SetUserLibraries(ctx context.Context, userID string, libraryIDs []string) error {
	tx, err := s.write.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var exists int
	if err := tx.QueryRowContext(ctx, `SELECT COUNT(1) FROM users WHERE id = ?`, userID).Scan(&exists); err != nil {
		return err
	}
	if exists == 0 {
		return ErrNotFound
	}
	if _, err := tx.ExecContext(ctx, `DELETE FROM library_users WHERE user_id = ?`, userID); err != nil {
		return err
	}
	seen := map[string]bool{}
	now := NowMS()
	for _, lid := range libraryIDs {
		if seen[lid] || lid == "" {
			continue
		}
		seen[lid] = true
		var libExists int
		if err := tx.QueryRowContext(ctx, `SELECT COUNT(1) FROM libraries WHERE id = ?`, lid).Scan(&libExists); err != nil {
			return err
		}
		if libExists == 0 {
			return ErrNotFound
		}
		if _, err := tx.ExecContext(ctx, `INSERT INTO library_users(library_id, user_id, created_at) VALUES(?, ?, ?)`, lid, userID, now); err != nil {
			return err
		}
	}
	return tx.Commit()
}

// DeleteUser removes a user account and every row associated with it: sessions,
// library grants, playlists and their tracks, favorites, recent history,
// playback positions and ranking stats. The last active administrator is protected.
func (s *Store) DeleteUser(ctx context.Context, id string) error {
	tx, err := s.write.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var role string
	if err := tx.QueryRowContext(ctx, `SELECT role FROM users WHERE id = ?`, id).Scan(&role); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return ErrNotFound
		}
		return err
	}
	if role == "admin" {
		var admins int
		if err := tx.QueryRowContext(ctx, `SELECT COUNT(1) FROM users WHERE role = 'admin' AND disabled = 0 AND id != ?`, id).Scan(&admins); err != nil {
			return err
		}
		if admins == 0 {
			return ErrLastAdmin
		}
	}
	cleanup := []string{
		`DELETE FROM playlist_tracks WHERE playlist_id IN (SELECT id FROM playlists WHERE user_id = ?)`,
		`DELETE FROM playlists WHERE user_id = ?`,
		`DELETE FROM favorites WHERE user_id = ?`,
		`DELETE FROM play_history WHERE user_id = ?`,
		`DELETE FROM playback_positions WHERE user_id = ?`,
		`DELETE FROM play_rankings WHERE user_id = ?`,
		`DELETE FROM library_users WHERE user_id = ?`,
		`DELETE FROM sessions WHERE user_id = ?`,
	}
	for _, stmt := range cleanup {
		if _, err := tx.ExecContext(ctx, stmt, id); err != nil {
			return err
		}
	}
	res, err := tx.ExecContext(ctx, `DELETE FROM users WHERE id = ?`, id)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return ErrNotFound
	}
	return tx.Commit()
}

// --- sessions ---

func (s *Store) CreateSession(ctx context.Context, userID, tokenHash, userAgent string, expiresAt int64) error {
	now := NowMS()
	_, err := s.write.ExecContext(ctx, `INSERT INTO sessions(id, user_id, token_hash, user_agent, created_at, expires_at)
		VALUES(?, ?, ?, ?, ?, ?)`, uuid.NewString(), userID, tokenHash, userAgent, now, expiresAt)
	return err
}

func (s *Store) GetUserBySessionToken(ctx context.Context, tokenHash string) (*User, error) {
	row := s.read.QueryRowContext(ctx, `SELECT u.id, u.username, u.display_name, u.avatar, u.password_hash, u.role, u.disabled, u.created_at, u.updated_at
		FROM sessions s JOIN users u ON u.id = s.user_id
		WHERE s.token_hash = ? AND s.expires_at > ? AND u.disabled = 0`, tokenHash, NowMS())
	u, err := scanUser(row)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	return u, err
}

func (s *Store) DeleteSessionByTokenHash(ctx context.Context, tokenHash string) error {
	_, err := s.write.ExecContext(ctx, `DELETE FROM sessions WHERE token_hash = ?`, tokenHash)
	return err
}

func (s *Store) DeleteUserSessions(ctx context.Context, userID string) error {
	_, err := s.write.ExecContext(ctx, `DELETE FROM sessions WHERE user_id = ?`, userID)
	return err
}

func (s *Store) DeleteExpiredSessions(ctx context.Context) error {
	_, err := s.write.ExecContext(ctx, `DELETE FROM sessions WHERE expires_at <= ?`, NowMS())
	return err
}
