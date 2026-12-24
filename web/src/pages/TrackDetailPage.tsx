import type { ReactNode } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Calendar,
  ChevronLeft,
  Clock,
  Disc3,
  Download,
  Heart,
  ListMusic,
  ListPlus,
  Loader2,
  MapPin,
  Music2,
  Pause,
  Play,
  ScrollText,
  SkipForward,
  Tag,
} from 'lucide-react'
import { del, errorMessage, get, put } from '../lib/api'
import { audioInfoLine, downloadUrl, formatDate, formatDuration, formatTime, qualityLabel } from '../lib/format'
import { invalidateLibrary } from '../lib/invalidate'
import type { Track } from '../lib/types'
import { useLyrics } from '../hooks/useLyrics'
import { useBack, useScrollToTop } from '../hooks/useScroll'
import { usePlayer } from '../stores/player'
import { useUI } from '../stores/ui'
import { ArtistLinks } from '../components/ArtistLinks'
import { LyricsView } from '../components/LyricsView'
import { Cover, EmptyState, ErrorState, PageLoader } from '../components/ui'

function InfoRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-ink-700/50 py-2.5 text-sm last:border-b-0">
      <dt className="flex-none text-mute">{label}</dt>
      <dd className="min-w-0 text-right text-sand">{children}</dd>
    </div>
  )
}

