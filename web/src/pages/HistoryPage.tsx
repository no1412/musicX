import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { History, Play, Trash2, Trophy } from 'lucide-react'
import { del, errorMessage, get, qs } from '../lib/api'
import { formatTime, relativeTime } from '../lib/format'
import { invalidateLibrary } from '../lib/invalidate'
import type { HistoryEntry, Paged } from '../lib/types'
import { usePlayer } from '../stores/player'
import { useUI } from '../stores/ui'
import { ArtistLinks } from '../components/ArtistLinks'
import { ConfirmDialog, Cover, EmptyState, ErrorState, PageLoader, Pagination } from '../components/ui'

const PAGE_SIZE = 40

export function HistoryPage() {
  const [params, setParams] = useSearchParams()
  const page = Math.max(1, parseInt(params.get('page') ?? '1', 10) || 1)
  const qc = useQueryClient()
  const toast = useUI((s) => s.toast)
  const [confirmOpen, setConfirmOpen] = useState(false)

  const query = useQuery({
    queryKey: ['history', { page }],
    queryFn: () => get<Paged<HistoryEntry>>(`/history${qs({ page, page_size: PAGE_SIZE })}`),
    placeholderData: (prev) => prev,
  })

  const clear = useMutation({
    mutationFn: () => del<void>('/history'),
    onSuccess: () => {
      toast('播放记录已清空', 'success')
      setConfirmOpen(false)
      void invalidateLibrary(qc)
    },
    onError: (err) => toast(errorMessage(err), 'error'),
  })

  const entries = query.data?.items ?? []
  const total = query.data?.total ?? 0
  const currentId = usePlayer((s) => s.current?.id)

  const playEntry = (entry: HistoryEntry) => {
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
            <History size={26} className="text-amber-400" />
            最近播放
          </h1>
          <p className="mt-1 text-sm text-mute">共 {total} 首最近播放的歌曲（最多显示最近 100 首）· 仅当前账号可见</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to="/rankings" className="btn-secondary">
            <Trophy size={15} />
            听歌排行
          </Link>
          <button type="button" className="btn-primary" disabled={!entries.length} onClick={playAll}>
            <Play size={16} fill="currentColor" />
            播放本页
          </button>
          <button type="button" className="btn-secondary hover:!border-rose-500/40 hover:!text-rose-300" disabled={!total} onClick={() => setConfirmOpen(true)}>
            <Trash2 size={15} />
            清空记录
          </button>
        </div>
      </div>

      {query.isLoading ? (
        <PageLoader label="正在加载播放记录…" />
      ) : query.isError ? (
        <ErrorState message={errorMessage(query.error)} onRetry={() => void query.refetch()} />
      ) : entries.length === 0 ? (
        <EmptyState
          icon={<History size={32} />}
          title="还没有播放记录"
          description="当你播放歌曲超过一小段时间后，会自动记录在这里，同时保存播放进度以便下次继续收听。"
        />
      ) : (
        <>
          <div className="card divide-y divide-ink-800/80 px-2 py-1">
            {entries.map((entry) => {
              const t = entry.track
              const isCurrent = currentId === t.id
              const playedPct = t.duration_ms > 0 ? Math.min(100, Math.round((entry.ms_played / t.duration_ms) * 100)) : 0
              return (
                <div
                  key={entry.id}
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
                    isCurrent ? 'bg-row-hover' : 'hover:bg-row-hover'
                  }`}
                >
                  <Cover kind="track" id={t.id} label={t.album_title} size={100} className="h-11 w-11 flex-none" rounded="rounded-lg" />
                  <div className="min-w-0 flex-1">
                    <div className={`truncate text-sm font-medium ${isCurrent ? 'text-amber-300' : 'text-cream group-hover:text-amber-200'}`}>{t.title}</div>
                    <div className="mt-0.5 truncate text-xs text-mute">
                      <ArtistLinks track={t} />
                      {t.album_title ? ` · ${t.album_title}` : ''}
                    </div>
                  </div>
                  <div className="hidden flex-none text-right text-xs text-mute sm:block">
                    <div>{relativeTime(entry.played_at)}</div>
                    <div className="mt-0.5 tabular-nums text-mute/70">
                      播放 {formatTime(entry.ms_played / 1000)}
                      {playedPct >= 90 ? ' · 听完' : ''}
                    </div>
                  </div>
                  <span className="flex-none text-xs tabular-nums text-mute lg:hidden">{relativeTime(entry.played_at)}</span>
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

      <ConfirmDialog
        open={confirmOpen}
        title="清空播放记录"
        message="确定要清空最近播放记录吗？此操作只影响当前账号的最近播放列表，且无法恢复。收藏、歌单、播放进度与听歌排行不受影响。"
        confirmText="清空记录"
        danger
        loading={clear.isPending}
        onConfirm={() => clear.mutate()}
        onClose={() => setConfirmOpen(false)}
      />
    </div>
  )
}
