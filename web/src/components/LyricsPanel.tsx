import { Link } from 'react-router-dom'
import { ScrollText, X } from 'lucide-react'
import { useLyrics } from '../hooks/useLyrics'
import { usePlayer } from '../stores/player'
import { useUI } from '../stores/ui'
import { ArtistLinks } from './ArtistLinks'
import { LyricsView } from './LyricsView'
import { Cover } from './ui'

export function LyricsPanel() {
  const open = useUI((s) => s.lyricsOpen)
  const setOpen = useUI((s) => s.setLyricsOpen)
  const current = usePlayer((s) => s.current)
  const currentTime = usePlayer((s) => s.currentTime)
  const trackId = current?.id ?? ''
  const { parsed, isLoading, isError } = useLyrics(trackId, open && Boolean(trackId))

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
          <Link
            to={`/songs/${encodeURIComponent(current.id)}`}
            onClick={() => setOpen(false)}
            className="flex-none overflow-hidden rounded-lg"
            aria-label={`查看歌曲 ${current.title}`}
          >
            <Cover kind="track" id={current.id} label={current.album_title} size={100} className="h-12 w-12 flex-none" rounded="rounded-lg" />
          </Link>
          <div className="min-w-0">
            <Link
              to={`/songs/${encodeURIComponent(current.id)}`}
              onClick={() => setOpen(false)}
              className="block truncate text-sm font-semibold text-cream transition hover:text-amber-300"
            >
              {current.title}
            </Link>
            <div className="mt-0.5 truncate text-xs text-mute">
              <ArtistLinks track={current} onNavigate={() => setOpen(false)} /> · {current.album_title}
            </div>
          </div>
        </div>
      ) : null}

      {current ? (
        <LyricsView
          parsed={parsed}
          loading={isLoading}
          error={isError}
          currentTime={currentTime}
          onSeek={(t) => usePlayer.getState().seek(t)}
          variant="panel"
        />
      ) : (
        <div className="flex-1 px-6 pb-40 pt-8 text-center">
          <div className="py-16 text-sm text-mute">播放歌曲后在这里查看歌词</div>
        </div>
      )}
    </aside>
  )
}