export function TrackDetailPage() {
  const { id = '' } = useParams()
  const qc = useQueryClient()
  const toast = useUI((s) => s.toast)
  const openPicker = useUI((s) => s.openPicker)
  const layout = useUI((s) => s.trackDetailLayout)
  const lyricFontSize = useUI((s) => s.trackDetailFontSize)

  const query = useQuery({
    queryKey: ['track', id],
    queryFn: () => get<Track>(`/tracks/${encodeURIComponent(id)}`),
    enabled: Boolean(id),
  })
  const track = query.data
  const { parsed, isLoading: lyricsLoading, isError: lyricsError } = useLyrics(track?.id ?? id, Boolean(track))

  const current = usePlayer((s) => s.current)
  const playing = usePlayer((s) => s.playing)
  const loading = usePlayer((s) => s.loading)
  const currentTime = usePlayer((s) => s.currentTime)

  const favorite = useMutation({
    mutationFn: (next: boolean) => {
      if (!track) return Promise.resolve()
      const tid = encodeURIComponent(track.id)
      return next ? put<void>(`/tracks/${tid}/favorite`) : del<void>(`/tracks/${tid}/favorite`)
    },
    onSuccess: (_data, next) => {
      if (!track) return
      const updated = { ...track, is_favorite: next }
      qc.setQueryData(['track', track.id], updated)
      usePlayer.getState().replaceTrack(updated)
      toast(next ? '已添加到我的收藏' : '已取消收藏', 'success')
      void invalidateLibrary(qc)
    },
    onError: (err) => toast(errorMessage(err), 'error'),
  })

  const back = useBack('/songs')
  useScrollToTop()

  const backLink = (
    <button
      type="button"
      onClick={back}
      className="mb-4 inline-flex items-center gap-1 text-sm text-sand transition hover:text-amber-300"
    >
      <ChevronLeft size={16} />
      返回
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
  if (!track) {
    return (
      <div>
        {backLink}
        <EmptyState icon={<Music2 size={32} />} title="歌曲不存在" description="这首歌曲可能已被移除，或你无权访问其所在的媒体库。" />
      </div>
    )
  }

  const isCurrent = current?.id === track.id
  const isPlayingThis = isCurrent && playing

  const togglePlay = () => {
    const player = usePlayer.getState()
    if (player.current?.id === track.id) player.toggle()
    else player.playTrack(track)
  }

  const addToQueue = () => {
    usePlayer.getState().enqueue([track])
    toast('已加入播放队列', 'success')
  }

  const playNext = () => {
    usePlayer.getState().playNext(track)
    toast('已添加到下一首播放', 'success')
  }

  const lyricsFirst = layout === 'lyrics'
  const compact = layout === 'compact'
  const dense = lyricsFirst || compact

  const infoRows = (
    <>
      <InfoRow label="专辑">
        <Link
          to={`/albums/${encodeURIComponent(track.album_id)}`}
          className="transition hover:text-amber-300 hover:underline underline-offset-2"
        >
          {track.album_title}
        </Link>
      </InfoRow>
      <InfoRow label="歌手">
        <ArtistLinks track={track} />
      </InfoRow>
      <InfoRow label="时长">{formatDuration(track.duration_ms)}</InfoRow>
      <InfoRow label="音质">{qualityLabel(track) || '未知'}</InfoRow>
      {audioInfoLine(track) ? (
        <InfoRow label="音频参数">
          <span className="break-words">{audioInfoLine(track)}</span>
        </InfoRow>
      ) : null}
      {track.year ? <InfoRow label="年份">{track.year}</InfoRow> : null}
      {track.genre ? (
        <InfoRow label="流派">
          <span className="inline-flex items-center gap-1">
            <Tag size={12} />
            {track.genre}
          </span>
        </InfoRow>
      ) : null}
      <InfoRow label="添加时间">{formatDate(track.created_at)}</InfoRow>
      {track.library_name || track.rel_path ? (
        <InfoRow label="位置">
          <span className="flex items-start justify-end gap-1.5">
            <MapPin size={13} className="mt-1 flex-none text-amber-400/80" />
            <span className="min-w-0 break-all text-xs leading-relaxed">
              {track.library_name ? <span className="font-medium text-cream">{track.library_name}</span> : null}
              {track.library_name && track.rel_path ? <span className="text-mute"> / </span> : null}
              {track.rel_path ? <span className="font-mono text-[11px] text-sand/90">{track.rel_path}</span> : null}
            </span>
          </span>
        </InfoRow>
      ) : null}
    </>
  )

  return (
    <div>
      {backLink}
      <section
        className={`relative overflow-hidden rounded-3xl border border-ink-700/70 bg-gradient-to-br from-ink-800 via-ink-850 to-ink-900 ${
          dense ? 'mb-5 p-4 sm:p-5' : 'mb-8 p-5 sm:p-7'
        }`}
      >
        <div className="pointer-events-none absolute -right-24 -top-28 h-80 w-80 rounded-full bg-amber-500/10 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-32 -left-16 h-72 w-72 rounded-full bg-orange-500/10 blur-3xl" />
        <div
          className={`relative flex flex-col items-center gap-5 text-center sm:flex-row sm:text-left ${
            dense ? 'sm:items-center sm:gap-6' : 'sm:items-end sm:gap-8'
          }`}
        >
          <Cover
            kind="track"
            id={track.id}
            label={track.album_title}
            size={600}
            className={`${
              compact ? 'h-32 w-32 sm:h-40 sm:w-40' : lyricsFirst ? 'h-28 w-28 sm:h-36 sm:w-36' : 'h-44 w-44 sm:h-56 sm:w-56'
            } flex-none shadow-2xl`}
            rounded="rounded-2xl"
          />
          <div className="min-w-0 flex-1">
            <div className="text-xs font-medium uppercase tracking-widest text-amber-400/90">歌曲</div>
            <h1
              className={`mt-1.5 text-balance break-words font-extrabold leading-tight tracking-tight text-cream ${
                dense ? 'text-xl sm:text-2xl' : 'text-2xl sm:text-4xl'
              }`}
            >
              {track.title}
            </h1>
            <div className="mt-2 text-sm text-sand">
              <ArtistLinks track={track} />
            </div>
            <div className="mt-2 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-sm text-mute sm:justify-start">
              <Link
                to={`/albums/${encodeURIComponent(track.album_id)}`}
                className="inline-flex items-center gap-1.5 transition hover:text-amber-300"
              >
                <Disc3 size={14} />
                {track.album_title}
              </Link>
              <span className="inline-flex items-center gap-1.5">
                <Clock size={14} />
                {formatTime(track.duration_ms / 1000)}
              </span>
              {track.year ? (
                <span className="inline-flex items-center gap-1.5">
                  <Calendar size={14} />
                  {track.year}
                </span>
              ) : null}
              {qualityLabel(track) ? <span>{qualityLabel(track)}</span> : null}
            </div>
            <div className={`${dense ? 'mt-4' : 'mt-5'} flex flex-wrap justify-center gap-2.5 sm:justify-start`}>
              <button type="button" className="btn-primary" onClick={togglePlay}>
                {loading && isCurrent && !playing ? (
                  <Loader2 size={16} className="animate-spin" />
                ) : isPlayingThis ? (
                  <Pause size={16} fill="currentColor" />
                ) : (
                  <Play size={16} fill="currentColor" />
                )}
                {isPlayingThis ? '暂停' : isCurrent ? '继续播放' : '播放'}
              </button>
              <button
                type="button"
                className="btn-secondary"
                disabled={favorite.isPending}
                onClick={() => favorite.mutate(!track.is_favorite)}
              >
                <Heart size={16} className={track.is_favorite ? 'fill-amber-400 text-amber-400' : ''} />
                {track.is_favorite ? '已收藏' : '收藏'}
              </button>
              <button type="button" className="btn-secondary" onClick={addToQueue}>
                <ListPlus size={16} />
                加入队列
              </button>
              <button type="button" className="btn-ghost" onClick={playNext}>
                <SkipForward size={15} />
                下一首播放
              </button>
              <button type="button" className="btn-ghost" onClick={() => openPicker(track)}>
                <ListMusic size={15} />
                加入歌单
              </button>
              <a href={downloadUrl(track.id)} className="btn-ghost" download>
                <Download size={15} />
                下载
              </a>
            </div>
          </div>
        </div>
      </section>

      {lyricsFirst ? (
        <>
          <section className="mx-auto max-w-4xl rounded-3xl border border-ink-700/70 bg-ink-850/60 p-5 sm:p-7">
            <div className="mb-4 flex items-center gap-2 text-base font-bold text-cream">
              <ScrollText size={18} className="text-amber-400" />
              歌词
            </div>
            <LyricsView
              parsed={parsed}
              loading={lyricsLoading}
              error={lyricsError}
              currentTime={isCurrent ? currentTime : null}
              onSeek={isCurrent ? (t) => usePlayer.getState().seek(t) : undefined}
              variant="page"
              fontSize={lyricFontSize}
              className="max-h-[70vh] overflow-y-auto"
            />
          </section>

          <section className="mx-auto mt-6 max-w-4xl rounded-3xl border border-ink-700/70 bg-ink-850/60 p-5 sm:p-7">
            <h2 className="mb-2 flex items-center gap-2 text-base font-bold text-cream">
              <Music2 size={17} className="text-amber-400" />
              歌曲信息
            </h2>
            <dl className="grid gap-x-8 sm:grid-cols-2">{infoRows}</dl>
          </section>
        </>
      ) : (
        <div className={compact ? 'grid gap-4 lg:grid-cols-[minmax(0,1fr)_280px]' : 'grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]'}>
          <section
            className={`rounded-3xl border border-ink-700/70 bg-ink-850/60 ${
              compact ? 'rounded-2xl p-4 sm:p-5' : 'p-5 sm:p-7'
            }`}
          >
            <div className={`${compact ? 'mb-3' : 'mb-4'} flex items-center gap-2 text-base font-bold text-cream`}>
              <ScrollText size={18} className="text-amber-400" />
              歌词
            </div>
            <LyricsView
              parsed={parsed}
              loading={lyricsLoading}
              error={lyricsError}
              currentTime={isCurrent ? currentTime : null}
              onSeek={isCurrent ? (t) => usePlayer.getState().seek(t) : undefined}
              variant="page"
              fontSize={lyricFontSize}
              className={compact ? 'max-h-[420px] overflow-y-auto' : 'max-h-[560px] overflow-y-auto'}
            />
          </section>

          <aside className="space-y-4">
            <section
              className={`rounded-3xl border border-ink-700/70 bg-ink-850/60 ${
                compact ? 'rounded-2xl p-4' : 'p-5'
              }`}
            >
              <h2 className={`${compact ? 'mb-1.5' : 'mb-2'} flex items-center gap-2 text-base font-bold text-cream`}>
                <Music2 size={17} className="text-amber-400" />
                歌曲信息
              </h2>
              <dl>{infoRows}</dl>
            </section>
          </aside>
        </div>
      )}
    </div>
  )
}
