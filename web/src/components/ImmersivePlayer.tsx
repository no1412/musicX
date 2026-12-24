import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import {
  Heart,
  Info,
  ListMusic,
  ListPlus,
  Loader2,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  X,
} from 'lucide-react'
import { del, errorMessage, put } from '../lib/api'
import { coverUrl, formatTime } from '../lib/format'
import { invalidateLibrary } from '../lib/invalidate'
import { useLyrics } from '../hooks/useLyrics'
import { usePlayer } from '../stores/player'
import { useUI } from '../stores/ui'
import { ArtistLinks } from './ArtistLinks'
import { LyricsView } from './LyricsView'
import { SeekBar } from './SeekBar'
import { Cover } from './ui'

const AUTO_HIDE_MS = 3000

/** Fullscreen immersive now-playing view with cover, controls and synced lyrics. */
export function ImmersivePlayer() {
  const qc = useQueryClient()
  const toast = useUI((s) => s.toast)
  const open = useUI((s) => s.immersiveOpen)
  const setOpen = useUI((s) => s.setImmersiveOpen)
  const openPicker = useUI((s) => s.openPicker)

  const current = usePlayer((s) => s.current)
  const playing = usePlayer((s) => s.playing)
  const loading = usePlayer((s) => s.loading)
  const currentTime = usePlayer((s) => s.currentTime)
  const duration = usePlayer((s) => s.duration)
  const shuffle = usePlayer((s) => s.shuffle)
  const repeat = usePlayer((s) => s.repeat)

  const { parsed, isLoading: lyricsLoading, isError: lyricsError } = useLyrics(current?.id, open && Boolean(current))

  const rootRef = useRef<HTMLDivElement>(null)
  const hideTimer = useRef<number | null>(null)
  const [controlsVisible, setControlsVisible] = useState(true)
  const [fullscreen, setFullscreen] = useState(false)

  const holdControls = useCallback(() => {
    setControlsVisible(true)
    if (hideTimer.current) window.clearTimeout(hideTimer.current)
    hideTimer.current = null
  }, [])

  const scheduleHide = useCallback(() => {
    if (hideTimer.current) window.clearTimeout(hideTimer.current)
    hideTimer.current = window.setTimeout(() => {
      hideTimer.current = null
      setControlsVisible(false)
    }, AUTO_HIDE_MS)
  }, [])

  const close = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {})
    setOpen(false)
  }, [setOpen])

  // Close the immersive view if playback is stopped/cleared.
  useEffect(() => {
    if (open && !current) setOpen(false)
  }, [open, current, setOpen])

  // Lock page scroll and support keyboard dismissal.
  useEffect(() => {
    if (!open) return
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.fullscreenElement && !useUI.getState().pickerTrack) close()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = prevOverflow
      window.removeEventListener('keydown', onKey)
      if (document.fullscreenElement && document.fullscreenElement === rootRef.current) {
        void document.exitFullscreen().catch(() => {})
      }
    }
  }, [open, close])

  // Track browser fullscreen state.
  useEffect(() => {
    const onChange = () => setFullscreen(Boolean(document.fullscreenElement))
    document.addEventListener('fullscreenchange', onChange)
    return () => document.removeEventListener('fullscreenchange', onChange)
  }, [])

  // Corner buttons stay visible while the pointer is near the top edge and
  // fade out a few seconds after it leaves that area.
  useEffect(() => {
    if (!open) return
    setControlsVisible(true)
    scheduleHide()
    const onMouseMove = (e: MouseEvent) => {
      if (e.clientY <= 120) {
        holdControls()
      } else {
        // Re-show controls/cursor on any pointer movement, then restart the
        // auto-hide countdown so the controls stay visible while moving.
        setControlsVisible(true)
        scheduleHide()
      }
    }
    const onTouch = () => {
      setControlsVisible(true)
      scheduleHide()
    }
    window.addEventListener('mousemove', onMouseMove)
    window.addEventListener('touchstart', onTouch)
    return () => {
      window.removeEventListener('mousemove', onMouseMove)
      window.removeEventListener('touchstart', onTouch)
      if (hideTimer.current) window.clearTimeout(hideTimer.current)
      hideTimer.current = null
    }
  }, [open, holdControls, scheduleHide])

  const favorite = useMutation({
    mutationFn: (next: boolean) => {
      if (!current) return Promise.resolve()
      const id = encodeURIComponent(current.id)
      return next ? put<void>(`/tracks/${id}/favorite`) : del<void>(`/tracks/${id}/favorite`)
    },
    onSuccess: (_data, next) => {
      const cur = usePlayer.getState().current
      if (!cur) return
      const updated = { ...cur, is_favorite: next }
      usePlayer.getState().replaceTrack(updated)
      qc.setQueryData(['track', cur.id], updated)
      toast(next ? '已添加到我的收藏' : '已取消收藏', 'success')
      void invalidateLibrary(qc)
    },
    onError: (err) => toast(errorMessage(err), 'error'),
  })

  if (!open || !current) return null

  const repeatTitle = repeat === 'off' ? '不循环' : repeat === 'all' ? '列表循环' : '单曲循环'
  const cornerButtonClass = `fixed top-5 z-20 flex h-11 items-center justify-center rounded-full border border-ink-600/80 bg-ink-900/80 text-cream shadow-lg backdrop-blur-md transition-opacity duration-500 hover:bg-ink-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
    controlsVisible ? 'opacity-100' : 'pointer-events-none opacity-0'
  }`

  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen()
      } else if (rootRef.current?.requestFullscreen) {
        await rootRef.current.requestFullscreen()
      } else {
        toast('当前浏览器不支持全屏模式', 'error')
      }
    } catch {
      toast('无法切换全屏模式', 'error')
    }
  }

  const addToQueue = () => {
    usePlayer.getState().enqueue([current])
    toast('已加入播放队列', 'success')
  }

  return (
    <div
      ref={rootRef}
      className={`fixed inset-0 z-[90] flex flex-col overflow-hidden bg-ink-950 text-cream ${controlsVisible ? '' : 'cursor-none'}`}
      role="dialog"
      aria-modal="true"
      aria-label="沉浸播放"
    >
      {/* Ambient backdrop derived from the current cover */}
      <img
        src={coverUrl('track', current.id, 300)}
        alt=""
        aria-hidden
        className="pointer-events-none absolute inset-0 h-full w-full scale-110 object-cover opacity-25 blur-3xl"
        onError={(e) => {
          e.currentTarget.style.display = 'none'
        }}
      />
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-ink-950/65 via-ink-950/80 to-ink-950/95" />
      <div className="pointer-events-none absolute -left-32 top-1/4 h-96 w-96 rounded-full bg-amber-500/10 blur-3xl" />
      <div className="pointer-events-none absolute -right-24 bottom-0 h-96 w-96 rounded-full bg-orange-500/10 blur-3xl" />

      {/* Fullscreen toggle (top-left) — auto hides with pointer inactivity */}
      <button
        type="button"
        className={`${cornerButtonClass} left-5 w-11`}
        onClick={() => void toggleFullscreen()}
        onMouseEnter={holdControls}
        onMouseLeave={scheduleHide}
        aria-label={fullscreen ? '退出页面全屏' : '进入页面全屏'}
        title={fullscreen ? '退出全屏' : '全屏显示'}
      >
        {fullscreen ? <Minimize2 size={20} /> : <Maximize2 size={20} />}
      </button>

      {/* Exit (top-right) — auto hides with pointer inactivity */}
      <button
        type="button"
        className={`${cornerButtonClass} right-5 gap-2 px-4`}
        onClick={close}
        onMouseEnter={holdControls}
        onMouseLeave={scheduleHide}
        aria-label="退出沉浸播放"
        title="退出全屏播放页面"
      >
        <X size={20} />
        <span className="hidden text-sm font-medium sm:inline">退出</span>
      </button>

      <div className="relative z-10 flex min-h-0 flex-1 flex-col overflow-y-auto lg:flex-row lg:overflow-hidden">
        {/* Left: cover, track info, progress and controls */}
        <section className="flex w-full flex-none flex-col items-center px-6 pb-8 pt-16 lg:w-[44%] lg:max-w-[580px] lg:justify-center lg:px-12 lg:py-16">
          <div className="relative mb-6 w-full max-w-[280px] sm:max-w-[330px] lg:max-w-[380px]">
            <div className="overflow-hidden rounded-3xl shadow-2xl ring-1 ring-ink-700/60">
              <Cover
                kind="track"
                id={current.id}
                label={current.album_title}
                size={600}
                className="aspect-square h-auto w-full"
                rounded="rounded-3xl"
              />
            </div>
          </div>

          <div className="w-full max-w-[440px] text-center">
            <Link
              to={`/songs/${encodeURIComponent(current.id)}`}
              onClick={close}
              className="block truncate text-2xl font-extrabold tracking-tight text-cream transition hover:text-amber-300 sm:text-3xl"
              title={current.title}
            >
              {current.title}
            </Link>
            <div className="mt-2 truncate text-sm text-sand/85 sm:text-base">
              <ArtistLinks track={current} onNavigate={close} />
            </div>
            <Link
              to={`/albums/${encodeURIComponent(current.album_id)}`}
              onClick={close}
              className="mt-1 inline-block max-w-full truncate text-xs text-mute transition hover:text-amber-300 sm:text-sm"
            >
              {current.album_title}
            </Link>

            {/* Progress */}
            <div className="mt-7">
              <SeekBar
                value={currentTime}
                max={duration}
                onSeek={(v) => usePlayer.getState().seek(v)}
                label="播放进度"
                className="w-full"
              />
              <div className="mt-1.5 flex items-center justify-between text-xs tabular-nums text-mute">
                <span>{formatTime(currentTime)}</span>
                <span>{formatTime(duration)}</span>
              </div>
            </div>

            {/* Transport controls */}
            <div className="mt-5 flex items-center justify-center gap-3 sm:gap-5">
              <button
                type="button"
                className={`icon-btn h-11 w-11 ${shuffle ? '!text-amber-400' : ''}`}
                onClick={() => usePlayer.getState().toggleShuffle()}
                aria-label="随机播放"
                aria-pressed={shuffle}
                title="随机播放"
              >
                <Shuffle size={18} />
              </button>
              <button
                type="button"
                className="icon-btn h-11 w-11"
                onClick={() => usePlayer.getState().prev()}
                aria-label="上一首"
                title="上一首"
              >
                <SkipBack size={24} fill="currentColor" />
              </button>
              <button
                type="button"
                onClick={() => usePlayer.getState().toggle()}
                className="flex h-16 w-16 items-center justify-center rounded-full bg-gradient-to-br from-amber-300 to-orange-500 text-on-accent shadow-glow transition hover:scale-105 active:scale-95"
                aria-label={playing ? '暂停' : '播放'}
              >
                {loading && !playing ? (
                  <Loader2 size={26} className="animate-spin" />
                ) : playing ? (
                  <Pause size={26} fill="currentColor" />
                ) : (
                  <Play size={26} fill="currentColor" className="ml-0.5" />
                )}
              </button>
              <button
                type="button"
                className="icon-btn h-11 w-11"
                onClick={() => usePlayer.getState().next()}
                aria-label="下一首"
                title="下一首"
              >
                <SkipForward size={24} fill="currentColor" />
              </button>
              <button
                type="button"
                className={`icon-btn h-11 w-11 ${repeat !== 'off' ? '!text-amber-400' : ''}`}
                onClick={() => usePlayer.getState().cycleRepeat()}
                aria-label="循环模式"
                title={repeatTitle}
              >
                {repeat === 'one' ? <Repeat1 size={18} /> : <Repeat size={18} />}
              </button>
            </div>

            {/* Basic actions */}
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                className="btn-ghost bg-ink-800/60 text-sand hover:bg-ink-700 hover:text-cream"
                disabled={favorite.isPending}
                onClick={() => favorite.mutate(!current.is_favorite)}
              >
                <Heart size={16} className={current.is_favorite ? 'fill-amber-400 text-amber-400' : ''} />
                {current.is_favorite ? '已收藏' : '收藏'}
              </button>
              <button
                type="button"
                className="btn-ghost bg-ink-800/60 text-sand hover:bg-ink-700 hover:text-cream"
                onClick={() => openPicker(current)}
              >
                <ListMusic size={16} />
                添加到歌单
              </button>
              <button
                type="button"
                className="btn-ghost bg-ink-800/60 text-sand hover:bg-ink-700 hover:text-cream"
                onClick={addToQueue}
              >
                <ListPlus size={16} />
                加入队列
              </button>
              <Link
                to={`/songs/${encodeURIComponent(current.id)}`}
                onClick={close}
                className="btn-ghost bg-ink-800/60 text-sand hover:bg-ink-700 hover:text-cream"
              >
                <Info size={16} />
                歌曲详情
              </Link>
            </div>
          </div>
        </section>

        {/* Right: lyrics */}
        <section className="relative flex min-h-[50vh] flex-1 flex-col border-t border-ink-700/60 lg:min-h-0 lg:border-l lg:border-t-0">
          <LyricsView
            parsed={parsed}
            loading={lyricsLoading}
            error={lyricsError}
            currentTime={currentTime}
            onSeek={(t) => usePlayer.getState().seek(t)}
            variant="immersive"
            className="max-lg:overflow-visible max-lg:py-8"
          />
        </section>
      </div>
    </div>
  )
}
