package store

// Access describes the caller's identity for authorization-aware queries.
type Access struct {
	UserID  string
	IsAdmin bool
	Role    string
}

type User struct {
	ID           string   `json:"id"`
	Username     string   `json:"username"`
	DisplayName  string   `json:"display_name"`
	Avatar       string   `json:"avatar"`
	PasswordHash string   `json:"-"`
	Role         string   `json:"role"`
	Disabled     bool     `json:"disabled"`
	CreatedAt    int64    `json:"created_at"`
	UpdatedAt    int64    `json:"updated_at"`
	LibraryIDs   []string `json:"library_ids,omitempty"`
}

type Library struct {
	ID            string   `json:"id"`
	Name          string   `json:"name"`
	RootPath      string   `json:"root_path"`
	TrackCount    int      `json:"track_count"`
	UserIDs       []string `json:"user_ids"`
	CreatedAt     int64    `json:"created_at"`
	UpdatedAt     int64    `json:"updated_at"`
	Scanning      bool     `json:"scanning"`
	ScanFrequency string   `json:"scan_frequency"`
	GrantAllUsers bool     `json:"grant_all_users"`
}

type Track struct {
	ID            string   `json:"id"`
	LibraryID     string   `json:"library_id"`
	Title         string   `json:"title"`
	ArtistDisplay string   `json:"artist_display"`
	Artists       []string `json:"artists"`
	ArtistIDs     []string `json:"artist_ids"`
	AlbumID       string   `json:"album_id"`
	AlbumTitle    string   `json:"album_title"`
	AlbumArtist   string   `json:"album_artist"`
	DiscNo        int      `json:"disc_no"`
	TrackNo       int      `json:"track_no"`
	Year          int      `json:"year"`
	DurationMS    int64    `json:"duration_ms"`
	Bitrate       int      `json:"bitrate"`
	SampleRate    int      `json:"sample_rate"`
	BitDepth      int      `json:"bit_depth"`
	Channels      int      `json:"channels"`
	Format        string   `json:"format"`
	Codec         string   `json:"codec"`
	Genre         string   `json:"genre"`
	HasCover      bool     `json:"has_cover"`
	IsFavorite    bool     `json:"is_favorite"`
	ProgressMS    int64    `json:"progress_ms"`
	CreatedAt     int64    `json:"created_at"`
	UpdatedAt     int64    `json:"updated_at"`
	// Display-only location populated by the track detail endpoint.
	LibraryName string `json:"library_name,omitempty"`
	RelPath     string `json:"rel_path,omitempty"`
	// Fields used for cover extraction and lyrics; not serialized directly.
	FilePath  string `json:"-"`
	CoverPath string `json:"-"`
	Embedded  bool   `json:"-"`
	Lyrics    string `json:"-"`
	Missing   bool   `json:"-"`
	FileMtime int64  `json:"-"`
	FileSize  int64  `json:"-"`
}

type AlbumSummary struct {
	ID           string `json:"id"`
	Title        string `json:"title"`
	AlbumArtist  string `json:"album_artist"`
	Year         int    `json:"year"`
	TrackCount   int    `json:"track_count"`
	DurationMS   int64  `json:"duration_ms"`
	CoverTrackID string `json:"-"`
}

type ArtistSummary struct {
	ID           string `json:"id"`
	Name         string `json:"name"`
	TrackCount   int    `json:"track_count"`
	AlbumCount   int    `json:"album_count"`
	CoverTrackID string `json:"-"`
}

type PlaylistSummary struct {
	ID           string `json:"id"`
	Name         string `json:"name"`
	Description  string `json:"description"`
	TrackCount   int    `json:"track_count"`
	CoverTrackID string `json:"cover_track_id,omitempty"`
	// CoverSource is auto (first track with artwork), track (manually chosen track) or image (uploaded image).
	CoverSource string `json:"cover_source"`
	// CoverImage holds the uploaded data URL and is never serialized in list responses.
	CoverImage string `json:"-"`
	HasTrack   bool   `json:"has_track"`
	CreatedAt  int64  `json:"created_at"`
	UpdatedAt  int64  `json:"updated_at"`
}

type Playlist struct {
	PlaylistSummary
	Tracks []Track `json:"tracks"`
}

type HistoryEntry struct {
	ID       string `json:"id"`
	Track    Track  `json:"track"`
	PlayedAt int64  `json:"played_at"`
	MSPlayed int64  `json:"ms_played"`
}

// HistoryRanking aggregates all-time plays of one track for the current user.
type HistoryRanking struct {
	Track         Track `json:"track"`
	PlayCount     int   `json:"play_count"`
	TotalMSPlayed int64 `json:"total_ms_played"`
	LastPlayedAt  int64 `json:"last_played_at"`
}

type TrackFilter struct {
	Query     string
	AlbumID   string
	ArtistID  string
	Favorite  bool
	OnlyOwned bool
	Sort      string
	Page      int
	PageSize  int
}

type ScanJob struct {
	ID          string `json:"id"`
	LibraryID   string `json:"library_id"`
	LibraryName string `json:"library_name,omitempty"`
	Status      string `json:"status"`
	Total       int    `json:"total"`
	Processed   int    `json:"processed"`
	Added       int    `json:"added"`
	Updated     int    `json:"updated"`
	Skipped     int    `json:"skipped"`
	Missing     int    `json:"missing"`
	Errors      int    `json:"errors"`
	CurrentPath string `json:"current_path"`
	Message     string `json:"message"`
	StartedAt   int64  `json:"started_at"`
	FinishedAt  int64  `json:"finished_at"`
	CreatedAt   int64  `json:"created_at"`
}

type ScanError struct {
	ID        int64  `json:"id"`
	JobID     string `json:"job_id"`
	Path      string `json:"path"`
	Message   string `json:"message"`
	CreatedAt int64  `json:"created_at"`
}

type HomeStats struct {
	Tracks    int `json:"tracks"`
	Albums    int `json:"albums"`
	Artists   int `json:"artists"`
	Playlists int `json:"playlists"`
}

func normalizePage(page, pageSize int) (int, int) {
	if page < 1 {
		page = 1
	}
	if pageSize < 1 {
		pageSize = 50
	}
	if pageSize > 1000 {
		pageSize = 1000
	}
	return page, pageSize
}
