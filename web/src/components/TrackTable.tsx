import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { ArrowDown, ArrowUp, Download, Heart, ListPlus, Pause, Play, SkipForward, X } from 'lucide-react'
import type { Track } from '../lib/types'
import { del, errorMessage, put } from '../lib/api'
import { downloadUrl, formatTime } from '../lib/format'
import { invalidateLibrary, invalidatePlaylists } from '../lib/invalidate'
import { usePlayer, type QueueListSource } from '../stores/player'
import { useUI } from '../stores/ui'
import { ArtistLinks } from './ArtistLinks'
import { Cover } from './ui'

const COLS_DEFAULT =
  'grid-cols-[28px_minmax(0,1fr)_auto] lg:grid-cols-[28px_minmax(0,2fr)_minmax(0,1.2fr)_52px_104px]'
const COLS_PLAYLIST =
  'grid-cols-[28px_minmax(0,1fr)_auto] lg:grid-cols-[28px_minmax(0,2fr)_minmax(0,1fr)_52px_136px]'

interface TrackTableProps {
  tracks: Track[]
  /** Queue used when a row is played; defaults to `tracks`. */
  queueContext?: Track[]
  /** Optional paginated source so playing from this table lazily loads more pages into the queue. */
  queueSource?: QueueListSource
  showIndex?: boolean
  showAlbum?: boolean
  /** When set, rows get reorder/remove controls that edit this playlist. */
  playlistId?: string
  onChanged?: () => void
}

interface RowProps {
  track: Track
  index: number
  showIndex: boolean
  showAlbum: boolean
  inPlaylist: boolean
  isFirst: boolean
  isLast: boolean
  busy: boolean
  onPlay: (track: Track) => void
  onMove: (index: number, dir: -1 | 1) => void
  onRemove: (track: Track) => void
}

function Equalizer() {
  return (
    <span className="flex h-4 items-end gap-[3px]" aria-label="正在播放">
      <span className="eq-bar h-full w-[3px] rounded-full bg-amber-400" style={{ animationDelay: '0ms' }} />
      <span className="eq-bar h-full w-[3px] rounded-full bg-amber-400" style={{ animationDelay: '180ms' }} />
      <span className="eq-bar h-full w-[3px] rounded-full bg-amber-400" style={{ animationDelay: '360ms' }} />
    </span>
  )
}

function TrackRow({ track, index, showIndex, showAlbum, inPlaylist, isFirst, isLast, busy, onPlay, onMove, onRemove }: RowProps) {
  const qc = useQueryClient()
  const toast = useUI((s) => s.toast)
  const openPicker = useUI((s) => s.openPicker)
  const currentId = usePlayer((s) => s.current?.id)
  const isPlaying = usePlayer((s) => s.playing)
  const isCurrent = currentId === track.id

  const favorite = useMutation({
    mutationFn: (next: boolean) =>
      next
        ? put<void>(`/tracks/${encodeURIComponent(track.id)}/favorite`)
        : del<void>(`/tracks/${encodeURIComponent(track.id)}/favorite`),
    onSuccess: (_data, next) => {
      usePlayer.getState().replaceTrack({ ...track, is_favorite: next })
      toast(next ? '已添加到我的收藏' : '已取消收藏', 'success')
      void invalidateLibrary(qc)
    },
    onError: (err) => toast(errorMessage(err), 'error'),
  })

  const stop = (e: React.MouseEvent) => e.stopPropagation()

  return (
    <div
      className={`group grid items-center gap-1.5 rounded-lg px-1.5 py-1 transition md:gap-2 md:px-2 ${
        inPlaylist ? COLS_PLAYLIST : COLS_DEFAULT
      } ${isCurrent ? 'bg-row-hover' : 'hover:bg-row-hover'}`}
    >
      <button
        type="button"
        className="flex h-7 w-8 cursor-pointer items-center justify-center rounded-md transition hover:bg-ink-700/70"
        aria-label={isCurrent && isPlaying ? `暂停 ${track.title}` : `播放 ${track.title}`}
        title={isCurrent && isPlaying ? '暂停' : '播放'}
        onClick={() => onPlay(track)}
      >
        {isCurrent && isPlaying ? (
          <>
            <span className="group-hover:hidden">
              <Equalizer />
            </span>
            <Pause size={13} className="hidden text-amber-300 group-hover:block" fill="currentColor" />
          </>
        ) : (
          <>
            <span
              className={`flex items-center justify-center text-[13px] tabular-nums group-hover:hidden ${
                isCurrent ? 'text-amber-400' : 'text-mute'
              }`}
            >
              {isCurrent ? (
                <Play size={13} fill="currentColor" />
              ) : showIndex ? (
                index + 1
              ) : (
                <Play size={12} className="opacity-0" />
              )}
            </span>
            <Play size={13} className="hidden text-amber-300 group-hover:block" fill="currentColor" />
          </>
        )}
      </button>

      <div className="flex min-w-0 items-center gap-2.5">
        <Link
          to={`/songs/${encodeURIComponent(track.id)}`}
          className="flex-none overflow-hidden rounded-md"
          aria-label={`查看歌曲 ${track.title}`}
        >
          <Cover kind="track" id={track.id} label={track.album_title} size={100} className="h-8 w-8 flex-none" rounded="rounded-md" />
        </Link>
        <div className="min-w-0">
          <Link
            to={`/songs/${encodeURIComponent(track.id)}`}
            className={`block truncate text-[13px] font-medium transition hover:text-amber-300 hover:underline underline-offset-2 ${
              isCurrent ? 'text-amber-300' : 'text-cream group-hover:text-amber-200'
            }`}
          >
            {track.title}
          </Link>
          <div className="mt-0.5 truncate text-[11px] text-mute">
            <ArtistLinks track={track} />
          </div>
        </div>
      </div>

      {showAlbum ? (
        <Link
          to={`/albums/${track.album_id}`}
          onClick={stop}
          className="hidden truncate text-[13px] text-sand transition hover:text-amber-300 lg:block"
        >
          {track.album_title}
        </Link>
      ) : (
        <span className="hidden lg:block" />
      )}

      <div className="hidden text-right text-[13px] tabular-nums text-mute lg:block">{formatTime(track.duration_ms / 1000)}</div>

      <div className="flex items-center justify-end gap-0.5" onClick={stop}>
        <button
          type="button"
          className="icon-btn h-7 w-7"
          aria-label={track.is_favorite ? '取消收藏' : '收藏'}
          title={track.is_favorite ? '取消收藏' : '收藏'}
          disabled={favorite.isPending}
          onClick={() => favorite.mutate(!track.is_favorite)}
        >
          <Heart size={14} className={track.is_favorite ? 'fill-amber-400 text-amber-400' : ''} />
        </button>
        {inPlaylist ? (
          <>
            <button
              type="button"
              className="icon-btn hidden h-7 w-7 sm:inline-flex"
              aria-label="上移"
              title="上移"
              disabled={isFirst || busy}
              onClick={() => onMove(index, -1)}
            >
              <ArrowUp size={14} />
            </button>
            <button
              type="button"
              className="icon-btn hidden h-7 w-7 sm:inline-flex"
              aria-label="下移"
              title="下移"
              disabled={isLast || busy}
              onClick={() => onMove(index, 1)}
            >
              <ArrowDown size={14} />
            </button>
            <button
              type="button"
              className="icon-btn h-7 w-7 hover:!bg-rose-500/15 hover:!text-rose-300"
              aria-label="从歌单移除"
              title="从歌单移除"
              disabled={busy}
              onClick={() => onRemove(track)}
            >
              <X size={14} />
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              className="icon-btn hidden h-7 w-7 md:inline-flex"
              aria-label="下一首播放"
              title="下一首播放"
              onClick={() => {
                usePlayer.getState().playNext(track)
                toast('已添加到下一首播放', 'success')
              }}
            >
              <SkipForward size={13} />
            </button>
            <button
              type="button"
              className="icon-btn h-7 w-7"
              aria-label="添加到歌单"
              title="添加到歌单"
              onClick={() => openPicker(track)}
            >
              <ListPlus size={14} />
            </button>
            <a
              href={downloadUrl(track.id)}
              className="icon-btn hidden h-7 w-7 lg:inline-flex"
              aria-label="下载原文件"
              title="下载原文件"
              onClick={stop}
              download
            >
              <Download size={13} />
            </a>
          </>
        )}
      </div>
    </div>
  )
}

