import { Fragment, type MouseEvent } from 'react'
import { Link } from 'react-router-dom'
import type { Track } from '../lib/types'

interface ArtistLinksProps {
  track: Pick<Track, 'artist_display' | 'artists' | 'artist_ids'>
  className?: string
  linkClassName?: string
  fallback?: string
  /** Called after an artist link is clicked (for example to close a drawer or modal). */
  onNavigate?: () => void
}

/**
 * Renders a track's artists, linking each one to its artist detail page when
 * the backend provided matching artist IDs. Older cached payloads without
 * `artist_ids` gracefully fall back to plain text.
 */
export function ArtistLinks({
  track,
  className,
  linkClassName = 'transition hover:text-amber-300 hover:underline underline-offset-2',
  fallback = '未知歌手',
  onNavigate,
}: ArtistLinksProps) {
  const artists = Array.isArray(track.artists) ? track.artists : []
  const ids = Array.isArray(track.artist_ids) ? track.artist_ids : []
  const linkable = artists.length > 0 && ids.length === artists.length && ids.some((id) => Boolean(id))

  if (!linkable) {
    return <span className={className}>{track.artist_display || fallback}</span>
  }

  const stop = (e: MouseEvent<HTMLAnchorElement>) => {
    e.stopPropagation()
    onNavigate?.()
  }

  return (
    <span className={className}>
      {artists.map((name, i) => {
        const id = ids[i]
        return (
          <Fragment key={`${id || name}-${i}`}>
            {i > 0 ? <span className="opacity-60"> / </span> : null}
            {id ? (
              <Link to={`/artists/${encodeURIComponent(id)}`} onClick={stop} className={linkClassName}>
                {name}
              </Link>
            ) : (
              <span>{name}</span>
            )}
          </Fragment>
        )
      })}
    </span>
  )
}
