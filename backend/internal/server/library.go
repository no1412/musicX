package server

import (
	"crypto/rand"
	"encoding/binary"
	"errors"
	"fmt"
	"net/http"
	"os"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"musicx/internal/media"
	"musicx/internal/store"
)

func optionalUserID(r *http.Request) string {
	if u := currentUser(r); u != nil {
		return u.ID
	}
	return ""
}

func (s *Server) handleHome(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	a := accessFromUser(u)
	ctx, cancel := contextWithTimeout(r, 8*time.Second)
	defer cancel()

	stats, err := s.store.Stats(ctx, a, u.ID)
	if err != nil {
		s.writeStoreError(w, err)
		return
	}
	recentTracks, _, err := s.store.ListTracks(ctx, a, store.TrackFilter{Sort: "recent", Page: 1, PageSize: 12})
	if err != nil {
		s.writeStoreError(w, err)
		return
	}
	albums, _, err := s.store.ListAlbums(ctx, a, "", 1, 12)
	if err != nil {
		s.writeStoreError(w, err)
		return
	}
	playlists, err := s.store.ListPlaylists(ctx, a, u.ID, "", 6)
	if err != nil {
		s.writeStoreError(w, err)
		return
	}
	history, _, err := s.store.ListHistory(ctx, a, 1, 8)
	if err != nil {
		s.writeStoreError(w, err)
		return
	}
	progress, err := s.store.ListProgressTracks(ctx, a, u.ID, 12)
	if err != nil {
		s.writeStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"stats":              stats,
		"recent_tracks":      recentTracks,
		"albums":             albums,
		"playlists":          playlists,
		"history":            history,
		"continue_listening": progress,
	})
}

