import { useEffect, useRef } from 'react'
import { ScrollText } from 'lucide-react'
import { activeLyricIndex, type ParsedLyrics } from '../lib/lyrics'
import { Spinner } from './ui'

interface LyricsViewProps {
  parsed: ParsedLyrics
  loading?: boolean
  error?: boolean
  /** Playback position in seconds, or null when this is not the active player track. */
  currentTime: number | null
  onSeek?: (time: number) => void
  variant?: 'panel' | 'page' | 'immersive'
  /** Font size used for lyric lines in the page variant. */
  fontSize?: 'sm' | 'md' | 'lg'
  emptyHint?: string
  className?: string
}

const LAYOUT: Record<NonNullable<LyricsViewProps['variant']>, string> = {
  panel: 'flex-1 overflow-y-auto px-6 pb-40 pt-8',
  page: 'py-1',
  immersive: 'flex-1 overflow-y-auto px-4 py-16 sm:px-8',
}

/** Shared lyrics renderer with synced highlighting, click-to-seek and auto scroll. */
export function LyricsView({
  parsed,
  loading = false,
  error = false,
  currentTime,
  onSeek,
  variant = 'panel',
  fontSize = 'md',
  emptyHint = '可将同名 .lrc 文件放在音频旁边后重新扫描',
  className = '',
}: LyricsViewProps) {
  const active = parsed.synced && currentTime !== null ? activeLyricIndex(parsed.lines, currentTime) : -1
  const scrollerRef = useRef<HTMLDivElement>(null)
  const activeRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    const container = scrollerRef.current
    const el = activeRef.current
    if (!container || !el || active < 0) return
    const target = el.offsetTop - container.clientHeight / 2 + el.clientHeight / 2
    container.scrollTo({ top: Math.max(0, target), behavior: 'smooth' })
  }, [active])

  const centered = variant !== 'immersive'
  const pageSize =
    fontSize === 'sm' ? 'text-[13px] leading-6' : fontSize === 'lg' ? 'text-[17px] leading-8' : 'text-[15px] leading-7'
  const lineBase =
    variant === 'immersive'
      ? 'mx-auto block max-w-2xl rounded-2xl px-5 py-2.5 text-center text-xl leading-relaxed transition-all duration-300 sm:text-2xl'
      : variant === 'page'
        ? `mx-auto block max-w-2xl rounded-lg px-3 ${fontSize === 'sm' ? 'py-1' : 'py-1.5'} text-center ${pageSize} transition-all duration-300`
        : 'mx-auto block max-w-sm rounded-lg px-3 py-1.5 text-center text-[15px] leading-relaxed transition-all duration-300'

  const seekable = Boolean(onSeek) && currentTime !== null

  return (
    <div ref={scrollerRef} className={`relative ${LAYOUT[variant]} ${className}`}>
      {loading ? (
        <div className="flex flex-col items-center justify-center gap-3 py-16 text-mute">
          <Spinner className="h-6 w-6 text-amber-400" />
          <span className="text-sm">正在加载歌词…</span>
        </div>
      ) : error ? (
        <div className={`${centered ? 'text-center' : ''} py-16 text-sm text-mute`}>歌词加载失败，请稍后重试</div>
      ) : parsed.lines.length === 0 ? (
        <div className={`flex flex-col items-center gap-2 py-16 text-mute ${centered ? 'text-center' : ''}`}>
          <ScrollText size={variant === 'immersive' ? 36 : 28} className="text-ink-500" />
          <span className={variant === 'immersive' ? 'text-base' : 'text-sm'}>暂无歌词</span>
          <span className="max-w-sm text-center text-xs text-mute/70">{emptyHint}</span>
        </div>
      ) : parsed.synced ? (
        <div className="space-y-1.5">
          {parsed.lines.map((line, i) => {
            const isActive = i === active
            const canSeek = seekable && line.time !== null
            const tone = isActive
              ? variant === 'immersive'
                ? 'scale-[1.03] font-bold text-amber-300 drop-shadow-[0_0_18px_rgb(var(--c-amber-400)/0.25)]'
                : 'scale-[1.04] font-semibold text-amber-300'
              : variant === 'immersive'
                ? 'text-sand/55'
                : i < active
                  ? 'text-mute/60'
                  : 'text-sand/85'
            return (
              <button
                type="button"
                key={i}
                ref={isActive ? activeRef : null}
                disabled={!canSeek}
                onClick={() => {
                  if (line.time !== null) onSeek?.(line.time)
                }}
                className={`${lineBase} ${tone} ${
                  canSeek ? 'cursor-pointer hover:text-amber-200' : 'cursor-default'
                } disabled:pointer-events-none`}
              >
                {line.text || '♪'}
              </button>
            )
          })}
        </div>
      ) : (
        <div className="space-y-1.5">
          {parsed.lines.map((line, i) => (
            <p
              key={i}
              className={
                variant === 'immersive'
                  ? 'mx-auto max-w-2xl text-center text-lg leading-relaxed text-sand/85 sm:text-xl'
                  : `text-center ${variant === 'page' ? pageSize : 'text-[15px] leading-relaxed'} text-sand/90`
              }
            >
              {line.text || '\u00a0'}
            </p>
          ))}
        </div>
      )}
    </div>
  )
}