export function TrackTable({ tracks, queueContext, queueSource, showIndex = false, showAlbum = true, playlistId, onChanged }: TrackTableProps) {
  const qc = useQueryClient()
  const toast = useUI((s) => s.toast)
  const queue = queueContext ?? tracks
  const inPlaylist = Boolean(playlistId)

  const reorder = useMutation({
    mutationFn: (trackIds: string[]) => put<void>(`/playlists/${encodeURIComponent(playlistId!)}/order`, { track_ids: trackIds }),
    onSuccess: () => {
      void invalidatePlaylists(qc, playlistId)
      onChanged?.()
    },
    onError: (err) => toast(errorMessage(err), 'error'),
  })

  const remove = useMutation({
    mutationFn: (trackId: string) => del<void>(`/playlists/${encodeURIComponent(playlistId!)}/tracks/${encodeURIComponent(trackId)}`),
    onSuccess: () => {
      toast('已从歌单移除', 'success')
      void invalidatePlaylists(qc, playlistId)
      onChanged?.()
    },
    onError: (err) => toast(errorMessage(err), 'error'),
  })

  const handleMove = (index: number, dir: -1 | 1) => {
    if (!playlistId) return
    const target = index + dir
    if (index < 0 || index >= tracks.length || target < 0 || target >= tracks.length) return
    const ids = tracks.map((t) => t.id)
    ;[ids[index], ids[target]] = [ids[target], ids[index]]
    reorder.mutate(ids)
  }

  const playFrom = (track: Track) => {
    const player = usePlayer.getState()
    if (player.current?.id === track.id) {
      player.toggle()
      return
    }
    const idx = queue.findIndex((t) => t.id === track.id)
    player.playQueue(queue, idx >= 0 ? idx : 0, false, queueSource)
  }

  if (!tracks.length) return null
  const busy = reorder.isPending || remove.isPending

  return (
    <div className="min-w-0">
      <div
        className={`hidden items-center gap-2 border-b border-ink-700/60 px-2 pb-1.5 text-[10px] font-medium uppercase tracking-wider text-mute lg:grid ${
          inPlaylist ? COLS_PLAYLIST : COLS_DEFAULT
        }`}
      >
        <div className="text-center">#</div>
        <div>标题</div>
        <div>{showAlbum ? '专辑' : ''}</div>
        <div className="text-right">时长</div>
        <div className="text-right">操作</div>
      </div>
      <div className="mt-1 space-y-0.5">
        {tracks.map((track, i) => (
          <TrackRow
            key={track.id}
            track={track}
            index={i}
            showIndex={showIndex || inPlaylist}
            showAlbum={showAlbum}
            inPlaylist={inPlaylist}
            isFirst={i === 0}
            isLast={i === tracks.length - 1}
            busy={busy}
            onPlay={playFrom}
            onMove={handleMove}
            onRemove={(t) => remove.mutate(t.id)}
          />
        ))}
      </div>
    </div>
  )
}