func (s *Server) handleMyLibraries(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	libs, err := s.accessibleLibraries(r.Context(), u)
	if err != nil {
		s.writeStoreError(w, err)
		return
	}
	for i := range libs {
		libs[i].UserIDs = nil
		libs[i].Scanning = s.scanner.Scanning(libs[i].ID)
		if u.Role != "admin" {
			libs[i].RootPath = ""
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": libs})
}

// --- tracks ---

func (s *Server) handleListTracks(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	a := accessFromUser(u)
	page, size := normalizePaging(r)
	q := r.URL.Query()
	ctx, cancel := contextWithTimeout(r, 8*time.Second)
	defer cancel()
	filter := store.TrackFilter{
		Query:    q.Get("q"),
		AlbumID:  q.Get("album_id"),
		ArtistID: q.Get("artist_id"),
		Favorite: queryBool(r, "favorite"),
		Sort:     q.Get("sort"),
		Page:     page,
		PageSize: size,
	}
	items, total, err := s.store.ListTracks(ctx, a, filter)
	if err != nil {
		s.writeStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, pageResponse(items, total, page, size))
}

func (s *Server) handleGetTrack(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	t, err := s.store.GetTrack(r.Context(), accessFromUser(u), u.ID, urlParam(r, "id"))
	if err != nil {
		s.writeStoreError(w, err)
		return
	}
	if name, rel, err := s.store.TrackLocation(r.Context(), t.LibraryID, t.FilePath); err != nil {
		s.log.Warn("resolve track location failed", "track", t.ID, "error", err)
	} else {
		t.LibraryName = name
		t.RelPath = rel
	}
	writeJSON(w, http.StatusOK, t)
}

// randomTrackSeed picks a fresh shuffle seed for each request unless the client supplies one.
func randomTrackSeed() int64 {
	var b [8]byte
	if _, err := rand.Read(b[:]); err == nil {
		if v := int64(binary.LittleEndian.Uint64(b[:])) & 0x7fffffff; v > 0 {
			return v
		}
	}
	v := time.Now().UnixNano() % 2147483646
	if v <= 0 {
		v += 2147483646
	}
	return v
}

func parseExcludeIDs(values []string) []string {
	seen := make(map[string]struct{})
	out := make([]string, 0)
	for _, raw := range values {
		for _, part := range strings.Split(raw, ",") {
			id := strings.TrimSpace(part)
			if id == "" {
				continue
			}
			if _, dup := seen[id]; dup {
				continue
			}
			seen[id] = struct{}{}
			out = append(out, id)
			if len(out) >= 100 {
				return out
			}
		}
	}
	return out
}

// handleRandomTracks returns a seed-stable shuffled page of every accessible track so the
// home shuffle action can start immediately and lazily extend its queue as playback advances.
func (s *Server) handleRandomTracks(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	a := accessFromUser(u)
	q := r.URL.Query()
	var seed int64
	if raw := strings.TrimSpace(q.Get("seed")); raw != "" {
		if v, err := strconv.ParseInt(raw, 10, 64); err == nil && v > 0 {
			seed = v
		}
	}
	if seed <= 0 {
		seed = randomTrackSeed()
	}
	page, size := normalizePaging(r)
	if v := queryInt(r, "limit", 0); v > 0 && !q.Has("page_size") {
		size = v
		if size > 200 {
			size = 200
		}
	}
	ctx, cancel := contextWithTimeout(r, 8*time.Second)
	defer cancel()
	items, total, err := s.store.ListRandomTracks(ctx, a, seed, page, size, parseExcludeIDs(q["exclude"]))
	if err != nil {
		s.writeStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"items":     items,
		"total":     total,
		"page":      page,
		"page_size": size,
		"seed":      seed,
	})
}

func (s *Server) handleFavorite(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	if err := s.store.AddFavorite(r.Context(), accessFromUser(u), u.ID, urlParam(r, "id")); err != nil {
		s.writeStoreError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) handleUnfavorite(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	// Verify the track is within the caller's accessible libraries before touching favorites.
	if _, err := s.store.GetTrack(r.Context(), accessFromUser(u), u.ID, urlParam(r, "id")); err != nil {
		s.writeStoreError(w, err)
		return
	}
	if err := s.store.RemoveFavorite(r.Context(), u.ID, urlParam(r, "id")); err != nil {
		s.writeStoreError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) handleFavorites(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	page, size := normalizePaging(r)
	items, total, err := s.store.ListTracks(r.Context(), accessFromUser(u), store.TrackFilter{
		Favorite: true, Sort: "recent", Page: page, PageSize: size,
	})
	if err != nil {
		s.writeStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, pageResponse(items, total, page, size))
}

func (s *Server) handleHistory(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	page, size := normalizePaging(r)
	items, total, err := s.store.ListHistory(r.Context(), accessFromUser(u), page, size)
	if err != nil {
		s.writeStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, pageResponse(items, total, page, size))
}

func (s *Server) handleHistoryRankings(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	page, size := normalizePaging(r)
	items, total, err := s.store.ListHistoryRanking(r.Context(), accessFromUser(u), page, size)
	if err != nil {
		s.writeStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, pageResponse(items, total, page, size))
}

func (s *Server) handleClearHistory(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	if err := s.store.ClearHistory(r.Context(), u.ID); err != nil {
		s.writeStoreError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

type progressRequest struct {
	PositionMS int64 `json:"position_ms"`
}

func (s *Server) handleProgress(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	var req progressRequest
	if err := decodeJSON(w, r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "bad_request", err.Error())
		return
	}
	if req.PositionMS < 0 {
		req.PositionMS = 0
	}
	t, err := s.store.GetTrack(r.Context(), accessFromUser(u), u.ID, urlParam(r, "id"))
	if err != nil {
		s.writeStoreError(w, err)
		return
	}
	if t.DurationMS > 0 && req.PositionMS > t.DurationMS {
		req.PositionMS = t.DurationMS
	}
	s.progress.Set(u.ID, t.ID, req.PositionMS)
	w.WriteHeader(http.StatusNoContent)
}

type playedRequest struct {
	MSPlayed  int64 `json:"ms_played"`
	Completed bool  `json:"completed"`
}

func (s *Server) handlePlayed(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	var req playedRequest
	if err := decodeJSON(w, r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "bad_request", err.Error())
		return
	}
	if req.MSPlayed < 0 {
		req.MSPlayed = 0
	}
	t, err := s.store.GetTrack(r.Context(), accessFromUser(u), u.ID, urlParam(r, "id"))
	if err != nil {
		s.writeStoreError(w, err)
		return
	}
	if err := s.store.AddHistory(r.Context(), u.ID, t.ID, req.MSPlayed); err != nil {
		s.writeStoreError(w, err)
		return
	}
	// Finished tracks restart from the beginning next time.
	if req.Completed || (t.DurationMS > 0 && req.MSPlayed >= t.DurationMS*95/100) {
		s.progress.Set(u.ID, t.ID, 0)
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) handleLyrics(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	t, err := s.store.GetTrack(r.Context(), accessFromUser(u), u.ID, urlParam(r, "id"))
	if err != nil {
		s.writeStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"track_id": t.ID, "lyrics": t.Lyrics})
}

// --- covers ---

func (s *Server) serveCover(w http.ResponseWriter, r *http.Request, t *store.Track, label string, size int) {
	s.serveCoverWithCache(w, r, t, label, size, "public, max-age=86400")
}

func (s *Server) serveCoverWithCache(w http.ResponseWriter, r *http.Request, t *store.Track, label string, size int, cacheControl string) {
	size = media.NormalizeCoverSize(size)
	if t != nil && t.HasCover {
		path, err := s.covers.Get(r.Context(), t, size)
		if err == nil {
			f, openErr := os.Open(path)
			if openErr == nil {
				defer f.Close()
				if st, statErr := f.Stat(); statErr == nil {
					w.Header().Set("Content-Type", "image/jpeg")
					w.Header().Set("Cache-Control", cacheControl)
					w.Header().Set("ETag", fmt.Sprintf(`"%s-%d-%d"`, t.ID, t.FileMtime, size))
					http.ServeContent(w, r, t.ID+".jpg", st.ModTime(), f)
					return
				}
			}
		} else if !errors.Is(err, media.ErrNoCover) {
			s.log.Debug("cover extraction failed", "track", t.ID, "error", err)
		}
	}
	if label == "" && t != nil {
		label = t.AlbumTitle
	}
	svg := media.PlaceholderSVG(label, size)
	w.Header().Set("Content-Type", "image/svg+xml; charset=utf-8")
	if cacheControl == "no-cache" {
		w.Header().Set("Cache-Control", "no-cache")
	} else {
		w.Header().Set("Cache-Control", "public, max-age=3600")
	}
	w.Header().Set("Content-Length", fmt.Sprintf("%d", len(svg)))
	w.WriteHeader(http.StatusOK)
	if r.Method != http.MethodHead {
		_, _ = w.Write(svg)
	}
}

func coverSize(r *http.Request) int {
	return queryInt(r, "size", 300)
}

func (s *Server) handleTrackCover(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	t, err := s.store.GetTrack(r.Context(), accessFromUser(u), u.ID, urlParam(r, "id"))
	if err != nil {
		if errors.Is(err, store.ErrNotFound) {
			writeError(w, http.StatusNotFound, "not_found", "封面不存在")
			return
		}
		s.writeStoreError(w, err)
		return
	}
	s.serveCover(w, r, t, t.AlbumTitle, coverSize(r))
}

func (s *Server) handleAlbumCover(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	a := accessFromUser(u)
	al, tracks, err := s.store.GetAlbum(r.Context(), a, urlParam(r, "id"))
	if err != nil {
		if errors.Is(err, store.ErrNotFound) {
			writeError(w, http.StatusNotFound, "not_found", "专辑不存在")
			return
		}
		s.writeStoreError(w, err)
		return
	}
	var cover *store.Track
	for i := range tracks {
		if tracks[i].ID == al.CoverTrackID && tracks[i].HasCover {
			cover = &tracks[i]
			break
		}
	}
	s.serveCover(w, r, cover, al.Title, coverSize(r))
}

func (s *Server) handleArtistCover(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	a := accessFromUser(u)
	ar, err := s.store.GetArtist(r.Context(), a, urlParam(r, "id"))
	if err != nil {
		if errors.Is(err, store.ErrNotFound) {
			writeError(w, http.StatusNotFound, "not_found", "歌手不存在")
			return
		}
		s.writeStoreError(w, err)
		return
	}
	var cover *store.Track
	if ar.CoverTrackID != "" {
		if t, err := s.store.GetTrack(r.Context(), a, u.ID, ar.CoverTrackID); err == nil && t.HasCover {
			cover = t
		}
	}
	s.serveCover(w, r, cover, ar.Name, coverSize(r))
}

// --- albums & artists ---

func (s *Server) handleListAlbums(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	page, size := normalizePaging(r)
	items, total, err := s.store.ListAlbums(r.Context(), accessFromUser(u), r.URL.Query().Get("q"), page, size)
	if err != nil {
		s.writeStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, pageResponse(items, total, page, size))
}

func (s *Server) handleGetAlbum(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	al, tracks, err := s.store.GetAlbum(r.Context(), accessFromUser(u), urlParam(r, "id"))
	if err != nil {
		s.writeStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"album": al, "tracks": tracks})
}

func (s *Server) handleListArtists(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	page, size := normalizePaging(r)
	items, total, err := s.store.ListArtists(r.Context(), accessFromUser(u), r.URL.Query().Get("q"), page, size)
	if err != nil {
		s.writeStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, pageResponse(items, total, page, size))
}

func (s *Server) handleGetArtist(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	a := accessFromUser(u)
	id := urlParam(r, "id")
	ar, err := s.store.GetArtist(r.Context(), a, id)
	if err != nil {
		s.writeStoreError(w, err)
		return
	}
	albums, err := s.store.AlbumsByArtist(r.Context(), a, id)
	if err != nil {
		s.writeStoreError(w, err)
		return
	}
	tracks, _, err := s.store.ListTracks(r.Context(), a, store.TrackFilter{ArtistID: id, Sort: "album", Page: 1, PageSize: 500})
	if err != nil {
		s.writeStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"artist": ar, "albums": albums, "tracks": tracks})
}

// --- search ---

func (s *Server) handleSearch(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	a := accessFromUser(u)
	q := strings.TrimSpace(r.URL.Query().Get("q"))
	if utf8.RuneCountInString(q) > 100 {
		q = string([]rune(q)[:100])
	}
	if q == "" {
		writeJSON(w, http.StatusOK, map[string]any{"query": "", "tracks": []store.Track{}, "albums": []store.AlbumSummary{}, "artists": []store.ArtistSummary{}})
		return
	}
	ctx, cancel := contextWithTimeout(r, 8*time.Second)
	defer cancel()
	limit := queryInt(r, "limit", 20)
	if limit < 1 || limit > 50 {
		limit = 20
	}
	tracks, err := s.store.SearchTracks(ctx, a, q, limit)
	if err != nil {
		s.writeStoreError(w, err)
		return
	}
	albums, _, err := s.store.ListAlbums(ctx, a, q, 1, limit)
	if err != nil {
		s.writeStoreError(w, err)
		return
	}
	artists, _, err := s.store.ListArtists(ctx, a, q, 1, limit)
	if err != nil {
		s.writeStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"query": q, "tracks": tracks, "albums": albums, "artists": artists})
}
