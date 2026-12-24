package server

import (
	"context"
	"encoding/base64"
	"net/http"
	"regexp"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"musicx/internal/auth"
	"musicx/internal/store"
)

var usernameRe = regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9_.-]{2,31}$`)

// Avatar images are client-resized data URLs; keep the accepted payload small and raster-only.
const maxAvatarBytes = 512 * 1024

var avatarDataURLRe = regexp.MustCompile(`^data:image/(?:png|jpeg|jpg|webp);base64,[A-Za-z0-9+/]+={0,2}$`)

// validateAvatar accepts an empty string (reset to default avatar) or a bounded base64 image data URL.
func validateAvatar(avatar string) string {
	if avatar == "" {
		return ""
	}
	if len(avatar) > 720_000 || !avatarDataURLRe.MatchString(avatar) {
		return "头像格式无效，请上传 PNG、JPG 或 WebP 图片（不超过 512 KB）"
	}
	raw, err := base64.StdEncoding.DecodeString(avatar[strings.Index(avatar, ",")+1:])
	if err != nil || len(raw) == 0 || len(raw) > maxAvatarBytes {
		return "头像图片大小需在 512 KB 以内"
	}
	return ""
}

func validateUsername(name string) string {
	if !usernameRe.MatchString(name) {
		return "用户名需为 3-32 位字母、数字、下划线、点或短横线，且以字母或数字开头"
	}
	return ""
}

// loginLimiter throttles password guessing per client IP + username.
type loginLimiter struct {
	mu       sync.Mutex
	attempts map[string]*loginAttempt
}

type loginAttempt struct {
	fails        int
	firstAt      time.Time
	blockedUntil time.Time
}

func newLoginLimiter() *loginLimiter {
	return &loginLimiter{attempts: map[string]*loginAttempt{}}
}

const (
	loginWindow     = 10 * time.Minute
	loginMaxFails   = 8
	loginBlockTime  = 5 * time.Minute
	loginMaxEntries = 5000
)

// Allowed reports whether a login attempt may proceed.
func (l *loginLimiter) Allowed(key string) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	a, ok := l.attempts[key]
	if !ok {
		return true
	}
	now := time.Now()
	if now.Before(a.blockedUntil) {
		return false
	}
	if now.Sub(a.firstAt) > loginWindow {
		delete(l.attempts, key)
		return true
	}
	return a.fails < loginMaxFails
}

// Fail records a failed attempt and blocks the key after too many failures.
func (l *loginLimiter) Fail(key string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := time.Now()
	if len(l.attempts) > loginMaxEntries {
		for k, a := range l.attempts {
			if now.Sub(a.firstAt) > loginWindow && now.After(a.blockedUntil) {
				delete(l.attempts, k)
			}
		}
	}
	a, ok := l.attempts[key]
	if !ok || now.Sub(a.firstAt) > loginWindow {
		l.attempts[key] = &loginAttempt{fails: 1, firstAt: now}
		return
	}
	a.fails++
	if a.fails >= loginMaxFails {
		a.blockedUntil = now.Add(loginBlockTime)
		a.fails = 0
		a.firstAt = now
	}
}

// Reset clears failures for a key after a successful login.
func (l *loginLimiter) Reset(key string) {
	l.mu.Lock()
	delete(l.attempts, key)
	l.mu.Unlock()
}

func (s *Server) sessionTTL() time.Duration {
	days := s.cfg.SessionTTLDays
	if days <= 0 {
		days = 30
	}
	return time.Duration(days) * 24 * time.Hour
}

// issueSession creates a session row and sets the HttpOnly cookie.
func (s *Server) issueSession(ctx context.Context, w http.ResponseWriter, r *http.Request, userID string) error {
	token, hash, err := auth.NewSessionToken()
	if err != nil {
		return err
	}
	ttl := s.sessionTTL()
	ua := r.UserAgent()
	if len(ua) > 300 {
		ua = ua[:300]
	}
	if err := s.store.CreateSession(ctx, userID, hash, ua, time.Now().Add(ttl).UnixMilli()); err != nil {
		return err
	}
	s.setSessionCookie(w, r, token, int(ttl.Seconds()))
	return nil
}

func (s *Server) handleAuthStatus(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := contextWithTimeout(r, 5*time.Second)
	defer cancel()
	n, err := s.store.CountUsers(ctx)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal_error", "读取账户状态失败")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"setup_required":    n == 0,
		"registration_open": n > 0 && s.cfg.AllowOpenRegistration,
	})
}

type setupRequest struct {
	Username    string `json:"username"`
	DisplayName string `json:"display_name"`
	Password    string `json:"password"`
}

func (s *Server) handleSetup(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	n, err := s.store.CountUsers(ctx)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal_error", "读取账户状态失败")
		return
	}
	if n > 0 {
		writeError(w, http.StatusConflict, "setup_completed", "系统已经完成初始化，请直接登录")
		return
	}
	var req setupRequest
	if err := decodeJSON(w, r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "bad_request", err.Error())
		return
	}
	req.Username = strings.TrimSpace(req.Username)
	req.DisplayName = strings.TrimSpace(req.DisplayName)
	if msg := validateUsername(req.Username); msg != "" {
		writeError(w, http.StatusBadRequest, "invalid_username", msg)
		return
	}
	if err := auth.ValidatePassword(req.Password); err != nil {
		writeError(w, http.StatusBadRequest, "weak_password", err.Error())
		return
	}
	hash, err := auth.HashPassword(req.Password)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal_error", "创建账户失败")
		return
	}
	// Re-check count right before insert; CreateUser is unique on username anyway.
	if n2, err := s.store.CountUsers(ctx); err != nil || n2 > 0 {
		writeError(w, http.StatusConflict, "setup_completed", "系统已经完成初始化，请直接登录")
		return
	}
	u, err := s.store.CreateUser(ctx, req.Username, req.DisplayName, hash, "admin")
	if err != nil {
		if err == store.ErrConflict {
			writeError(w, http.StatusConflict, "setup_completed", "系统已经完成初始化，请直接登录")
			return
		}
		writeError(w, http.StatusInternalServerError, "internal_error", "创建账户失败")
		return
	}
	if err := s.issueSession(ctx, w, r, u.ID); err != nil {
		writeError(w, http.StatusInternalServerError, "internal_error", "创建会话失败")
		return
	}
	s.log.Info("initial admin created", "username", u.Username)
	writeJSON(w, http.StatusCreated, map[string]any{"user": u})
}

type loginRequest struct {
	Username string `json:"username"`
	Password string `json:"password"`
}

func (s *Server) handleLogin(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	var req loginRequest
	if err := decodeJSON(w, r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "bad_request", err.Error())
		return
	}
	req.Username = strings.TrimSpace(req.Username)
	key := clientIP(r) + "|" + strings.ToLower(req.Username)
	if !s.login.Allowed(key) {
		writeError(w, http.StatusTooManyRequests, "too_many_attempts", "尝试次数过多，请几分钟后再试")
		return
	}
	if req.Username == "" || req.Password == "" {
		writeError(w, http.StatusBadRequest, "bad_request", "请输入用户名和密码")
		return
	}
	u, err := s.store.GetUserByUsername(ctx, req.Username)
	if err != nil || !auth.VerifyPassword(req.Password, u.PasswordHash) {
		s.login.Fail(key)
		writeError(w, http.StatusUnauthorized, "invalid_credentials", "用户名或密码错误")
		return
	}
	if u.Disabled {
		writeError(w, http.StatusForbidden, "account_disabled", "账号已被停用，请联系管理员")
		return
	}
	s.login.Reset(key)
	if err := s.issueSession(ctx, w, r, u.ID); err != nil {
		writeError(w, http.StatusInternalServerError, "internal_error", "创建会话失败")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"user": u})
}

type registerRequest struct {
	Username    string `json:"username"`
	DisplayName string `json:"display_name"`
	Password    string `json:"password"`
}

// handleRegister is only active when MUSICX_ALLOW_OPEN_REGISTRATION=true.
func (s *Server) handleRegister(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	if !s.cfg.AllowOpenRegistration {
		writeError(w, http.StatusForbidden, "registration_closed", "当前未开放注册，请联系管理员创建账号")
		return
	}
	var req registerRequest
	if err := decodeJSON(w, r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "bad_request", err.Error())
		return
	}
	req.Username = strings.TrimSpace(req.Username)
	req.DisplayName = strings.TrimSpace(req.DisplayName)
	if msg := validateUsername(req.Username); msg != "" {
		writeError(w, http.StatusBadRequest, "invalid_username", msg)
		return
	}
	if err := auth.ValidatePassword(req.Password); err != nil {
		writeError(w, http.StatusBadRequest, "weak_password", err.Error())
		return
	}
	if utf8.RuneCountInString(req.DisplayName) > 40 {
		writeError(w, http.StatusBadRequest, "bad_request", "昵称不能超过 40 个字符")
		return
	}
	hash, err := auth.HashPassword(req.Password)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal_error", "创建账户失败")
		return
	}
	u, err := s.store.CreateUser(ctx, req.Username, req.DisplayName, hash, "user")
	if err == store.ErrConflict {
		writeError(w, http.StatusConflict, "username_taken", "用户名已被占用")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal_error", "创建账户失败")
		return
	}
	if err := s.issueSession(ctx, w, r, u.ID); err != nil {
		writeError(w, http.StatusInternalServerError, "internal_error", "创建会话失败")
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"user": u})
}

func (s *Server) handleLogout(w http.ResponseWriter, r *http.Request) {
	if hash := currentSessionHash(r); hash != "" {
		if err := s.store.DeleteSessionByTokenHash(r.Context(), hash); err != nil {
			s.log.Warn("delete session failed", "error", err)
		}
	}
	s.setSessionCookie(w, r, "", -1)
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) accessibleLibraries(ctx context.Context, u *store.User) ([]store.Library, error) {
	libs, err := s.store.ListLibraries(ctx)
	if err != nil {
		return nil, err
	}
	if u.Role == "admin" {
		return libs, nil
	}
	out := make([]store.Library, 0, len(libs))
	for _, l := range libs {
		if l.GrantAllUsers {
			out = append(out, l)
			continue
		}
		for _, uid := range l.UserIDs {
			if uid == u.ID {
				out = append(out, l)
				break
			}
		}
	}
	return out, nil
}

func (s *Server) handleMe(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	libs, err := s.accessibleLibraries(r.Context(), u)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal_error", "读取媒体库失败")
		return
	}
	for i := range libs {
		libs[i].UserIDs = nil
		if u.Role != "admin" {
			libs[i].RootPath = ""
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"user": u, "libraries": libs})
}

type updateMeRequest struct {
	DisplayName *string `json:"display_name"`
	Avatar      *string `json:"avatar"`
}

func (s *Server) handleUpdateMe(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	var req updateMeRequest
	if err := decodeJSON(w, r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "bad_request", err.Error())
		return
	}
	if req.DisplayName == nil && req.Avatar == nil {
		writeError(w, http.StatusBadRequest, "bad_request", "没有可更新的资料")
		return
	}
	displayName := u.DisplayName
	if req.DisplayName != nil {
		displayName = strings.TrimSpace(*req.DisplayName)
		if displayName == "" || utf8.RuneCountInString(displayName) > 40 {
			writeError(w, http.StatusBadRequest, "bad_request", "昵称长度需为 1-40 个字符")
			return
		}
	}
	if req.Avatar != nil {
		if msg := validateAvatar(*req.Avatar); msg != "" {
			writeError(w, http.StatusBadRequest, "bad_request", msg)
			return
		}
	}
	updated, err := s.store.UpdateUser(r.Context(), u.ID, displayName, u.Role, u.Disabled)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal_error", "更新资料失败")
		return
	}
	if req.Avatar != nil {
		updated, err = s.store.SetUserAvatar(r.Context(), u.ID, *req.Avatar)
		if err != nil {
			writeError(w, http.StatusInternalServerError, "internal_error", "更新头像失败")
			return
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"user": updated})
}

type changePasswordRequest struct {
	CurrentPassword string `json:"current_password"`
	NewPassword     string `json:"new_password"`
}

func (s *Server) handleChangePassword(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	var req changePasswordRequest
	if err := decodeJSON(w, r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "bad_request", err.Error())
		return
	}
	if !auth.VerifyPassword(req.CurrentPassword, u.PasswordHash) {
		writeError(w, http.StatusBadRequest, "invalid_password", "当前密码不正确")
		return
	}
	if err := auth.ValidatePassword(req.NewPassword); err != nil {
		writeError(w, http.StatusBadRequest, "weak_password", err.Error())
		return
	}
	hash, err := auth.HashPassword(req.NewPassword)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal_error", "修改密码失败")
		return
	}
	// Keep the current session, sign out all others.
	if err := s.store.UpdateUserPassword(r.Context(), u.ID, hash, currentSessionHash(r)); err != nil {
		writeError(w, http.StatusInternalServerError, "internal_error", "修改密码失败")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
