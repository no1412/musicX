import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ArrowRight, ChevronLeft, ChevronRight, Disc3, Heart, History, Library, ListMusic, Loader2, Mic, Music2, Play, Shuffle } from 'lucide-react'
import { errorMessage, get } from '../lib/api'
import { coverUrl, formatTime, relativeTime } from '../lib/format'
import type { HomeData, Track } from '../lib/types'
import { useCurrentUser } from '../hooks/useAuth'
import { usePlayer } from '../stores/player'
import { useUI } from '../stores/ui'
import { AlbumGrid, PlaylistGrid, SectionHeader } from '../components/cards'
import { ArtistLinks } from '../components/ArtistLinks'
import { TrackTable } from '../components/TrackTable'
import { Cover, EmptyState, ErrorState, PageLoader } from '../components/ui'

function greeting(): string {
  const h = new Date().getHours()
  if (h < 6) return '夜深了'
  if (h < 11) return '早上好'
  if (h < 14) return '中午好'
  if (h < 18) return '下午好'
  return '晚上好'
}

function StatCard({ icon, label, value, to }: { icon: React.ReactNode; label: string; value: number; to: string }) {
  return (
    <Link to={to} className="card flex items-center gap-3.5 px-4 py-3.5 transition hover:border-amber-500/40 hover:bg-ink-800">
      <span className="flex h-10 w-10 flex-none items-center justify-center rounded-xl bg-amber-500/10 text-amber-400">{icon}</span>
      <span className="min-w-0">
        <span className="block text-xl font-bold leading-tight tabular-nums text-cream">{value}</span>
        <span className="block truncate text-xs text-mute">{label}</span>
      </span>
    </Link>
  )
}

function ContinueCard({ track }: { track: Track }) {
  const pct = track.duration_ms > 0 ? Math.min(100, Math.max(0, (track.progress_ms / track.duration_ms) * 100)) : 0
  const currentId = usePlayer((s) => s.current?.id)
  const isCurrent = currentId === track.id
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => usePlayer.getState().playTrack(track)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          usePlayer.getState().playTrack(track)
        }
      }}
      className={`group relative w-[220px] flex-none cursor-pointer overflow-hidden rounded-2xl border p-3 text-left transition sm:w-[250px] ${
        isCurrent ? 'border-amber-500/50 bg-ink-800' : 'border-ink-700/70 bg-ink-850/80 hover:border-ink-500 hover:bg-ink-800/90'
      }`}
    >
      <div className="flex items-center gap-3">
        <Cover kind="track" id={track.id} label={track.album_title} size={200} className="h-14 w-14 flex-none" rounded="rounded-xl" />
        <div className="min-w-0 flex-1">
          <div className={`truncate text-sm font-semibold ${isCurrent ? 'text-amber-300' : 'text-cream'}`}>{track.title}</div>
          <div className="mt-0.5 truncate text-xs text-mute">
            <ArtistLinks track={track} />
          </div>
          <div className="mt-1 text-[11px] tabular-nums text-mute/80">
            {formatTime(track.progress_ms / 1000)} / {formatTime(track.duration_ms / 1000)}
          </div>
        </div>
        <span className="flex h-9 w-9 flex-none items-center justify-center rounded-full bg-gradient-to-br from-amber-300 to-orange-500 text-on-accent opacity-90 shadow-glow transition group-hover:scale-105 group-hover:opacity-100">
          <Play size={15} fill="currentColor" className="ml-0.5" />
        </span>
      </div>
      <div className="mt-3 h-1 overflow-hidden rounded-full bg-ink-700">
        <div className="h-full rounded-full bg-gradient-to-r from-amber-400 to-orange-500" style={{ width: `${pct}%` }} />
      </div>
    </div>
  )
}

