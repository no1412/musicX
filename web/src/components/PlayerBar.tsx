import { Link } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import {
  AlertCircle,
  Heart,
  ListMusic,
  ListPlus,
  Loader2,
  Maximize2,
  Pause,
  Play,
  Repeat,
  Repeat1,
  ScrollText,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume1,
  Volume2,
  VolumeX,
} from 'lucide-react'
import { del, errorMessage, put } from '../lib/api'
import { formatTime } from '../lib/format'
import { invalidateLibrary } from '../lib/invalidate'
import { usePlayer } from '../stores/player'
import { useUI } from '../stores/ui'
import { ArtistLinks } from './ArtistLinks'
import { SeekBar } from './SeekBar'
import { Cover } from './ui'

export function PlayerBar() {
  const qc = useQueryClient()
  const toast = useUI((s) => s.toast)
  const lyricsOpen = useUI((s) => s.lyricsOpen)
  const setLyricsOpen = useUI((s) => s.setLyricsOpen)
  const queueOpen = useUI((s) => s.queueOpen)
  const setQueueOpen = useUI((s) => s.setQueueOpen)
  const setImmersiveOpen = useUI((s) => s.setImmersiveOpen)
  const openPicker = useUI((s) => s.openPicker)

  const current = usePlayer((s) => s.current)
  const playing = usePlayer((s) => s.playing)
  const loading = usePlayer((s) => s.loading)
  const currentTime = usePlayer((s) => s.currentTime)
  const duration = usePlayer((s) => s.duration)
  const volume = usePlayer((s) => s.volume)
  const muted = usePlayer((s) => s.muted)
  const repeat = usePlayer((s) => s.repeat)
  const shuffle = usePlayer((s) => s.shuffle)
  const sourceMode = usePlayer((s) => s.sourceMode)
  const bitrate = usePlayer((s) => s.bitrate)
  const error = usePlayer((s) => s.error)

  const favorite = useMutation({
    mutationFn: (next: boolean) => {
      if (!current) return Promise.resolve()
      const id = encodeURIComponent(current.id)
      return next ? put<void>(`/tracks/${id}/favorite`) : del<void>(`/tracks/${id}/favorite`)
    },
    onSuccess: (_d, next) => {
      const cur = usePlayer.getState().current
      if (!cur) return
      usePlayer.getState().replaceTrack({ ...cur, is_favorite: next })
      toast(next ? '已添加到我的收藏' : '已取消收藏', 'success')
      void invalidateLibrary(qc)
    },
    onError: (err) => toast(errorMessage(err), 'error'),
  })

  if (!current) return null

  const repeatTitle = repeat === 'off' ? '不循环' : repeat === 'all' ? '列表循环' : '单曲循环'

  return (
    <div className="safe-bottom fixed inset-x-0 bottom-0 z-40 border-t border-ink-700/80 bg-ink-850/95 shadow-bar backdrop-blur-xl">
      {error ? (
        <div className="flex items-center justify-center gap-2 bg-rose-500/15 px-3 py-1.5 text-xs text-rose-200">
          <AlertCircle size={13} className="flex-none" />
          <span className="truncate">{error}</span>
          <button className="ml-1 flex-none underline underline-offset-2 hover:text-rose-100" onClick={() => usePlayer.getState().toggle()}>
            重试
          </button>
        </div>
      ) : null}

      {/* Mobile progress bar */}
      <div className="px-3 pt-2 md:hidden">
        <SeekBar value={currentTime} max={duration} onSeek={(v) => usePlayer.getState().seek(v)} label="播放进度" />
      </div>

      <div className="mx-auto flex h-[64px] max-w-[1800px] items-center gap-2 px-3 md:h-[78px] md:gap-4 md:px-5">
        {/* Track info */}
        <div className="flex min-w-0 flex-1 items-center gap-2.5 md:w-64 md:flex-none md:gap-3 lg:w-72">
          <button
            type="button"
            onClick={() => setImmersiveOpen(true)}
            className="group relative flex-none cursor-pointer overflow-hidden rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
            aria-label="进入沉浸播放"
            title="沉浸播放"
          >
            <Cover kind="track" id={current.id} label={current.album_title} size={100} className="h-11 w-11 md:h-14 md:w-14" rounded="rounded-lg" />
            <span className="absolute inset-0 flex items-center justify-center rounded-lg bg-black/50 opacity-0 transition group-hover:opacity-100 group-focus-visible:opacity-100">
              <Maximize2 size={20} className="text-white drop-shadow-md" />
            </span>
          </button>
          <div className="min-w-0">
            <div className="flex min-w-0 items-center gap-1.5">
              <Link
                to={`/songs/${encodeURIComponent(current.id)}`}
                className="truncate text-sm font-semibold text-cream transition hover:text-amber-300 hover:underline underline-offset-2"
                title={current.title}
              >
                {current.title}
              </Link>
              {sourceMode === 'transcode' ? (
                <span className="chip hidden flex-none bg-amber-500/15 text-[10px] text-amber-300 sm:inline-flex">
                  转码 {bitrate === 0 ? '原始' : `${bitrate}k`}
                </span>
              ) : null}
            </div>
            <ArtistLinks track={current} className="mt-0.5 block truncate text-xs text-mute" />
          </div>
          <button
            type="button"
            className="icon-btn hidden h-8 w-8 flex-none sm:inline-flex"
            onClick={() => favorite.mutate(!current.is_favorite)}
            disabled={favorite.isPending}
            aria-label={current.is_favorite ? '取消收藏' : '收藏'}
            title={current.is_favorite ? '取消收藏' : '收藏'}
          >
            <Heart size={16} className={current.is_favorite ? 'fill-amber-400 text-amber-400' : ''} />
          </button>
          <button
            type="button"
            className="icon-btn hidden h-8 w-8 flex-none sm:inline-flex"
            onClick={() => openPicker(current)}
            aria-label="添加到歌单"
            title="添加到歌单"
          >
            <ListPlus size={16} />
          </button>
        </div>

        {/* Controls */}
        <div className="flex flex-none flex-col items-center gap-1 md:flex-1">
          <div className="flex items-center gap-0.5 md:gap-2">
            <button
              type="button"
              className={`icon-btn hidden h-9 w-9 md:inline-flex ${shuffle ? '!text-amber-400' : ''}`}
              onClick={() => usePlayer.getState().toggleShuffle()}
              aria-label="随机播放"
              aria-pressed={shuffle}
              title="随机播放"
            >
              <Shuffle size={16} />
            </button>
            <button type="button" className="icon-btn" onClick={() => usePlayer.getState().prev()} aria-label="上一首" title="上一首">
              <SkipBack size={19} fill="currentColor" />
            </button>
            <button
              type="button"
              onClick={() => usePlayer.getState().toggle()}
              className="flex h-11 w-11 items-center justify-center rounded-full bg-gradient-to-br from-amber-300 to-orange-500 text-on-accent shadow-glow transition hover:scale-105 active:scale-95 md:h-12 md:w-12"
              aria-label={playing ? '暂停' : '播放'}
            >
              {loading && !playing ? (
                <Loader2 size={20} className="animate-spin" />
              ) : playing ? (
                <Pause size={20} fill="currentColor" />
              ) : (
                <Play size={20} fill="currentColor" className="ml-0.5" />
              )}
            </button>
            <button type="button" className="icon-btn" onClick={() => usePlayer.getState().next()} aria-label="下一首" title="下一首">
              <SkipForward size={19} fill="currentColor" />
            </button>
            <button
              type="button"
              className={`icon-btn hidden h-9 w-9 md:inline-flex ${repeat !== 'off' ? '!text-amber-400' : ''}`}
              onClick={() => usePlayer.getState().cycleRepeat()}
              aria-label="循环模式"
              title={repeatTitle}
            >
              {repeat === 'one' ? <Repeat1 size={16} /> : <Repeat size={16} />}
            </button>
          </div>
          <div className="hidden w-full max-w-[560px] items-center gap-2.5 md:flex">
            <span className="w-10 flex-none text-right text-[11px] tabular-nums text-mute">{formatTime(currentTime)}</span>
            <div className="min-w-0 flex-1">
              <SeekBar value={currentTime} max={duration} onSeek={(v) => usePlayer.getState().seek(v)} label="播放进度" />
            </div>
            <span className="w-10 flex-none text-[11px] tabular-nums text-mute">{formatTime(duration)}</span>
          </div>
        </div>

        {/* Extras */}
        <div className="flex flex-none items-center justify-end gap-0.5 md:w-64 md:gap-1 lg:w-72">
          <label className="hidden items-center sm:flex" title="转码码率（仅对需要服务器转码的格式生效）">
            <span className="sr-only">转码码率</span>
            <select
              value={bitrate}
              onChange={(e) => usePlayer.getState().setBitrate(Number(e.target.value))}
              aria-label="转码码率"
              className="h-8 cursor-pointer rounded-full border border-ink-700 bg-ink-900/70 px-2.5 text-xs font-medium text-sand outline-none transition hover:border-ink-500 hover:text-cream focus:border-amber-500/70"
            >
              <option value={0}>原始</option>
              <option value={128}>128k</option>
              <option value={192}>192k</option>
              <option value={256}>256k</option>
              <option value={320}>320k</option>
            </select>
          </label>
          <button
            type="button"
            className={`icon-btn ${lyricsOpen ? '!bg-ink-700 !text-amber-300' : ''}`}
            onClick={() => setLyricsOpen(!lyricsOpen)}
            aria-label="歌词"
            aria-pressed={lyricsOpen}
            title="歌词"
          >
            <ScrollText size={18} />
          </button>
          <button
            type="button"
            className={`icon-btn ${queueOpen ? '!bg-ink-700 !text-amber-300' : ''}`}
            onClick={() => setQueueOpen(!queueOpen)}
            aria-label="播放队列"
            aria-pressed={queueOpen}
            title="播放队列"
          >
            <ListMusic size={18} />
          </button>
          <div className="ml-1 hidden items-center gap-1.5 lg:flex">
            <button type="button" className="icon-btn h-8 w-8" onClick={() => usePlayer.getState().toggleMute()} aria-label={muted ? '取消静音' : '静音'}>
              {muted || volume === 0 ? <VolumeX size={17} /> : volume < 0.5 ? <Volume1 size={17} /> : <Volume2 size={17} />}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={muted ? 0 : volume}
              onChange={(e) => usePlayer.getState().setVolume(Number(e.target.value))}
              className="h-1.5 w-24 cursor-pointer"
              aria-label="音量"
            />
          </div>
        </div>
      </div>
    </div>
  )
}
