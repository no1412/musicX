import { useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Heart, Play, Shuffle } from 'lucide-react'
import { errorMessage, get, qs } from '../lib/api'
import type { Paged, Track } from '../lib/types'
import { usePlayer } from '../stores/player'
import { TrackTable } from '../components/TrackTable'
import { EmptyState, ErrorState, PageLoader, Pagination } from '../components/ui'

const PAGE_SIZE = 50

export function FavoritesPage() {
  const [params, setParams] = useSearchParams()
  const page = Math.max(1, parseInt(params.get('page') ?? '1', 10) || 1)

  const query = useQuery({
    queryKey: ['favorites', { page }],
    queryFn: () => get<Paged<Track>>(`/favorites${qs({ page, page_size: PAGE_SIZE })}`),
    placeholderData: (prev) => prev,
  })

  const items = query.data?.items ?? []
  const total = query.data?.total ?? 0

  const playAll = (shuffle: boolean) => {
    if (!items.length) return
    usePlayer.getState().playQueue(items, 0)
    if (shuffle && items.length > 1) usePlayer.getState().toggleShuffle()
  }

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="page-title flex items-center gap-2.5">
            <Heart size={26} className="text-amber-400" fill="currentColor" />
            我的收藏
          </h1>
          <p className="mt-1 text-sm text-mute">共 {total} 首歌曲 · 仅当前账号可见</p>
        </div>
        <div className="flex gap-2">
          <button type="button" className="btn-primary" disabled={!items.length} onClick={() => playAll(false)}>
            <Play size={16} fill="currentColor" />
            播放本页
          </button>
          <button type="button" className="btn-secondary" disabled={!items.length} onClick={() => playAll(true)}>
            <Shuffle size={16} />
            随机播放
          </button>
        </div>
      </div>

      {query.isLoading ? (
        <PageLoader label="正在加载收藏…" />
      ) : query.isError ? (
        <ErrorState message={errorMessage(query.error)} onRetry={() => void query.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<Heart size={32} />}
          title="还没有收藏的歌曲"
          description="在歌曲列表或播放栏点击心形图标，就能把喜欢的歌曲加入收藏。"
        />
      ) : (
        <>
          <TrackTable tracks={items} showIndex showAlbum />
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
