package server

import (
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"
	"unicode/utf8"

	"musicx/internal/auth"
	"musicx/internal/media"
	"musicx/internal/store"
)

// --- libraries ---

func (s *Server) handleAdminListLibraries(w http.ResponseWriter, r *http.Request) {
	libs, err := s.store.ListLibraries(r.Context())
	if err != nil {
		s.writeStoreError(w, err)
		return
	}
	for i := range libs {
		libs[i].Scanning = s.scanner.Scanning(libs[i].ID)
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": libs})
}

type createLibraryRequest struct {
	Name          string `json:"name"`
	RootPath      string `json:"root_path"`
	GrantAllUsers bool   `json:"grant_all_users"`
	ScanFrequency string `json:"scan_frequency"`
}

func (s *Server) handleAdminCreateLibrary(w http.ResponseWriter, r *http.Request) {
	var req createLibraryRequest
	if err := decodeJSON(w, r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "bad_request", err.Error())
		return
	}
	req.RootPath = strings.TrimSpace(req.RootPath)
	if req.RootPath == "" {
		writeError(w, http.StatusBadRequest, "invalid_input", "请填写媒体目录路径")
		return
	}
	if !filepath.IsAbs(req.RootPath) {
		writeError(w, http.StatusBadRequest, "invalid_input", "媒体目录必须是绝对路径（例如 /media/music）")
		return
	}
	lib, err := s.store.CreateLibrary(r.Context(), req.Name, req.RootPath, req.ScanFrequency)
	if err != nil {
		s.writeStoreError(w, err)
		return
	}
	if req.GrantAllUsers {
		lib, err = s.store.SetLibraryGrantAllUsers(r.Context(), lib.ID, true)
		if err != nil {
			s.writeStoreError(w, err)
			return
		}
	}
	s.log.Info("library created", "library", lib.Name, "root", lib.RootPath, "scan_frequency", lib.ScanFrequency)
	s.notifyLibraryChange()
	writeJSON(w, http.StatusCreated, lib)
}

type updateLibraryRequest struct {
	Name          *string `json:"name"`
	ScanFrequency *string `json:"scan_frequency"`
	GrantAllUsers *bool   `json:"grant_all_users"`
}

func (s *Server) handleAdminUpdateLibrary(w http.ResponseWriter, r *http.Request) {
	var req updateLibraryRequest
	if err := decodeJSON(w, r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "bad_request", err.Error())
		return
	}
	if req.Name == nil && req.ScanFrequency == nil && req.GrantAllUsers == nil {
		writeError(w, http.StatusBadRequest, "invalid_input", "没有可更新的内容")
		return
	}
	id := urlParam(r, "id")
	if req.ScanFrequency != nil {
		frequency := strings.TrimSpace(*req.ScanFrequency)
		if !store.ValidScanFrequency(frequency) {
			writeError(w, http.StatusBadRequest, "invalid_input", "扫描频率无效，可选值：off、realtime、30m、6h、12h、24h")
			return
		}
	}
	var lib *store.Library
	var err error
	if req.Name != nil {
		lib, err = s.store.UpdateLibrary(r.Context(), id, *req.Name)
		if err != nil {
			s.writeStoreError(w, err)
			return
		}
	}
	if req.ScanFrequency != nil {
		lib, err = s.store.UpdateLibraryFrequency(r.Context(), id, strings.TrimSpace(*req.ScanFrequency))
		if err != nil {
			s.writeStoreError(w, err)
			return
		}
	}
	if req.GrantAllUsers != nil {
		lib, err = s.store.SetLibraryGrantAllUsers(r.Context(), id, *req.GrantAllUsers)
		if err != nil {
			s.writeStoreError(w, err)
			return
		}
	}
	if lib == nil {
		lib, err = s.store.GetLibrary(r.Context(), id)
		if err != nil {
			s.writeStoreError(w, err)
			return
		}
	}
	s.notifyLibraryChange()
	writeJSON(w, http.StatusOK, lib)
}

