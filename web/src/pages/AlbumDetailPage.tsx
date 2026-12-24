import { Link, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ChevronLeft, Disc3, Play, Shuffle } from 'lucide-react'
import { errorMessage, get } from '../lib/api'
import { formatDuration } from '../lib/format'
import type { AlbumDetail } from '../lib/types'
import { useBack, useScrollToTop } from '../hooks/useScroll'
import { usePlayAlbum } from '../hooks/usePlay'
import { TrackTable } from '../components/TrackTable'
import { Cover, EmptyState, ErrorState, PageLoader } from '../components/ui'

export function AlbumDetailPage() {
  const { id = '' } = useParams()
  const playAlbum = usePlayAlbum()
  const back = useBack('/albums')
  useScrollToTop()

  const query = useQuery({
    queryKey: ['album', id],
    queryFn: () => get<AlbumDetail>(`/albums/${encodeURIComponent(id)}`),
    enabled: Boolean(id),
  })

  if (query.isLoading) return <PageLoader />
  if (query.isError) {
    return (
      <div>
        <BackLink onBack={back} />
        <ErrorState message={errorMessage(query.error)} onRetry={() => void query.refetch()} />
      </div>
    )
  }
  const data = query.data
  if (!data) {
    return (
      <div>
        <BackLink onBack={back} />
        <EmptyState icon={<Disc3 size={32} />} title="专辑不存在" description="这张专辑可能已被移除，或你无权访问它所在的媒体库。" />
      </div>
    )
  }

  const { album, tracks } = data
  const albumArtist = tracks
    .flatMap((t) => (t.artists ?? []).map((name, i) => ({ name, id: t.artist_ids?.[i] ?? '' })))
    .find((a) => a.id && a.name === album.album_artist)
  const meta = [album.year > 0 ? `${album.year} 年` : null, `${album.track_count} 首歌曲`, formatDuration(album.duration_ms)].filter(Boolean).join(' · ')

  return (
    <div>
      <BackLink onBack={back} />
      <section className="relative mb-8 overflow-hidden rounded-3xl border border-ink-700/70 bg-gradient-to-br from-ink-800 via-ink-850 to-ink-900 p-5 sm:p-7">
        <div className="pointer-events-none absolute -right-24 -top-28 h-80 w-80 rounded-full bg-amber-500/15 blur-3xl" />
        <div className="relative flex flex-col gap-5 sm:flex-row sm:items-end sm:gap-7">
          <Cover kind="album" id={album.id} label={album.title} size={500} className="h-40 w-40 flex-none shadow-2xl sm:h-52 sm:w-52" rounded="rounded-2xl" />
          <div className="min-w-0 flex-1">
            <div className="text-xs font-medium uppercase tracking-widest text-amber-400/90">专辑</div>
            <h1 className="mt-1.5 text-balance text-2xl font-extrabold leading-tight tracking-tight text-cream sm:text-4xl">{album.title}</h1>
            <div className="mt-2.5 text-sm text-sand">
              {album.album_artist ? (
                <>
                  歌手：
                  {albumArtist ? (
                    <Link
                      to={`/artists/${encodeURIComponent(albumArtist.id)}`}
                      className="font-medium text-cream underline-offset-2 transition hover:text-amber-300 hover:underline"
                    >
                      {album.album_artist}
                    </Link>
                  ) : (
                    <span className="font-medium text-cream">{album.album_artist}</span>
                  )}
                </>
              ) : (
                '未知歌手'
              )}
            </div>
            <div className="mt-1 text-xs text-mute">{meta}</div>
            <div className="mt-5 flex flex-wrap gap-2.5">
              <button type="button" className="btn-primary" disabled={!tracks.length} onClick={() => void playAlbum(album.id)}>
                <Play size={16} fill="currentColor" />
                播放专辑
              </button>
              <button type="button" className="btn-secondary" disabled={!tracks.length} onClick={() => void playAlbum(album.id, true)}>
                <Shuffle size={16} />
                随机播放
              </button>
            </div>
          </div>
        </div>
      </section>

      {tracks.length === 0 ? (
        <EmptyState icon={<Disc3 size={30} />} title="这张专辑里没有歌曲" />
      ) : (
        <TrackTable tracks={tracks} showIndex showAlbum={false} />
      )}
    </div>
  )
}

function BackLink({ onBack }: { onBack: () => void }) {
  return (
    <button
      type="button"
      onClick={onBack}
      className="mb-4 inline-flex items-center gap-1 text-sm text-sand transition hover:text-amber-300"
    >
      <ChevronLeft size={16} />
      返回专辑
    </button>
  )
}
