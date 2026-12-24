export type Role = 'admin' | 'user'

export interface User {
  id: string
  username: string
  display_name: string
  /** Uploaded avatar data URL; empty string means the default system avatar is shown. */
  avatar: string
  role: Role
  disabled: boolean
  created_at: number
  updated_at: number
  library_ids?: string[]
}

export type ScanFrequency = 'off' | 'realtime' | '30m' | '6h' | '12h' | '24h'

export interface Library {
  id: string
  name: string
  root_path: string
  track_count: number
  user_ids?: string[]
  created_at: number
  updated_at: number
  scanning: boolean
  scan_frequency: ScanFrequency
  /** When true every ordinary user (including users created later) can access this library without a per-user grant. */
  grant_all_users?: boolean
}

export interface Track {
  id: string
  library_id: string
  title: string
  artist_display: string
  artists: string[]
  artist_ids: string[]
  album_id: string
  album_title: string
  album_artist: string
  disc_no: number
  track_no: number
  year: number
  duration_ms: number
  bitrate: number
  sample_rate: number
  bit_depth: number
  channels: number
  format: string
  codec: string
  genre: string
  has_cover: boolean
  is_favorite: boolean
  progress_ms: number
  created_at: number
  updated_at: number
  /** Display-only library name and path relative to the library root (track detail only). */
  library_name?: string
  rel_path?: string
}

export interface AlbumSummary {
  id: string
  title: string
  album_artist: string
  year: number
  track_count: number
  duration_ms: number
}

export interface ArtistSummary {
  id: string
  name: string
  track_count: number
  album_count: number
}

export type PlaylistCoverSource = 'auto' | 'track' | 'image'

export interface PlaylistSummary {
  id: string
  name: string
  description: string
  track_count: number
  /** Effective track providing the cover: manually chosen track or the automatic track with artwork. */
  cover_track_id?: string
  /** auto = first track with artwork, track = manually chosen track, image = uploaded image. */
  cover_source?: PlaylistCoverSource
  /** Present when listing playlists with a track_id filter; true if the track is already in this playlist. */
  has_track?: boolean
  created_at: number
  updated_at: number
}

export interface Playlist extends PlaylistSummary {
  tracks: Track[]
}

export interface HistoryEntry {
  id: string
  track: Track
  played_at: number
  ms_played: number
}

/** All-time play count for one track, sorted by play_count descending. */
export interface HistoryRanking {
  track: Track
  play_count: number
  total_ms_played: number
  last_played_at: number
}

export interface Paged<T> {
  items: T[]
  total: number
  page: number
  page_size: number
}

/** One page of the deterministic shuffled library ordering; reuse `seed` for later pages. */
export interface RandomTracksResponse extends Paged<Track> {
  seed: number
}

export interface TranscodeCacheInfo {
  file_count: number
  size_bytes: number
  max_bytes: number
  max_gb: number
  retain_days: number
  allowed_gb?: number[]
  allowed_days?: number[]
}

export interface HomeStats {
  tracks: number
  albums: number
  artists: number
  playlists: number
}

export interface HomeData {
  stats: HomeStats
  recent_tracks: Track[]
  albums: AlbumSummary[]
  playlists: PlaylistSummary[]
  history: HistoryEntry[]
  continue_listening: Track[]
}

export interface AlbumDetail {
  album: AlbumSummary
  tracks: Track[]
}

export interface ArtistDetail {
  artist: ArtistSummary
  albums: AlbumSummary[]
  tracks: Track[]
}

export interface SearchResult {
  query: string
  tracks: Track[]
  albums: AlbumSummary[]
  artists: ArtistSummary[]
}

export interface AuthStatus {
  setup_required: boolean
  registration_open: boolean
}

export interface MeResponse {
  user: User
  libraries: Library[]
}

export interface LyricsResponse {
  track_id: string
  lyrics: string
}

export type ScanStatus = 'queued' | 'running' | 'completed' | 'failed'

export interface ScanJob {
  id: string
  library_id: string
  library_name?: string
  status: ScanStatus
  total: number
  processed: number
  added: number
  updated: number
  skipped: number
  missing: number
  errors: number
  current_path: string
  message: string
  started_at: number
  finished_at: number
  created_at: number
}

export interface ScanError {
  id: number
  job_id: string
  path: string
  message: string
  created_at: number
}

export interface ScanDetail {
  job: ScanJob
  errors: ScanError[]
}

export interface ScanListResponse {
  items: ScanJob[]
  active_library?: string
}

export interface HealthInfo {
  status: string
  version: string
  time: number
}

export interface BackupListResponse {
  items: BackupInfo[]
}

export interface BackupInfo {
  name: string
  size_bytes: number
  created_at: number
}