func (s *Server) handleAdminDeleteLibrary(w http.ResponseWriter, r *http.Request) {
	id := urlParam(r, "id")
	if s.scanner.Scanning(id) {
		writeError(w, http.StatusConflict, "scan_running", "媒体库正在扫描中，请等待扫描结束后再删除")
		return
	}
	if err := s.store.DeleteLibrary(r.Context(), id); err != nil {
		s.writeStoreError(w, err)
		return
	}
	s.notifyLibraryChange()
	writeHeaderNoContent(w)
}

func writeHeaderNoContent(w http.ResponseWriter) { w.WriteHeader(http.StatusNoContent) }

// --- scans ---

func (s *Server) handleAdminStartScan(w http.ResponseWriter, r *http.Request) {
	job, err := s.scanner.Start(urlParam(r, "id"))
	if err != nil {
		if err == media.ErrScanRunning {
			writeError(w, http.StatusConflict, "scan_running", err.Error())
			return
		}
		s.writeStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusAccepted, job)
}

func (s *Server) handleAdminScanAll(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := contextWithTimeout(r, 30*time.Second)
	defer cancel()
	jobs, err := s.scanner.StartAll(ctx)
	if err != nil {
		s.writeStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusAccepted, map[string]any{"items": jobs, "count": len(jobs)})
}

func (s *Server) handleAdminListScans(w http.ResponseWriter, r *http.Request) {
	items, err := s.store.ListScanJobs(r.Context(), r.URL.Query().Get("library_id"), queryInt(r, "limit", 30))
	if err != nil {
		s.writeStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items, "active_library": s.scanner.ActiveLibrary()})
}

func (s *Server) handleAdminGetScan(w http.ResponseWriter, r *http.Request) {
	id := urlParam(r, "id")
	job, err := s.store.GetScanJob(r.Context(), id)
	if err != nil {
		s.writeStoreError(w, err)
		return
	}
	errs, err := s.store.ListScanErrors(r.Context(), id, 200)
	if err != nil {
		s.writeStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"job": job, "errors": errs})
}

func (s *Server) handleAdminScanErrors(w http.ResponseWriter, r *http.Request) {
	errs, err := s.store.ListScanErrors(r.Context(), urlParam(r, "id"), queryInt(r, "limit", 200))
	if err != nil {
		s.writeStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": errs})
}

// --- users ---

func (s *Server) userWithLibraries(r *http.Request, id string) (*store.User, error) {
	users, err := s.store.ListUsers(r.Context())
	if err != nil {
		return nil, err
	}
	for i := range users {
		if users[i].ID == id {
			return &users[i], nil
		}
	}
	return nil, store.ErrNotFound
}

func (s *Server) handleAdminListUsers(w http.ResponseWriter, r *http.Request) {
	users, err := s.store.ListUsers(r.Context())
	if err != nil {
		s.writeStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": users})
}

type createUserRequest struct {
	Username    string   `json:"username"`
	DisplayName string   `json:"display_name"`
	Password    string   `json:"password"`
	Role        string   `json:"role"`
	Avatar      string   `json:"avatar"`
	LibraryIDs  []string `json:"library_ids"`
}

func validRole(role string) bool { return role == "admin" || role == "user" }

func (s *Server) handleAdminCreateUser(w http.ResponseWriter, r *http.Request) {
	var req createUserRequest
	if err := decodeJSON(w, r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "bad_request", err.Error())
		return
	}
	req.Username = strings.TrimSpace(req.Username)
	req.DisplayName = strings.TrimSpace(req.DisplayName)
	if req.Role == "" {
		req.Role = "user"
	}
	if !validRole(req.Role) {
		writeError(w, http.StatusBadRequest, "invalid_role", "角色只能是 admin 或 user")
		return
	}
	if msg := validateUsername(req.Username); msg != "" {
		writeError(w, http.StatusBadRequest, "invalid_username", msg)
		return
	}
	if utf8.RuneCountInString(req.DisplayName) > 40 {
		writeError(w, http.StatusBadRequest, "invalid_input", "昵称不能超过 40 个字符")
		return
	}
	if err := auth.ValidatePassword(req.Password); err != nil {
		writeError(w, http.StatusBadRequest, "weak_password", err.Error())
		return
	}
	if msg := validateAvatar(req.Avatar); msg != "" {
		writeError(w, http.StatusBadRequest, "bad_request", msg)
		return
	}
	hash, err := auth.HashPassword(req.Password)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal_error", "创建账户失败")
		return
	}
	u, err := s.store.CreateUser(r.Context(), req.Username, req.DisplayName, hash, req.Role)
	if err != nil {
		if err == store.ErrConflict {
			writeError(w, http.StatusConflict, "username_taken", "用户名已被占用")
			return
		}
		s.writeStoreError(w, err)
		return
	}
	if req.Avatar != "" {
		if _, err := s.store.SetUserAvatar(r.Context(), u.ID, req.Avatar); err != nil {
			writeError(w, http.StatusInternalServerError, "internal_error", "设置头像失败")
			return
		}
	}
	if len(req.LibraryIDs) > 0 && req.Role != "admin" {
		if err := s.store.SetUserLibraries(r.Context(), u.ID, req.LibraryIDs); err != nil {
			s.log.Warn("set new user libraries failed", "user", u.Username, "error", err)
		}
	}
	full, err := s.userWithLibraries(r, u.ID)
	if err != nil {
		full = u
		full.LibraryIDs = []string{}
	}
	writeJSON(w, http.StatusCreated, full)
}

