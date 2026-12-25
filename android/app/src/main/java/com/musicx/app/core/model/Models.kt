package com.musicx.app.core.model

import kotlinx.serialization.Serializable

@Serializable
data class User(
    val id: String,
    val username: String = "",
    val displayName: String = "",
    val avatar: String = "",
    val role: String = "user",
    val disabled: Boolean = false,
    val createdAt: Long = 0,
    val updatedAt: Long = 0,
    val libraryIds: List<String>? = null,
)

@Serializable
data class Library(
    val id: String,
    val name: String = "",
    val rootPath: String = "",
    val trackCount: Int = 0,
    val userIds: List<String>? = null,
    val createdAt: Long = 0,
    val updatedAt: Long = 0,
    val scanning: Boolean = false,
    val scanFrequency: String = "off",
    val grantAllUsers: Boolean = false,
)

@Serializable
data class Track(
    val id: String,
    val libraryId: String = "",
    val title: String = "",
    val artistDisplay: String = "",
    val artists: List<String> = emptyList(),
    val artistIds: List<String> = emptyList(),
    val albumId: String = "",
    val albumTitle: String = "",
    val albumArtist: String = "",
    val discNo: Int = 0,
    val trackNo: Int = 0,
    val year: Int = 0,
    val durationMs: Long = 0,
    val bitrate: Int = 0,
    val sampleRate: Int = 0,
    val bitDepth: Int = 0,
    val channels: Int = 0,
    val format: String = "",
    val codec: String = "",
    val genre: String = "",
    val hasCover: Boolean = false,
    val isFavorite: Boolean = false,
    val progressMs: Long = 0,
    val createdAt: Long = 0,
    val updatedAt: Long = 0,
    val libraryName: String? = null,
    val relPath: String? = null,
)

@Serializable
data class AlbumSummary(
    val id: String,
    val title: String = "",
    val albumArtist: String = "",
    val year: Int = 0,
    val trackCount: Int = 0,
    val durationMs: Long = 0,
)

@Serializable
data class ArtistSummary(
    val id: String,
    val name: String = "",
    val trackCount: Int = 0,
    val albumCount: Int = 0,
)

@Serializable
data class PlaylistSummary(
    val id: String,
    val name: String = "",
    val description: String = "",
    val trackCount: Int = 0,
    val coverTrackId: String = "",
    val coverSource: String = "auto",
    val hasTrack: Boolean = false,
    val createdAt: Long = 0,
    val updatedAt: Long = 0,
)

@Serializable
data class Playlist(
    val id: String,
    val name: String = "",
    val description: String = "",
    val trackCount: Int = 0,
    val coverTrackId: String = "",
    val coverSource: String = "auto",
    val hasTrack: Boolean = false,
    val createdAt: Long = 0,
    val updatedAt: Long = 0,
    val tracks: List<Track> = emptyList(),
)

@Serializable
data class HistoryEntry(
    val id: String,
    val track: Track,
    val playedAt: Long = 0,
    val msPlayed: Long = 0,
)

@Serializable
data class HistoryRanking(
    val track: Track,
    val playCount: Int = 0,
    val totalMsPlayed: Long = 0,
    val lastPlayedAt: Long = 0,
)

@Serializable
data class Paged<T>(
    val items: List<T> = emptyList(),
    val total: Int = 0,
    val page: Int = 1,
    val pageSize: Int = 0,
)

@Serializable
data class RandomTracksResponse(
    val items: List<Track> = emptyList(),
    val total: Int = 0,
    val page: Int = 1,
    val pageSize: Int = 0,
    val seed: Long = 0,
)

@Serializable
data class HomeStats(
    val tracks: Int = 0,
    val albums: Int = 0,
    val artists: Int = 0,
    val playlists: Int = 0,
)

@Serializable
data class HomeData(
    val stats: HomeStats = HomeStats(),
    val recentTracks: List<Track> = emptyList(),
    val albums: List<AlbumSummary> = emptyList(),
    val playlists: List<PlaylistSummary> = emptyList(),
    val history: List<HistoryEntry> = emptyList(),
    val continueListening: List<Track> = emptyList(),
)

@Serializable
data class AlbumDetail(
    val album: AlbumSummary,
    val tracks: List<Track> = emptyList(),
)

@Serializable
data class ArtistDetail(
    val artist: ArtistSummary,
    val albums: List<AlbumSummary> = emptyList(),
    val tracks: List<Track> = emptyList(),
)

@Serializable
data class SearchResult(
    val query: String = "",
    val tracks: List<Track> = emptyList(),
    val albums: List<AlbumSummary> = emptyList(),
    val artists: List<ArtistSummary> = emptyList(),
)

@Serializable
data class AuthStatus(
    val setupRequired: Boolean = false,
    val registrationOpen: Boolean = false,
)

@Serializable
data class MeResponse(
    val user: User,
    val libraries: List<Library> = emptyList(),
)

@Serializable
data class LyricsResponse(
    val trackId: String = "",
    val lyrics: String = "",
)

@Serializable
data class UserResponse(val user: User)

@Serializable
data class ItemsResponse<T>(val items: List<T> = emptyList())

@Serializable
data class ErrorBody(val code: String = "error", val message: String = "请求失败")

@Serializable
data class ErrorEnvelope(val error: ErrorBody = ErrorBody())

@Serializable
data class LoginRequest(val username: String, val password: String)

@Serializable
data class RegisterRequest(
    val username: String,
    val displayName: String,
    val password: String,
)

@Serializable
data class UpdateMeRequest(
    val displayName: String? = null,
    val avatar: String? = null,
)

@Serializable
data class ChangePasswordRequest(
    val currentPassword: String,
    val newPassword: String,
)

@Serializable
data class PlaylistRequest(val name: String, val description: String = "")

@Serializable
data class AddPlaylistTracksRequest(val trackIds: List<String>)

@Serializable
data class ReorderPlaylistRequest(val trackIds: List<String>)

@Serializable
data class PlaylistCoverRequest(val trackId: String = "", val image: String = "")

@Serializable
data class ProgressRequest(val positionMs: Long)

@Serializable
data class PlayedRequest(val msPlayed: Long, val completed: Boolean)

@Serializable
data class HealthInfo(
    val status: String = "",
    val version: String = "",
    val time: Long = 0,
)
