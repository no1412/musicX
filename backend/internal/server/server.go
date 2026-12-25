package server

import (
	"log/slog"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"

	"musicx/internal/config"
	"musicx/internal/media"
	"musicx/internal/store"
)

// Version is the server/web release version (matches the repository VERSION
// file). Release builds override it with:
//
//	-ldflags "-X musicx/internal/server.Version=<version>"
var Version = "0.1.0"

// Server wires HTTP handlers, media services and the progress buffer together.
type Server struct {
	cfg            config.Config
	store          *store.Store
	scanner        *media.Scanner
	covers         *media.Covers
	limiter        *media.TranscodeLimiter
	transcodeCache *media.TranscodeCache
	progress       *ProgressBuffer
	log            *slog.Logger
	webDir         string
	login          *loginLimiter
	version        string
	libraryChange  func()
}

// SetLibraryChangeNotifier registers a callback invoked after libraries are
// created, updated or deleted (used to wake up the auto-scan scheduler).
func (s *Server) SetLibraryChangeNotifier(fn func()) { s.libraryChange = fn }

func (s *Server) notifyLibraryChange() {
	if s.libraryChange != nil {
		s.libraryChange()
	}
}

func New(cfg config.Config, st *store.Store, scanner *media.Scanner, covers *media.Covers, limiter *media.TranscodeLimiter, log *slog.Logger) *Server {
	webDir, err := filepath.Abs(cfg.WebDir)
	if err != nil {
		webDir = cfg.WebDir
	}
	cache := media.NewTranscodeCache(filepath.Join(cfg.DataDir, "transcode-cache"))
	srv := &Server{
		cfg:            cfg,
		store:          st,
		scanner:        scanner,
		covers:         covers,
		limiter:        limiter,
		transcodeCache: cache,
		progress:       NewProgressBuffer(st, log),
		log:            log,
		webDir:         webDir,
		login:          newLoginLimiter(),
		version:        Version,
	}
	srv.loadTranscodeCacheSettings()
	return srv
}

func (s *Server) Close() {
	if s.progress != nil {
		s.progress.Close()
	}
}

