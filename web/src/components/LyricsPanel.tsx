import { useEffect, useMemo, useRef } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ScrollText, X } from 'lucide-react'
import { get } from '../lib/api'
import type { LyricsResponse } from '../lib/types'
import { activeLyricIndex, parseLyrics } from '../lib/lyrics'
import { usePlayer } from '../stores/player'
import { useUI } from '../stores/ui'
import { ArtistLinks } from './ArtistLinks'
import { Cover, PageLoader } from './ui'

export function LyricsPanel() {
  const open = useUI((s) => s.lyricsOpen)
  const setOpen = useUI((s) => s.setLyricsOpen)
  const current = usePlayer((s) => s.current)
  const currentTime = usePlayer((s) => s.currentTime)
  const trackId = current?.id ?? ''

  const lyrics = useQuery({
    queryKey: ['lyrics', trackId],
    queryFn: () => get<LyricsResponse>(`/tracks/${encodeURIComponent(trackId)}/lyrics`),
    enabled: open && Boolean(trackId),
    staleTime: 5 * 60_000,
    retry: false,
  })

  const parsed = useMemo(() => parseLyrics(lyrics.data?.lyrics ?? ''), [lyrics.data?.lyrics])
  const active = parsed.synced ? activeLyricIndex(parsed.lines, currentTime) : -1
  const activeRef = useRef<HTMLButtonElement | null>(null)

  useEffect(() => {
    if (!open || active < 0) return
    activeRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [active, open])

  if (!open) return null

  return (
    <aside className="fixed inset-y-0 right-0 z-30 flex w-full flex-col border-l border-ink-700/80 bg-ink-900/95 shadow-2xl backdrop-blur-xl md:w-[420px]">
      <div className="flex h-14 flex-none items-center justify-between border-b border-ink-700/60 px-5 md:h-16">
        <div className="flex items-center gap-2 text-sm font-semibold text-cream">
          <ScrollText size={17} className="text-amber-400" />
          歌词
        </div>
        <button type="button" className="icon-btn -mr-2" onClick={() => setOpen(false)} aria-label="关闭歌词">
          <X size={18} />
        </button>
      </div>

      {current ? (
        <div className="flex flex-none items-center gap-3 border-b border-ink-700/60 px-5 py-4">
          <Cover kind="track" id={current.id} label={current.album_title} size={100} className="h-12 w-12 flex-none" rounded="rounded-lg" />
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold text-cream">{current.title}</div>
            <div className="mt-0.5 truncate text-xs text-mute">
              <ArtistLinks track={current} /> · {current.album_title}
            </div>
          </div>
        </div>
      ) : null}

      <div className="flex-1 overflow-y-auto px-6 pb-40 pt-8 text-center">
        {!current ? (
          <div className="py-16 text-sm text-mute">播放歌曲后在这里查看歌词</div>
        ) : lyrics.isLoading ? (
          <PageLoader label="正在加载歌词…" />
        ) : lyrics.isError ? (
          <div className="py-16 text-sm text-mute">歌词加载失败，请稍后重试</div>
        ) : parsed.lines.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-16 text-mute">
            <ScrollText size={28} className="text-ink-500" />
            <span className="text-sm">暂无歌词</span>
            <span className="text-xs text-mute/70">可将同名 .lrc 文件放在音频旁边后重新扫描</span>
          </div>
        ) : parsed.synced ? (
          <div className="space-y-1.5">
            {parsed.lines.map((line, i) => (
              <button
                type="button"
                key={i}
                ref={i === active ? activeRef : null}
                onClick={() => {
                  if (line.time !== null) usePlayer.getState().seek(line.time)
                }}
                className={`mx-auto block max-w-sm rounded-lg px-3 py-1.5 text-[15px] leading-relaxed transition-all duration-300 hover:text-amber-200 ${
                  i === active ? 'scale-[1.04] font-semibold text-amber-300' : i < active ? 'text-mute/60' : 'text-sand/85'
                }`}
              >
                {line.text || '♪'}
              </button>
            ))}
          </div>
        ) : (
          <div className="space-y-1.5">
            {parsed.lines.map((line, i) => (
              <p key={i} className="text-[15px] leading-relaxed text-sand/90">
                {line.text || '\u00a0'}
              </p>
            ))}
          </div>
        )}
      </div>
    </aside>
  )
}
