import { Link, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Clock3, Play, Trophy } from 'lucide-react'
import { errorMessage, get, qs } from '../lib/api'
import { formatDuration, relativeTime } from '../lib/format'
import type { HistoryRanking, Paged } from '../lib/types'
import { usePlayer } from '../stores/player'
import { ArtistLinks } from '../components/ArtistLinks'
import { Cover, EmptyState, ErrorState, PageLoader, Pagination } from '../components/ui'

const PAGE_SIZE = 50

function rankStyle(rank: number): string {
  if (rank === 1) return 'bg-gradient-to-br from-yellow-300 to-yellow-500 text-yellow-950 shadow-md'
  if (rank === 2) return 'bg-gradient-to-br from-slate-200 to-slate-400 text-slate-900'
  if (rank === 3) return 'bg-gradient-to-br from-[#fdba74] to-[#fb923c] text-[#431407]'
  return 'bg-ink-800 text-mute'
}

export function RankingsPage() {
  const [params, setParams] = useSearchParams()
  const page = Math.max(1, parseInt(params.get('page') ?? '1', 10) || 1)

  const query = useQuery({
    queryKey: ['history', 'rankings', { page }],
    queryFn: () => get<Paged<HistoryRanking>>(`/history/rankings${qs({ page, page_size: PAGE_SIZE })}`),
    placeholderData: (prev) => prev,
  })

  const entries = query.data?.items ?? []
  const total = query.data?.total ?? 0
  const currentId = usePlayer((s) => s.current?.id)

  const playEntry = (entry: HistoryRanking) => {
    const queue = entries.map((e) => e.track)
    const idx = queue.findIndex((t) => t.id === entry.track.id)
    usePlayer.getState().playQueue(queue, idx >= 0 ? idx : 0)
  }

  const playAll = () => {
    if (!entries.length) return
    usePlayer.getState().playQueue(
      entries.map((e) => e.track),
      0,
    )
  }

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="page-title flex items-center gap-2.5">
            <Trophy size={26} className="text-amber-400" />
            听歌排行
          </h1>
          <p className="mt-1 text-sm text-mute">按当前账号全部时间内的播放次数从高到低排序 · 共 {total} 首听过的歌曲</p>
        </div>
        <div className="flex gap-2">
          <button type="button" className="btn-primary" disabled={!entries.length} onClick={playAll}>
            <Play size={16} fill="currentColor" />
            播放本页排行
          </button>
        </div>
      </div>

      {query.isLoading ? (
        <PageLoader label="正在统计听歌排行…" />
      ) : query.isError ? (
        <ErrorState message={errorMessage(query.error)} onRetry={() => void query.refetch()} />
      ) : entries.length === 0 ? (
        <EmptyState
          icon={<Trophy size={32} />}
          title="还没有听歌排行"
          description="播放歌曲后会自动累计每首歌的播放次数，这里按次数从高到低展示你最喜欢听的歌曲。"
          action={
            <Link to="/songs" className="btn-primary">
              去听歌
            </Link>
          }
        />
      ) : (
        <>
          <div className="card divide-y divide-ink-800/80 px-2 py-1">
            {entries.map((entry, idx) => {
              const rank = (page - 1) * PAGE_SIZE + idx + 1
              const t = entry.track
              const isCurrent = currentId === t.id
              return (
                <div
                  key={t.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => playEntry(entry)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      playEntry(entry)
                    }
                  }}
                  className={`group flex w-full cursor-pointer items-center gap-3 rounded-xl px-2 py-2.5 text-left transition ${
                    isCurrent ? 'bg-ink-800/80' : 'hover:bg-ink-800/70'
                  }`}
                >
                  <span
                    className={`flex h-8 w-8 flex-none items-center justify-center rounded-full text-xs font-bold tabular-nums ${rankStyle(rank)}`}
                    aria-label={`第 ${rank} 名`}
                  >
                    {rank}
                  </span>
                  <Cover kind="track" id={t.id} label={t.album_title} size={100} className="h-11 w-11 flex-none" rounded="rounded-lg" />
                  <div className="min-w-0 flex-1">
                    <div className={`truncate text-sm font-medium ${isCurrent ? 'text-amber-300' : 'text-cream group-hover:text-amber-200'}`}>{t.title}</div>
                    <div className="mt-0.5 truncate text-xs text-mute">
                      <ArtistLinks track={t} />
                      {t.album_title ? ` · ${t.album_title}` : ''}
                    </div>
                  </div>
                  <div className="hidden flex-none text-right text-xs text-mute sm:block">
                    <div className="font-semibold tabular-nums text-amber-300">播放 {entry.play_count} 次</div>
                    <div className="mt-0.5 flex items-center justify-end gap-1 text-mute/80">
                      <Clock3 size={11} />
                      {formatDuration(entry.total_ms_played)} · {relativeTime(entry.last_played_at)}
                    </div>
                  </div>
                  <span className="flex-none text-xs tabular-nums text-amber-300 sm:hidden">{entry.play_count} 次</span>
                  <span className="flex h-8 w-8 flex-none items-center justify-center rounded-full text-amber-400 opacity-0 transition group-hover:opacity-100">
                    <Play size={15} fill="currentColor" />
                  </span>
                </div>
              )
            })}
          </div>
          <Pagination
            page={page}
            pageSize={PAGE_SIZE}
            total={total}
            onChange={(p) =>
              setParams(
                (prev) => {
                  const next = new URLSearchParams(prev)
                  if (p > 1) next.set('page', String(p))
                  else next.delete('page')
                  return next
                },
                { replace: true },
              )
            }
          />
        </>
      )}
    </div>
  )
}
