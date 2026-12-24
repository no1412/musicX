import type { ReactNode } from 'react'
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
  actions,
}: {
  title: string
  subtitle?: string
  to?: string
  linkLabel?: string
  actions?: ReactNode
}) {
  return (
    <div className="mb-4 flex items-end justify-between gap-4">
      <div className="min-w-0">
        <h2 className="truncate text-lg font-bold tracking-tight text-cream md:text-xl">{title}</h2>
        {subtitle ? <p className="mt-0.5 truncate text-sm text-mute">{subtitle}</p> : null}
      </div>
      {actions || to ? (
        <div className="flex flex-none items-center gap-2">
          {actions}
          {to ? (
            <Link to={to} className="text-sm font-medium text-amber-300 transition hover:text-amber-200">
              {linkLabel} →
            </Link>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

export function AlbumCard({ album }: { album: AlbumSummary }) {
  const playAlbum = usePlayAlbum()
  const meta = [album.album_artist || '未知歌手', album.year > 0 ? String(album.year) : null].filter(Boolean).join(' · ')
  return (
    <div className="group min-w-0">
      <div className="relative overflow-hidden rounded-xl">
        <Cover kind="album" id={album.id} label={album.title} size={400} className="aspect-square w-full transition duration-500 group-hover:scale-[1.04]" rounded="rounded-xl" />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/60 via-black/0 to-black/0 opacity-70 transition group-hover:opacity-100" />
        <Link to={`/albums/${album.id}`} className="absolute inset-0" aria-label={album.title} />
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            void playAlbum(album.id)
          }}
          className="absolute bottom-2 right-2 flex h-9 w-9 translate-y-2 items-center justify-center rounded-full bg-gradient-to-br from-amber-300 to-orange-500 text-on-accent opacity-0 shadow-glow transition duration-200 hover:scale-105 group-hover:translate-y-0 group-hover:opacity-100"
          aria-label={`播放专辑 ${album.title}`}
        >
          <Play size={15} fill="currentColor" className="ml-0.5" />
        </button>
      </div>
      <div className="mt-2 min-w-0 px-0.5">
        <Link to={`/albums/${album.id}`} className="block truncate text-[13px] font-semibold text-cream transition hover:text-amber-200">
          {album.title}
        </Link>
        <div className="mt-0.5 truncate text-[11px] text-mute">{meta}</div>
      </div>
    </div>
  )
}

export function ArtistCard({ artist }: { artist: ArtistSummary }) {
  const playArtist = usePlayArtist()
  return (
    <div className="group min-w-0 text-center">
      <div className="relative mx-auto w-full max-w-[150px]">
        <div className="overflow-hidden rounded-full">
          <Cover kind="artist" id={artist.id} label={artist.name} size={400} className="aspect-square w-full transition duration-500 group-hover:scale-[1.04]" rounded="rounded-full" />
        </div>
        <Link to={`/artists/${artist.id}`} className="absolute inset-0 rounded-full" aria-label={artist.name} />
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            void playArtist(artist.id)
          }}
          className="absolute bottom-1 right-1 flex h-8 w-8 translate-y-2 items-center justify-center rounded-full bg-gradient-to-br from-amber-300 to-orange-500 text-on-accent opacity-0 shadow-glow transition duration-200 hover:scale-105 group-hover:translate-y-0 group-hover:opacity-100"
          aria-label={`播放歌手 ${artist.name}`}
        >
          <Play size={13} fill="currentColor" className="ml-0.5" />
        </button>
      </div>
      <div className="mt-2 min-w-0 px-1">
        <Link to={`/artists/${artist.id}`} className="block truncate text-[13px] font-semibold text-cream transition hover:text-amber-200">
          {artist.name}
        </Link>
        <div className="mt-0.5 truncate text-[11px] text-mute">
          {artist.track_count} 首歌曲 · {artist.album_count} 张专辑
        </div>
      </div>
    </div>
  )
}

export function PlaylistCard({ playlist }: { playlist: PlaylistSummary }) {
  return (
    <Link to={`/playlists/${playlist.id}`} className="group block min-w-0">
      <div className="relative overflow-hidden rounded-xl">
        <Cover kind="playlist" id={playlist.id} label={playlist.name} size={400} version={playlist.updated_at} className="aspect-square w-full transition duration-500 group-hover:scale-[1.04]" rounded="rounded-xl" />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/70 via-black/10 to-transparent" />
        <div className="absolute bottom-2 left-2 flex items-center gap-1 rounded-full bg-black/55 px-2 py-0.5 text-[11px] font-medium text-white backdrop-blur">
          <ListMusic size={12} />
          {playlist.track_count} 首
        </div>
      </div>
      <div className="mt-2 min-w-0 px-0.5">
        <div className="truncate text-[13px] font-semibold text-cream transition group-hover:text-amber-200">{playlist.name}</div>
        <div className="mt-0.5 truncate text-[11px] text-mute">{playlist.description || `更新于 ${new Date(playlist.updated_at).toLocaleDateString('zh-CN')}`}</div>
      </div>
    </Link>
  )
}

export function AlbumGrid({ albums }: { albums: AlbumSummary[] }) {
  return (
    <div className="grid grid-cols-2 gap-x-3 gap-y-4 sm:grid-cols-4 md:grid-cols-5 xl:grid-cols-8">
      {albums.map((a) => (
        <AlbumCard key={a.id} album={a} />
      ))}
    </div>
  )
}

export function ArtistGrid({ artists }: { artists: ArtistSummary[] }) {
  return (
    <div className="grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-4 md:grid-cols-5 xl:grid-cols-8">
      {artists.map((a) => (
        <ArtistCard key={a.id} artist={a} />
      ))}
    </div>
  )
}

export function PlaylistGrid({ playlists }: { playlists: PlaylistSummary[] }) {
  return (
    <div className="grid grid-cols-2 gap-x-3 gap-y-4 sm:grid-cols-4 md:grid-cols-5 xl:grid-cols-7">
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