function ContinueListening({ tracks }: { tracks: Track[] }) {
  const scrollerRef = useRef<HTMLDivElement>(null)
  const [canScrollLeft, setCanScrollLeft] = useState(false)
  const [canScrollRight, setCanScrollRight] = useState(false)

  const updateArrows = useCallback(() => {
    const el = scrollerRef.current
    if (!el) return
    setCanScrollLeft(el.scrollLeft > 4)
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4)
  }, [])

  useEffect(() => {
    updateArrows()
    const el = scrollerRef.current
    if (!el) return
    const observer = new ResizeObserver(updateArrows)
    observer.observe(el)
    window.addEventListener('resize', updateArrows)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', updateArrows)
    }
  }, [updateArrows, tracks.length])

  const scrollByPage = (direction: -1 | 1) => {
    const el = scrollerRef.current
    if (!el) return
    el.scrollBy({ left: direction * Math.max(240, Math.round(el.clientWidth * 0.8)), behavior: 'smooth' })
  }

  return (
    <section>
      <SectionHeader
        title="继续收听"
        subtitle="从上一次停下的地方接着播放"
        actions={
          <div className="flex items-center gap-1">
            <button
              type="button"
              className="icon-btn h-8 w-8 border border-ink-700/70 bg-ink-850/70"
              onClick={() => scrollByPage(-1)}
              disabled={!canScrollLeft}
              aria-label="向前查看继续收听"
              title="向前查看"
            >
              <ChevronLeft size={16} />
            </button>
            <button
              type="button"
              className="icon-btn h-8 w-8 border border-ink-700/70 bg-ink-850/70"
              onClick={() => scrollByPage(1)}
              disabled={!canScrollRight}
              aria-label="向后查看继续收听"
              title="向后查看"
            >
              <ChevronRight size={16} />
            </button>
          </div>
        }
      />
      <div
        ref={scrollerRef}
        onScroll={updateArrows}
        className="no-scrollbar -mx-1 flex scroll-smooth gap-3 overflow-x-auto px-1 pb-2"
      >
        {tracks.map((t) => (
          <ContinueCard key={t.id} track={t} />
        ))}
      </div>
    </section>
  )
}

