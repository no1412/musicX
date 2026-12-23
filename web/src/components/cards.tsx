import { Link } from 'react-router-dom'
import { ListMusic, Play } from 'lucide-react'
import type { AlbumSummary, ArtistSummary, PlaylistSummary } from '../lib/types'
import { formatDuration } from '../lib/format'
import { usePlayAlbum, usePlayArtist } from '../hooks/usePlay'
import { Cover } from './ui'

export function SectionHeader({
  title,
  subtitle,
  to,
  linkLabel = '查看全部',
}: {
  title: string
  subtitle?: string
  to?: string
  linkLabel?: string
}) {
  return (
    <div className="mb-4 flex items-end justify-between gap-4">
      <div className="min-w-0">
        <h2 className="truncate text-lg font-bold tracking-tight text-cream md:text-xl">{title}</h2>
        {subtitle ? <p className="mt-0.5 truncate text-sm text-mute">{subtitle}</p> : null}
      </div>
      {to ? (
        <Link to={to} className="flex-none text-sm font-medium text-amber-300 transition hover:text-amber-200">
          {linkLabel} →
        </Link>
      ) : null}
    </div>
  )
}

export function AlbumCard({ album }: { album: AlbumSummary }) {
  const playAlbum = usePlayAlbum()
  const meta = [album.album_artist || '未知歌手', album.year > 0 ? String(album.year) : null].filter(Boolean).join(' · ')
  return (
    <div className="group min-w-0">
      <div className="relative overflow-hidden rounded-2xl">
        <Cover kind="album" id={album.id} label={album.title} size={400} className="aspect-square w-full transition duration-500 group-hover:scale-[1.04]" rounded="rounded-2xl" />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/60 via-black/0 to-black/0 opacity-70 transition group-hover:opacity-100" />
        <Link to={`/albums/${album.id}`} className="absolute inset-0" aria-label={album.title} />
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            void playAlbum(album.id)
          }}
          className="absolute bottom-3 right-3 flex h-11 w-11 translate-y-2 items-center justify-center rounded-full bg-gradient-to-br from-amber-300 to-orange-500 text-on-accent opacity-0 shadow-glow transition duration-200 hover:scale-105 group-hover:translate-y-0 group-hover:opacity-100"
          aria-label={`播放专辑 ${album.title}`}
        >
          <Play size={18} fill="currentColor" className="ml-0.5" />
        </button>
      </div>
      <div className="mt-3 min-w-0 px-0.5">
        <Link to={`/albums/${album.id}`} className="block truncate text-sm font-semibold text-cream transition hover:text-amber-200">
          {album.title}
        </Link>
        <div className="mt-0.5 truncate text-xs text-mute">{meta}</div>
      </div>
    </div>
  )
}

export function ArtistCard({ artist }: { artist: ArtistSummary }) {
  const playArtist = usePlayArtist()
  return (
    <div className="group min-w-0 text-center">
      <div className="relative mx-auto w-full max-w-[200px] overflow-hidden rounded-full">
        <Cover kind="artist" id={artist.id} label={artist.name} size={400} className="aspect-square w-full transition duration-500 group-hover:scale-[1.04]" rounded="rounded-full" />
        <Link to={`/artists/${artist.id}`} className="absolute inset-0 rounded-full" aria-label={artist.name} />
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            void playArtist(artist.id)
          }}
          className="absolute bottom-1.5 right-1.5 flex h-10 w-10 translate-y-2 items-center justify-center rounded-full bg-gradient-to-br from-amber-300 to-orange-500 text-on-accent opacity-0 shadow-glow transition duration-200 hover:scale-105 group-hover:translate-y-0 group-hover:opacity-100"
          aria-label={`播放歌手 ${artist.name}`}
        >
          <Play size={17} fill="currentColor" className="ml-0.5" />
        </button>
      </div>
      <div className="mt-3 min-w-0 px-1">
        <Link to={`/artists/${artist.id}`} className="block truncate text-sm font-semibold text-cream transition hover:text-amber-200">
          {artist.name}
        </Link>
        <div className="mt-0.5 truncate text-xs text-mute">
          {artist.track_count} 首歌曲 · {artist.album_count} 张专辑
        </div>
      </div>
    </div>
  )
}

export function PlaylistCard({ playlist }: { playlist: PlaylistSummary }) {
  return (
    <Link to={`/playlists/${playlist.id}`} className="group block min-w-0">
      <div className="relative overflow-hidden rounded-2xl">
        <Cover kind="playlist" id={playlist.id} label={playlist.name} size={400} className="aspect-square w-full transition duration-500 group-hover:scale-[1.04]" rounded="rounded-2xl" />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/70 via-black/10 to-transparent" />
        <div className="absolute bottom-3 left-3 flex items-center gap-1.5 rounded-full bg-black/50 px-2.5 py-1 text-xs font-medium text-cream backdrop-blur">
          <ListMusic size={13} />
          {playlist.track_count} 首
        </div>
      </div>
      <div className="mt-3 min-w-0 px-0.5">
        <div className="truncate text-sm font-semibold text-cream transition group-hover:text-amber-200">{playlist.name}</div>
        <div className="mt-0.5 truncate text-xs text-mute">{playlist.description || `更新于 ${new Date(playlist.updated_at).toLocaleDateString('zh-CN')}`}</div>
      </div>
    </Link>
  )
}

export function AlbumGrid({ albums }: { albums: AlbumSummary[] }) {
  return (
    <div className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6">
      {albums.map((a) => (
        <AlbumCard key={a.id} album={a} />
      ))}
    </div>
  )
}

export function ArtistGrid({ artists }: { artists: ArtistSummary[] }) {
  return (
    <div className="grid grid-cols-2 gap-x-4 gap-y-7 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6">
      {artists.map((a) => (
        <ArtistCard key={a.id} artist={a} />
      ))}
    </div>
  )
}

export function PlaylistGrid({ playlists }: { playlists: PlaylistSummary[] }) {
  return (
    <div className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5">
      {playlists.map((p) => (
        <PlaylistCard key={p.id} playlist={p} />
      ))}
    </div>
  )
}

/** Small helper text for album cards in list form. */
export function albumMeta(album: AlbumSummary): string {
  return `${album.track_count} 首 · ${formatDuration(album.duration_ms)}`
}
