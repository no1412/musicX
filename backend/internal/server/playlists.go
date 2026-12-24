package server

import (
	"bytes"
	"crypto/sha256"
	"encoding/base64"
	"fmt"
	"net/http"
	"strings"
	"time"

	"musicx/internal/store"
)

const maxPlaylistCoverBytes = 512 * 1024

func validatePlaylistCoverImage(image string) string {
	if image == "" {
		return ""
	}
	if len(image) > 720_000 || !avatarDataURLRe.MatchString(image) {
		return "封面格式无效，请上传 PNG、JPG 或 WebP 图片（不超过 512 KB）"
	}
	raw, err := base64.StdEncoding.DecodeString(image[strings.Index(image, ",")+1:])
	if err != nil || len(raw) == 0 || len(raw) > maxPlaylistCoverBytes {
		return "封面图片大小需在 512 KB 以内"
	}
	return ""
}

func (s *Server) handleListPlaylists(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	page, size := normalizePaging(r)
	trackID := strings.TrimSpace(r.URL.Query().Get("track_id"))
	items, total, err := s.store.ListPlaylistsPage(r.Context(), accessFromUser(u), u.ID, r.URL.Query().Get("q"), page, size)
	if err != nil {
		s.writeStoreError(w, err)
		return
	}
	if trackID != "" {
		membership, err := s.store.PlaylistTrackMembership(r.Context(), u.ID, trackID)
		if err != nil {
			s.writeStoreError(w, err)
			return
		}
		for i := range items {
			items[i].HasTrack = membership[items[i].ID]
		}
	}
	writeJSON(w, http.StatusOK, pageResponse(items, total, page, size))
}

type playlistRequest struct {
	Name        string `json:"name"`
	Description string `json:"description"`
}

func (s *Server) handleCreatePlaylist(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	var req playlistRequest
	if err := decodeJSON(w, r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "bad_request", err.Error())
		return
	}
	if len([]rune(strings.TrimSpace(req.Description))) > 500 {
		writeError(w, http.StatusBadRequest, "invalid_input", "歌单简介不能超过 500 个字符")
		return
	}
	p, err := s.store.CreatePlaylist(r.Context(), u.ID, req.Name, req.Description)
	if err != nil {
		s.writeStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, p)
}

func (s *Server) handleGetPlaylist(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	p, err := s.store.GetPlaylist(r.Context(), accessFromUser(u), u.ID, urlParam(r, "id"))
	if err != nil {
		s.writeStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, p)
}

func (s *Server) handleUpdatePlaylist(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	var req playlistRequest
	if err := decodeJSON(w, r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "bad_request", err.Error())
		return
	}
	if len([]rune(strings.TrimSpace(req.Description))) > 500 {
		writeError(w, http.StatusBadRequest, "invalid_input", "歌单简介不能超过 500 个字符")
		return
	}
	p, err := s.store.UpdatePlaylist(r.Context(), u.ID, urlParam(r, "id"), req.Name, req.Description)
	if err != nil {
		s.writeStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, p)
}

func (s *Server) handleDeletePlaylist(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	if err := s.store.DeletePlaylist(r.Context(), u.ID, urlParam(r, "id")); err != nil {
		s.writeStoreError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

type addPlaylistTracksRequest struct {
	TrackID  string   `json:"track_id"`
	TrackIDs []string `json:"track_ids"`
}

func (s *Server) handleAddPlaylistTrack(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	var req addPlaylistTracksRequest
	if err := decodeJSON(w, r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "bad_request", err.Error())
		return
	}
	ids := req.TrackIDs
	if req.TrackID != "" {
		ids = append([]string{req.TrackID}, ids...)
	}
	if len(ids) == 0 {
		writeError(w, http.StatusBadRequest, "bad_request", "缺少 track_id")
		return
	}
	if len(ids) > 500 {
		writeError(w, http.StatusBadRequest, "bad_request", "一次最多添加 500 首歌曲")
		return
	}
	playlistID := urlParam(r, "id")
	for _, tid := range ids {
		if err := s.store.AddPlaylistTrack(r.Context(), accessFromUser(u), u.ID, playlistID, tid); err != nil {
			s.writeStoreError(w, err)
			return
		}
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) handleRemovePlaylistTrack(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	if err := s.store.RemovePlaylistTrack(r.Context(), u.ID, urlParam(r, "id"), urlParam(r, "trackId")); err != nil {
		s.writeStoreError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

type reorderRequest struct {
	TrackIDs []string `json:"track_ids"`
}

func (s *Server) handleReorderPlaylist(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	var req reorderRequest
	if err := decodeJSON(w, r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "bad_request", err.Error())
		return
	}
	if len(req.TrackIDs) > 10000 {
		writeError(w, http.StatusBadRequest, "bad_request", "歌曲数量过多")
		return
	}
	if err := s.store.ReorderPlaylist(r.Context(), u.ID, urlParam(r, "id"), req.TrackIDs); err != nil {
		s.writeStoreError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

type playlistCoverRequest struct {
	TrackID string `json:"track_id"`
	Image   string `json:"image"`
}

func (s *Server) handleUpdatePlaylistCover(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	var req playlistCoverRequest
	if err := decodeJSON(w, r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "bad_request", err.Error())
		return
	}
	req.TrackID = strings.TrimSpace(req.TrackID)
	if req.TrackID != "" && req.Image != "" {
		writeError(w, http.StatusBadRequest, "invalid_input", "歌曲封面与上传图片只能二选一")
		return
	}
	if msg := validatePlaylistCoverImage(req.Image); msg != "" {
		writeError(w, http.StatusBadRequest, "invalid_input", msg)
		return
	}
	p, err := s.store.SetPlaylistCover(r.Context(), accessFromUser(u), u.ID, urlParam(r, "id"), req.TrackID, req.Image)
	if err != nil {
		s.writeStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, p)
}

func serveDataURLImage(w http.ResponseWriter, r *http.Request, dataURL string, version int64) bool {
	comma := strings.IndexByte(dataURL, ',')
	if comma < 0 || !strings.HasPrefix(dataURL, "data:image/") {
		return false
	}
	contentType := strings.Split(dataURL[len("data:"):comma], ";")[0]
	raw, err := base64.StdEncoding.DecodeString(dataURL[comma+1:])
	if err != nil || len(raw) == 0 {
		return false
	}
	sum := sha256.Sum256(raw)
	w.Header().Set("Content-Type", contentType)
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("ETag", fmt.Sprintf(`"%x"`, sum))
	http.ServeContent(w, r, "cover.jpg", time.UnixMilli(version), bytes.NewReader(raw))
	return true
}

func (s *Server) handlePlaylistCover(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	p, err := s.store.GetPlaylist(r.Context(), accessFromUser(u), u.ID, urlParam(r, "id"))
	if err != nil {
		if err == store.ErrNotFound {
			writeError(w, http.StatusNotFound, "not_found", "歌单不存在")
			return
		}
		s.writeStoreError(w, err)
		return
	}
	if p.CoverSource == "image" {
		image, err := s.store.GetPlaylistCoverImage(r.Context(), u.ID, p.ID)
		if err != nil && err != store.ErrNotFound {
			s.writeStoreError(w, err)
			return
		}
		if image != "" && serveDataURLImage(w, r, image, p.UpdatedAt) {
			return
		}
	}
	var cover *store.Track
	for i := range p.Tracks {
		if p.Tracks[i].ID == p.CoverTrackID && p.Tracks[i].HasCover {
			cover = &p.Tracks[i]
			break
		}
	}
	s.serveCoverWithCache(w, r, cover, p.Name, coverSize(r), "no-cache")
}
