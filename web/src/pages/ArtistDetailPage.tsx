import { useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ChevronLeft, Mic, Play, Shuffle } from 'lucide-react'
import { errorMessage, get } from '../lib/api'
import type { ArtistDetail } from '../lib/types'
import { useBack, useScrollToTop } from '../hooks/useScroll'
import { usePlayArtist } from '../hooks/usePlay'
import { AlbumGrid } from '../components/cards'
import { TrackTable } from '../components/TrackTable'
import { Cover, EmptyState, ErrorState, PageLoader } from '../components/ui'

export function ArtistDetailPage() {
  const { id = '' } = useParams()
  const playArtist = usePlayArtist()
  const back = useBack('/artists')
  useScrollToTop()

  const query = useQuery({
    queryKey: ['artist', id],
    queryFn: () => get<ArtistDetail>(`/artists/${encodeURIComponent(id)}`),
    enabled: Boolean(id),
  })

  const backLink = (
    <button
      type="button"
      onClick={back}
      className="mb-4 inline-flex items-center gap-1 text-sm text-sand transition hover:text-amber-300"
    >
      <ChevronLeft size={16} />
      返回歌手
    </button>
  )

  if (query.isLoading) return <PageLoader />
  if (query.isError) {
    return (
      <div>
        {backLink}
        <ErrorState message={errorMessage(query.error)} onRetry={() => void query.refetch()} />
      </div>
    )
  }
  const data = query.data
  if (!data) {
    return (
      <div>
        {backLink}
        <EmptyState icon={<Mic size={32} />} title="歌手不存在" description="这位歌手可能已被移除，或你无权访问其所在的媒体库。" />
      </div>
    )
  }

  const { artist, albums, tracks } = data

  return (
    <div>
      {backLink}
      <section className="relative mb-8 overflow-hidden rounded-3xl border border-ink-700/70 bg-gradient-to-br from-ink-800 via-ink-850 to-ink-900 p-5 sm:p-7">
        <div className="pointer-events-none absolute -right-24 -top-28 h-80 w-80 rounded-full bg-rose-500/10 blur-3xl" />
        <div className="relative flex flex-col items-center gap-5 text-center sm:flex-row sm:items-end sm:gap-7 sm:text-left">
          <Cover kind="artist" id={artist.id} label={artist.name} size={500} className="h-36 w-36 flex-none shadow-2xl sm:h-48 sm:w-48" rounded="rounded-full" />
          <div className="min-w-0 flex-1">
            <div className="text-xs font-medium uppercase tracking-widest text-amber-400/90">歌手</div>
            <h1 className="mt-1.5 text-balance text-2xl font-extrabold leading-tight tracking-tight text-cream sm:text-4xl">{artist.name}</h1>
            <div className="mt-2 text-sm text-mute">
              {artist.track_count} 首歌曲 · {artist.album_count} 张专辑
            </div>
            <div className="mt-5 flex flex-wrap justify-center gap-2.5 sm:justify-start">
              <button type="button" className="btn-primary" disabled={!tracks.length} onClick={() => void playArtist(artist.id)}>
                <Play size={16} fill="currentColor" />
                播放全部歌曲
              </button>
              <button type="button" className="btn-secondary" disabled={!tracks.length} onClick={() => void playArtist(artist.id, true)}>
                <Shuffle size={16} />
                随机播放
              </button>
            </div>
          </div>
        </div>
      </section>

      {albums.length > 0 ? (
        <section className="mb-10">
          <h2 className="mb-4 text-lg font-bold tracking-tight text-cream md:text-xl">专辑</h2>
          <AlbumGrid albums={albums} />
        </section>
      ) : null}

      <section>
        <h2 className="mb-4 text-lg font-bold tracking-tight text-cream md:text-xl">全部歌曲</h2>
        {tracks.length === 0 ? (
          <EmptyState icon={<Mic size={30} />} title="这位歌手名下没有歌曲" />
        ) : (
          <TrackTable tracks={tracks} showIndex showAlbum />
        )}
      </section>
    </div>
  )
}