// Handler builds the full router including API and the SPA fallback.
func (s *Server) Handler() http.Handler {
	r := chi.NewRouter()
	r.Use(middleware.RequestID)
	r.Use(s.middlewareRecover)
	r.Use(s.middlewareLog)
	r.Use(securityHeaders)

	r.Route("/api/v1", func(api chi.Router) {
		api.Use(s.middlewareCSRF)
		api.Get("/health", s.handleHealth)
		api.Get("/auth/status", s.handleAuthStatus)
		api.Post("/auth/setup", s.handleSetup)
		api.Post("/auth/login", s.handleLogin)
		api.Post("/auth/register", s.handleRegister)

		api.Group(func(p chi.Router) {
			p.Use(s.withUser)
			p.Post("/auth/logout", s.handleLogout)
			p.Get("/me", s.handleMe)
			p.Patch("/me", s.handleUpdateMe)
			p.Post("/me/password", s.handleChangePassword)

			p.Get("/home", s.handleHome)
			p.Get("/libraries", s.handleMyLibraries)
			p.Get("/settings/transcode-cache", s.handleGetTranscodeCache)

			p.Get("/tracks/random", s.handleRandomTracks)
			p.Get("/tracks", s.handleListTracks)
			p.Get("/tracks/{id}", s.handleGetTrack)
			p.Put("/tracks/{id}/favorite", s.handleFavorite)
			p.Delete("/tracks/{id}/favorite", s.handleUnfavorite)
			p.Get("/tracks/{id}/lyrics", s.handleLyrics)
			p.Get("/tracks/{id}/cover", s.handleTrackCover)
			p.Get("/tracks/{id}/stream", s.handleStream)
			p.Get("/tracks/{id}/transcode", s.handleTranscode)
			p.Post("/tracks/{id}/progress", s.handleProgress)
			p.Post("/tracks/{id}/played", s.handlePlayed)

			p.Get("/favorites", s.handleFavorites)
			p.Get("/history", s.handleHistory)
			p.Get("/history/rankings", s.handleHistoryRankings)
			p.Delete("/history", s.handleClearHistory)

			p.Get("/albums", s.handleListAlbums)
			p.Get("/albums/{id}", s.handleGetAlbum)
			p.Get("/albums/{id}/cover", s.handleAlbumCover)

			p.Get("/artists", s.handleListArtists)
			p.Get("/artists/{id}", s.handleGetArtist)
			p.Get("/artists/{id}/cover", s.handleArtistCover)

			p.Get("/search", s.handleSearch)

			p.Get("/playlists", s.handleListPlaylists)
			p.Post("/playlists", s.handleCreatePlaylist)
			p.Get("/playlists/{id}", s.handleGetPlaylist)
			p.Patch("/playlists/{id}", s.handleUpdatePlaylist)
			p.Delete("/playlists/{id}", s.handleDeletePlaylist)
			p.Post("/playlists/{id}/tracks", s.handleAddPlaylistTrack)
			p.Delete("/playlists/{id}/tracks/{trackId}", s.handleRemovePlaylistTrack)
			p.Put("/playlists/{id}/order", s.handleReorderPlaylist)
			p.Get("/playlists/{id}/cover", s.handlePlaylistCover)
			p.Put("/playlists/{id}/cover", s.handleUpdatePlaylistCover)

			p.Route("/admin", func(adm chi.Router) {
				adm.Use(s.requireAdmin)
				adm.Get("/libraries", s.handleAdminListLibraries)
				adm.Post("/libraries", s.handleAdminCreateLibrary)
				adm.Post("/libraries/scan-all", s.handleAdminScanAll)
				adm.Patch("/libraries/{id}", s.handleAdminUpdateLibrary)
				adm.Delete("/libraries/{id}", s.handleAdminDeleteLibrary)
				adm.Post("/libraries/{id}/scan", s.handleAdminStartScan)
				adm.Get("/scans", s.handleAdminListScans)
				adm.Get("/scans/{id}", s.handleAdminGetScan)
				adm.Get("/scans/{id}/errors", s.handleAdminScanErrors)
				adm.Get("/users", s.handleAdminListUsers)
				adm.Post("/users", s.handleAdminCreateUser)
				adm.Patch("/users/{id}", s.handleAdminUpdateUser)
				adm.Delete("/users/{id}", s.handleAdminDeleteUser)
				adm.Post("/backups", s.handleAdminCreateBackup)
				adm.Get("/backups", s.handleAdminListBackups)
				adm.Put("/settings/transcode-cache", s.handleUpdateTranscodeCache)
				adm.Delete("/settings/transcode-cache", s.handleClearTranscodeCache)
			})
		})
	})

	r.NotFound(s.handleNotFound)
	r.MethodNotAllowed(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasPrefix(r.URL.Path, "/api/") {
			writeError(w, http.StatusMethodNotAllowed, "method_not_allowed", "不支持的请求方法")
			return
		}
		http.Error(w, "Method Not Allowed", http.StatusMethodNotAllowed)
	})
	return r
}

func (s *Server) handleHealth(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := contextWithTimeout(r, 2*time.Second)
	defer cancel()
	if err := s.store.Ping(ctx); err != nil {
		writeError(w, http.StatusServiceUnavailable, "db_unavailable", "数据库不可用")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"status": "ok", "version": s.version, "time": store.NowMS()})
}

func (s *Server) handleNotFound(w http.ResponseWriter, r *http.Request) {
	if strings.HasPrefix(r.URL.Path, "/api/") || r.URL.Path == "/api" {
		writeError(w, http.StatusNotFound, "not_found", "接口不存在")
		return
	}
	s.serveSPA(w, r)
}

func (s *Server) serveSPA(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		http.Error(w, "Method Not Allowed", http.StatusMethodNotAllowed)
		return
	}
	indexPath := filepath.Join(s.webDir, "index.html")
	if st, err := os.Stat(indexPath); err != nil || st.IsDir() {
		w.Header().Set("Content-Type", "text/plain; charset=utf-8")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte("MusicX API is running. Web UI is not built yet (missing index.html in MUSICX_WEB_DIR).\n"))
		return
	}
	clean := path.Clean("/" + r.URL.Path)
	rel := strings.TrimPrefix(clean, "/")
	if rel != "" && rel != "." && !strings.Contains(rel, "..") {
		candidate := filepath.Join(s.webDir, filepath.FromSlash(rel))
		if inside, err := filepath.Rel(s.webDir, candidate); err == nil && inside != ".." && !strings.HasPrefix(inside, ".."+string(os.PathSeparator)) {
			if st, err := os.Stat(candidate); err == nil && !st.IsDir() {
				if strings.HasPrefix(rel, "assets/") {
					w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
				} else {
					w.Header().Set("Cache-Control", "no-cache")
				}
				http.ServeFile(w, r, candidate)
				return
			}
		}
	}
	// SPA routes fall back to index.html. Unknown asset-like paths still get index, which the SPA handles.
	w.Header().Set("Cache-Control", "no-cache")
	http.ServeFile(w, r, indexPath)
}
