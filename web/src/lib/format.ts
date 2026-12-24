import type { Track } from './types'

/** Formats seconds as m:ss or h:mm:ss. */
export function formatTime(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds) || seconds < 0) return '--:--'
  const total = Math.floor(seconds)
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
  return `${m}:${String(s).padStart(2, '0')}`
}

/** Formats milliseconds as a human duration like "3 分 21 秒" or "1 小时 5 分". */
export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0 分钟'
  const totalMin = Math.round(ms / 60000)
  if (totalMin < 60) return `${Math.max(1, totalMin)} 分钟`
  const h = Math.floor(totalMin / 60)
  const m = totalMin % 60
  return m > 0 ? `${h} 小时 ${m} 分钟` : `${h} 小时`
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let value = bytes
  let idx = 0
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024
    idx++
  }
  return `${value >= 100 || idx === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[idx]}`
}

export function formatDate(ms: number): string {
  if (!ms) return '--'
  const d = new Date(ms)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function formatDateTime(ms: number): string {
  if (!ms) return '--'
  const d = new Date(ms)
  const hh = String(d.getHours()).padStart(2, '0')
  const mm = String(d.getMinutes()).padStart(2, '0')
  return `${formatDate(ms)} ${hh}:${mm}`
}

export function relativeTime(ms: number): string {
  const diff = Date.now() - ms
  if (diff < 60_000) return '刚刚'
  if (diff < 3600_000) return `${Math.floor(diff / 60_000)} 分钟前`
  if (diff < 86400_000) return `${Math.floor(diff / 3600_000)} 小时前`
  if (diff < 2 * 86400_000) return '昨天'
  if (diff < 7 * 86400_000) return `${Math.floor(diff / 86400_000)} 天前`
  return formatDate(ms)
}

/** Short technical summary such as "FLAC 24bit/96kHz" or "MP3 320kbps". */
export function qualityLabel(track: Track): string {
  const fmt = (track.format || track.codec || '').toUpperCase()
  const parts: string[] = []
  if (fmt) parts.push(fmt)
  if (track.bit_depth > 16) parts.push(`${track.bit_depth}bit`)
  if (track.sample_rate > 0) parts.push(`${+(track.sample_rate / 1000).toFixed(1)}kHz`)
  if (track.bitrate > 0 && !(track.bit_depth > 16)) parts.push(`${Math.round(track.bitrate / 1000)}kbps`)
  return parts.join(' ')
}

export function trackSubtitle(track: Track): string {
  return track.artist_display || '未知歌手'
}

export function coverUrl(kind: 'track' | 'album' | 'artist' | 'playlist', id: string, size = 300, version?: string | number): string {
  const base = `/api/v1/${kind === 'track' ? 'tracks' : kind === 'album' ? 'albums' : kind === 'artist' ? 'artists' : 'playlists'}/${encodeURIComponent(id)}/cover?size=${size}`
  return version === undefined || version === '' ? base : `${base}&v=${encodeURIComponent(String(version))}`
}

export function downloadUrl(trackId: string): string {
  return `/api/v1/tracks/${encodeURIComponent(trackId)}/stream?download=1`
}

/** Formats sample rate / channels for the track info line. */
export function audioInfoLine(track: Track): string {
  const bits: string[] = []
  if (track.format) bits.push(track.format.toUpperCase())
  if (track.sample_rate) bits.push(`${track.sample_rate} Hz`)
  if (track.bit_depth) bits.push(`${track.bit_depth} bit`)
  if (track.channels) bits.push(`${track.channels} 声道`)
  if (track.bitrate) bits.push(`${Math.round(track.bitrate / 1000)} kbps`)
  return bits.join(' · ')
}