export function HomePage() {
  const user = useCurrentUser()
  const toast = useUI((s) => s.toast)
  const [shuffling, setShuffling] = useState(false)

  const home = useQuery({
    queryKey: ['home'],
    queryFn: () => get<HomeData>('/home'),
  })

  const data = home.data
  const empty = data && data.stats.tracks === 0

  const playRecent = (shuffle: boolean) => {
    if (!data?.recent_tracks.length) return
    usePlayer.getState().playQueue(data.recent_tracks, 0, shuffle)
  }

  const playRandom = async () => {
    if (shuffling) return
    setShuffling(true)
    try {
      const ok = await usePlayer.getState().playRandomLibrary()
      if (!ok) toast('音乐库里还没有可播放的歌曲', 'error')
    } catch (err) {
      toast(errorMessage(err), 'error')
    } finally {
      setShuffling(false)
    }
  }

  const addAllRecent = () => {
    if (!data?.recent_tracks.length) return
    usePlayer.getState().enqueue(data.recent_tracks)
    toast(`已把 ${data.recent_tracks.length} 首最近添加的歌曲加入队列`, 'success')
  }

  if (home.isLoading) return <PageLoader />
  if (home.isError) return <ErrorState message={errorMessage(home.error)} onRetry={() => void home.refetch()} />

  return (
    <div className="space-y-10">
      <section className="relative overflow-hidden rounded-3xl border border-ink-700/70 bg-gradient-to-br from-ink-800 via-ink-850 to-ink-900 px-6 py-7 sm:px-8 sm:py-9">
        <div className="pointer-events-none absolute -right-20 -top-24 h-72 w-72 rounded-full bg-amber-500/15 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-28 right-32 h-56 w-56 rounded-full bg-rose-600/10 blur-3xl" />
        <div className="relative">
          <div className="text-xs font-medium uppercase tracking-widest text-amber-400/90">MusicX 音乐库</div>
          <h1 className="mt-2 text-2xl font-extrabold tracking-tight text-cream sm:text-3xl">
            {greeting()}，{user?.display_name || user?.username}
          </h1>
          <p className="mt-2 max-w-xl text-sm leading-relaxed text-sand/85">
            {empty
              ? '你的音乐库还是空的。把音乐文件放进媒体目录，然后在「设置 → 媒体库与扫描」添加媒体库并扫描。'
              : `共收录 ${data?.stats.tracks ?? 0} 首歌曲、${data?.stats.albums ?? 0} 张专辑与 ${data?.stats.artists ?? 0} 位歌手。继续你的聆听吧。`}
          </p>
          {!empty && data?.recent_tracks.length ? (
            <div className="mt-5 flex flex-wrap gap-2.5">
              <button type="button" className="btn-primary" onClick={() => playRecent(false)}>
                <Play size={16} fill="currentColor" />
                播放最近添加
              </button>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => void playRandom()}
                disabled={shuffling}
                title="从全部歌曲中随机播放，播放队列会边播边加载"
              >
                {shuffling ? <Loader2 size={16} className="animate-spin" /> : <Shuffle size={16} />}
                随机播放
              </button>
              <button type="button" className="btn-ghost" onClick={addAllRecent}>
                加入播放队列
              </button>
            </div>
          ) : null}
        </div>
      </section>

      {empty ? (
        <EmptyState
          icon={<Library size={34} />}
          title="音乐库还是空的"
          description={
            user?.role === 'admin'
              ? '前往「设置 → 媒体库与扫描」添加已挂载的音乐目录（如 /media/music），然后启动扫描。也可以先检查当前账号是否被分配了媒体库权限。'
              : '请联系管理员为你的账号分配媒体库权限，或等待管理员添加并扫描音乐目录。'
          }
          action={
            user?.role === 'admin' ? (
              <Link to="/settings/libraries" className="btn-primary">
                <Library size={16} />
                管理媒体库
                <ArrowRight size={15} />
              </Link>
            ) : undefined
          }
        />
      ) : (
        <>
          {data && data.continue_listening.length > 0 ? (
            <ContinueListening tracks={data.continue_listening} />
          ) : null}

          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard icon={<Music2 size={19} />} label="首歌曲" value={data?.stats.tracks ?? 0} to="/songs" />
            <StatCard icon={<Disc3 size={19} />} label="张专辑" value={data?.stats.albums ?? 0} to="/albums" />
            <StatCard icon={<Mic size={19} />} label="位歌手" value={data?.stats.artists ?? 0} to="/artists" />
            <StatCard icon={<ListMusic size={19} />} label="个歌单" value={data?.stats.playlists ?? 0} to="/playlists" />
          </div>

          {data && data.recent_tracks.length > 0 ? (
            <section>
              <SectionHeader title="最近添加" subtitle="最新入库的歌曲" to="/songs?sort=recent" />
              <TrackTable tracks={data.recent_tracks} showIndex showAlbum />
            </section>
          ) : null}

          {data && data.albums.length > 0 ? (
            <section>
              <SectionHeader title="专辑" to="/albums" />
              <AlbumGrid albums={data.albums} />
            </section>
          ) : null}

          {data && data.playlists.length > 0 ? (
            <section>
              <SectionHeader title="我的歌单" subtitle="你的私人收藏与整理" to="/playlists" />
              <PlaylistGrid playlists={data.playlists} />
            </section>
          ) : null}

          {data && data.history.length > 0 ? (
            <section>
              <SectionHeader title="最近播放" to="/history" />
              <div className="card divide-y divide-ink-800/80 px-2 py-1">
                {data.history.map((h) => (
                  <div
                    key={h.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => {
                      const queue = data.history.map((x) => x.track)
                      const idx = queue.findIndex((t) => t.id === h.track.id)
                      usePlayer.getState().playQueue(queue, idx >= 0 ? idx : 0)
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        const queue = data.history.map((x) => x.track)
                        const idx = queue.findIndex((t) => t.id === h.track.id)
                        usePlayer.getState().playQueue(queue, idx >= 0 ? idx : 0)
                      }
                    }}
                    className="group flex w-full cursor-pointer items-center gap-3 rounded-xl px-2 py-2.5 text-left transition hover:bg-ink-800/70"
                  >
                    <img
                      src={coverUrl('track', h.track.id, 100)}
                      alt=""
                      loading="lazy"
                      className="h-10 w-10 flex-none rounded-lg bg-ink-800 object-cover"
                      onError={(e) => {
                        ;(e.currentTarget as HTMLImageElement).style.visibility = 'hidden'
                      }}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium text-cream group-hover:text-amber-200">{h.track.title}</div>
                      <div className="mt-0.5 truncate text-xs text-mute">
                        <ArtistLinks track={h.track} />
                      </div>
                    </div>
                    <div className="hidden flex-none items-center gap-1 text-xs text-mute sm:flex">
                      <History size={13} />
                      {relativeTime(h.played_at)}
                    </div>
                    <Play size={14} className="flex-none text-amber-400 opacity-0 transition group-hover:opacity-100" fill="currentColor" />
                  </div>
                ))}
              </div>
            </section>
          ) : (
            <section>
              <SectionHeader title="最近播放" to="/history" />
              <EmptyState icon={<History size={28} />} title="还没有播放记录" description="播放任意歌曲后，这里会显示你最近听过的内容，并记住播放进度。" />
            </section>
          )}

          {data && data.stats.playlists === 0 ? (
            <section>
              <SectionHeader title="我的歌单" to="/playlists" />
              <EmptyState
                icon={<Heart size={28} />}
                title="创建你的第一个歌单"
                description="在歌曲列表里点击「添加到歌单」按钮，或前往歌单页面新建歌单，把喜欢的歌曲整理到一起。"
                action={
                  <Link to="/playlists" className="btn-secondary">
                    去创建歌单
                  </Link>
                }
              />
            </section>
          ) : null}
        </>
      )}
    </div>
  )
}
