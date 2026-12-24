import { useRef } from 'react'
import { Crosshair, ListMusic, Trash2, X } from 'lucide-react'
import { formatTime } from '../lib/format'
import { usePlayer } from '../stores/player'
import { useUI } from '../stores/ui'
import { ArtistLinks } from './ArtistLinks'
import { Cover, Spinner } from './ui'

export function QueuePanel() {
  const open = useUI((s) => s.queueOpen)
  const setOpen = useUI((s) => s.setQueueOpen)
  const queue = usePlayer((s) => s.queue)
  const index = usePlayer((s) => s.index)
  const playing = usePlayer((s) => s.playing)
  const lazyTotal = usePlayer((s) => s.lazyTotal)
  const lazyLoading = usePlayer((s) => s.lazyLoading)
  const scrollRef = useRef<HTMLDivElement>(null)
  const rowRefs = useRef<Record<number, HTMLDivElement | null>>({})
  const hasMore = lazyTotal !== null && queue.length < lazyTotal
  const currentTrack = index >= 0 ? queue[index] : undefined

  if (!open) return null

  const scrollToCurrent = () => {
    const row = rowRefs.current[index]
    if (row) row.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }

  const handleScroll = () => {
    const el = scrollRef.current
    if (!el || !hasMore || lazyLoading) return
    if (el.scrollHeight - el.scrollTop - el.clientHeight <= 120) {
      void usePlayer.getState().loadQueueMore()
    }
  }

  return (
    <aside className="fixed inset-y-0 right-0 z-30 flex w-full flex-col border-l border-ink-700/80 bg-ink-900/95 shadow-2xl backdrop-blur-xl md:w-[400px]">
      <div className="flex h-14 flex-none items-center justify-between border-b border-ink-700/60 px-5 md:h-16">
        <div className="flex items-center gap-2 text-sm font-semibold text-cream">
          <ListMusic size={17} className="text-amber-400" />
          播放队列
          <span className="text-xs font-normal text-mute">
            {queue.length}
            {lazyTotal !== null && lazyTotal > queue.length ? ` / ${lazyTotal}` : ''} 首
          </span>
        </div>
        <div className="flex items-center gap-1">
          {queue.length > 0 ? (
            <button
              type="button"
              className="icon-btn h-8 w-8 hover:!bg-rose-500/15 hover:!text-rose-300"
              onClick={() => usePlayer.getState().clearQueue()}
              aria-label="清空播放队列"
              title="清空播放队列"
            >
              <Trash2 size={15} />
            </button>
          ) : null}
          <button type="button" className="icon-btn -mr-2 h-8 w-8" onClick={() => setOpen(false)} aria-label="关闭播放队列">
            <X size={18} />
          </button>
        </div>
      </div>

      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="flex-1 touch-pan-y overflow-y-auto overscroll-contain px-2 pb-40 pt-2"
      >
        {queue.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-20 text-mute">
            <ListMusic size={28} className="text-ink-500" />
            <span className="text-sm">播放队列是空的</span>
          </div>
        ) : (
          <div className="space-y-0.5">
            {queue.map((track, i) => {
              const isCurrent = i === index
              return (
                <div
                  key={`${track.id}-${i}`}
                  ref={(el) => {
                    if (el) rowRefs.current[i] = el
                    else delete rowRefs.current[i]
                  }}
                  className={`group flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2 transition ${
                    isCurrent ? 'bg-row-hover' : 'hover:bg-row-hover'
                  }`}
                  onClick={() => usePlayer.getState().playAt(i)}
                >
                  <div className="flex h-9 w-5 flex-none items-center justify-center text-xs tabular-nums text-mute">
                    {isCurrent && playing ? (
                      <span className="flex h-3.5 items-end gap-[2px]" aria-label="正在播放">
                        <span className="eq-bar h-full w-[2.5px] rounded-full bg-amber-400" />
                        <span className="eq-bar h-full w-[2.5px] rounded-full bg-amber-400" style={{ animationDelay: '160ms' }} />
                        <span className="eq-bar h-full w-[2.5px] rounded-full bg-amber-400" style={{ animationDelay: '320ms' }} />
                      </span>
                    ) : (
                      i + 1
                    )}
                  </div>
                  <Cover kind="track" id={track.id} label={track.album_title} size={100} className="h-10 w-10 flex-none" rounded="rounded-lg" />
                  <div className="min-w-0 flex-1">
                    <div className={`truncate text-sm font-medium ${isCurrent ? 'text-amber-300' : 'text-cream group-hover:text-amber-200'}`}>{track.title}</div>
                    <div className="mt-0.5 truncate text-xs text-mute">
                      <ArtistLinks track={track} onNavigate={() => setOpen(false)} />
                    </div>
                  </div>
                  <span className="flex-none text-xs tabular-nums text-mute">{formatTime(track.duration_ms / 1000)}</span>
                  <button
                    type="button"
                    className="icon-btn h-8 w-8 flex-none opacity-0 transition group-hover:opacity-100 hover:!bg-rose-500/15 hover:!text-rose-300 max-md:opacity-100"
                    onClick={(e) => {
                      e.stopPropagation()
                      usePlayer.getState().removeFromQueue(i)
                    }}
                    aria-label="从队列移除"
                    title="从队列移除"
                  >
                    <X size={15} />
                  </button>
                </div>
              )
            })}
            {lazyTotal !== null ? (
              <div className="flex items-center justify-center gap-2 px-3 py-5 text-center text-xs leading-relaxed text-mute">
                {lazyLoading ? <Spinner className="h-4 w-4 flex-none text-amber-400" /> : null}
                <span>
                  {queue.length < lazyTotal ? '滑动到队列底部时自动加载更多' : '已加载全部歌曲'}
                </span>
              </div>
            ) : null}
          </div>
        )}
      </div>
      {currentTrack ? (
        <button
          type="button"
          onClick={scrollToCurrent}
          className="absolute bottom-24 right-4 z-10 inline-flex items-center gap-1.5 rounded-full border border-amber-500/40 bg-ink-850/95 px-3.5 py-2 text-xs font-medium text-amber-200 shadow-xl backdrop-blur transition hover:border-amber-400 hover:bg-ink-800 md:bottom-28"
          aria-label="定位当前播放歌曲"
          title="定位当前播放歌曲"
        >
          <Crosshair size={14} />
          定位当前播放
        </button>
      ) : null}
    </aside>
  )
}