type updateUserRequest struct {
	DisplayName *string   `json:"display_name"`
	Role        *string   `json:"role"`
	Disabled    *bool     `json:"disabled"`
	Password    *string   `json:"password"`
	Avatar      *string   `json:"avatar"`
	LibraryIDs  *[]string `json:"library_ids"`
}

func (s *Server) handleAdminUpdateUser(w http.ResponseWriter, r *http.Request) {
	id := urlParam(r, "id")
	existing, err := s.store.GetUserByID(r.Context(), id)
	if err != nil {
		s.writeStoreError(w, err)
		return
	}
	var req updateUserRequest
	if err := decodeJSON(w, r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "bad_request", err.Error())
		return
	}
	displayName := existing.DisplayName
	if req.DisplayName != nil {
		displayName = strings.TrimSpace(*req.DisplayName)
		if displayName == "" || utf8.RuneCountInString(displayName) > 40 {
			writeError(w, http.StatusBadRequest, "invalid_input", "昵称长度需为 1-40 个字符")
			return
		}
	}
	if req.Avatar != nil {
		if msg := validateAvatar(*req.Avatar); msg != "" {
			writeError(w, http.StatusBadRequest, "bad_request", msg)
			return
		}
	}
	role := existing.Role
	if req.Role != nil {
		role = strings.TrimSpace(*req.Role)
		if !validRole(role) {
			writeError(w, http.StatusBadRequest, "invalid_role", "角色只能是 admin 或 user")
			return
		}
	}
	disabled := existing.Disabled
	if req.Disabled != nil {
		disabled = *req.Disabled
	}
	var newHash string
	if req.Password != nil && *req.Password != "" {
		if err := auth.ValidatePassword(*req.Password); err != nil {
			writeError(w, http.StatusBadRequest, "weak_password", err.Error())
			return
		}
		h, err := auth.HashPassword(*req.Password)
		if err != nil {
			writeError(w, http.StatusInternalServerError, "internal_error", "修改密码失败")
			return
		}
		newHash = h
	}
	if _, err := s.store.UpdateUser(r.Context(), id, displayName, role, disabled); err != nil {
		s.writeStoreError(w, err)
		return
	}
	if newHash != "" {
		if err := s.store.UpdateUserPassword(r.Context(), id, newHash, ""); err != nil {
			s.writeStoreError(w, err)
			return
		}
	}
	if req.LibraryIDs != nil {
		if err := s.store.SetUserLibraries(r.Context(), id, *req.LibraryIDs); err != nil {
			s.writeStoreError(w, err)
			return
		}
	}
	if req.Avatar != nil {
		if _, err := s.store.SetUserAvatar(r.Context(), id, *req.Avatar); err != nil {
			s.writeStoreError(w, err)
			return
		}
	}
	full, err := s.userWithLibraries(r, id)
	if err != nil {
		s.writeStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, full)
}

func (s *Server) handleAdminDeleteUser(w http.ResponseWriter, r *http.Request) {
	id := urlParam(r, "id")
	if caller := currentUser(r); caller != nil && caller.ID == id {
		writeError(w, http.StatusBadRequest, "cannot_delete_self", "不能删除当前登录的账号")
		return
	}
	if s.progress != nil {
		s.progress.DropUser(id)
	}
	if err := s.store.DeleteUser(r.Context(), id); err != nil {
		s.writeStoreError(w, err)
		return
	}
	if s.progress != nil {
		s.progress.DropUser(id)
	}
	w.WriteHeader(http.StatusNoContent)
}

// --- backups ---

type backupInfo struct {
	Name      string `json:"name"`
	SizeBytes int64  `json:"size_bytes"`
	CreatedAt int64  `json:"created_at"`
}

func (s *Server) backupDir() string {
	return filepath.Join(s.cfg.DataDir, "backups")
}

func (s *Server) handleAdminCreateBackup(w http.ResponseWriter, r *http.Request) {
	dir := s.backupDir()
	if err := os.MkdirAll(dir, 0o755); err != nil {
		writeError(w, http.StatusInternalServerError, "internal_error", "无法创建备份目录")
		return
	}
	base := "musicx-" + time.Now().Format("20060102-150405")
	name := base + ".db"
	dest := filepath.Join(dir, name)
	for i := 2; ; i++ {
		if _, err := os.Stat(dest); os.IsNotExist(err) {
			break
		}
		name = fmt.Sprintf("%s-%d.db", base, i)
		dest = filepath.Join(dir, name)
	}
	ctx, cancel := contextWithTimeout(r, 120*time.Second)
	defer cancel()
	if err := s.store.Backup(ctx, dest); err != nil {
		s.log.Error("backup failed", "error", err)
		writeError(w, http.StatusInternalServerError, "backup_failed", "备份失败："+err.Error())
		return
	}
	st, err := os.Stat(dest)
	info := backupInfo{Name: name, CreatedAt: store.NowMS()}
	if err == nil {
		info.SizeBytes = st.Size()
		info.CreatedAt = st.ModTime().UnixMilli()
	}
	s.log.Info("backup created", "name", name, "size", info.SizeBytes)
	writeJSON(w, http.StatusCreated, info)
}

func (s *Server) handleAdminListBackups(w http.ResponseWriter, r *http.Request) {
	dir := s.backupDir()
	entries, err := os.ReadDir(dir)
	if err != nil && !os.IsNotExist(err) {
		s.writeStoreError(w, err)
		return
	}
	items := make([]backupInfo, 0, len(entries))
	for _, e := range entries {
		if e.IsDir() || !strings.HasSuffix(strings.ToLower(e.Name()), ".db") {
			continue
		}
		info, err := e.Info()
		if err != nil {
			continue
		}
		items = append(items, backupInfo{Name: e.Name(), SizeBytes: info.Size(), CreatedAt: info.ModTime().UnixMilli()})
	}
	sort.Slice(items, func(i, j int) bool { return items[i].CreatedAt > items[j].CreatedAt })
	writeJSON(w, http.StatusOK, map[string]any{"items": items})
}
