import { useEffect, useMemo, useState } from 'react'
import { useLocation, useSearchParams } from 'react-router-dom'
import { useInfiniteQuery } from '@tanstack/react-query'
import { Music2, Play, Search, Shuffle, X } from 'lucide-react'
import { errorMessage, get, qs } from '../lib/api'
import type { Paged, Track } from '../lib/types'
import { useScrollRestoration } from '../hooks/useScroll'
import { usePlayer, type QueueListSource } from '../stores/player'
import { TrackTable } from '../components/TrackTable'
import { InfiniteScrollFooter } from '../components/InfiniteScroll'
import { EmptyState, ErrorState, PageLoader } from '../components/ui'

const SORTS: { value: string; label: string }[] = [
  { value: 'title', label: '按标题' },
  { value: 'recent', label: '最近添加' },
  { value: 'artist', label: '按歌手' },
  { value: 'album', label: '按专辑' },
]

const PAGE_SIZE = 50

export function SongsPage() {
  const [params, setParams] = useSearchParams()
  const location = useLocation()
  const sort = params.get('sort') ?? 'title'
  const qParam = params.get('q') ?? ''
  const [term, setTerm] = useState(qParam)
  const scrollKey = location.pathname + location.search

  const update = (patch: Record<string, string | null>) => {
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        next.delete('page')
        for (const [k, v] of Object.entries(patch)) {
          if (v === null || v === '') next.delete(k)
          else next.set(k, v)
        }
        return next
      },
      { replace: true },
    )
  }

  // Follow URL changes coming from elsewhere (e.g. the top search bar).
  useEffect(() => {
    setTerm(qParam)
  }, [qParam])

  const query = useInfiniteQuery({
    queryKey: ['tracks', { sort, q: qParam }],
    queryFn: ({ pageParam }) =>
      get<Paged<Track>>(`/tracks${qs({ page: pageParam, page_size: PAGE_SIZE, sort, q: qParam })}`),
    initialPageParam: 1,
    getNextPageParam: (lastPage, allPages) => {
      const loaded = allPages.reduce((sum, p) => sum + p.items.length, 0)
      if (lastPage.items.length === 0 || loaded >= lastPage.total) return undefined
      return allPages.length + 1
    },
  })

  useScrollRestoration(scrollKey, query.data !== undefined)

  const items = useMemo(() => {
    const seen = new Set<string>()
    const out: Track[] = []
    for (const page of query.data?.pages ?? []) {
      for (const track of page.items) {
        if (seen.has(track.id)) continue
        seen.add(track.id)
        out.push(track)
      }
    }
    return out
  }, [query.data])
  const total = query.data?.pages[0]?.total ?? 0
  const pagesLoaded = query.data?.pages.length ?? 0
  const queueSource = useMemo<QueueListSource | undefined>(() => {
    if (!query.hasNextPage) return undefined
    return { sort: sort || 'title', q: qParam, pageSize: PAGE_SIZE, nextPage: pagesLoaded + 1, total }
  }, [query.hasNextPage, pagesLoaded, sort, qParam, total])

  const submitSearch = (value: string) => {
    update({ q: value.trim() || null })
  }

  const playAll = (shuffle: boolean) => {
    if (!items.length) return
    usePlayer.getState().playQueue(items, 0, shuffle, queueSource)
  }

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="page-title">全部歌曲</h1>
          <p className="mt-1 text-sm text-mute">{qParam ? `“${qParam}” 的搜索结果` : '按标题、歌手、专辑排序浏览全部曲目'} · 共 {total} 首</p>
        </div>
        <div className="flex gap-2">
          <button type="button" className="btn-primary" disabled={!items.length} onClick={() => playAll(false)}>
            <Play size={16} fill="currentColor" />
            播放全部
          </button>
          <button type="button" className="btn-secondary" disabled={!items.length} onClick={() => playAll(true)}>
            <Shuffle size={16} />
            随机播放
          </button>
        </div>
      </div>

      <div className="mb-5 flex flex-wrap items-center gap-2.5">
        <form
          className="relative min-w-[200px] flex-1 sm:max-w-xs"
          onSubmit={(e) => {
            e.preventDefault()
            submitSearch(term)
          }}
        >
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-mute" />
          <input
            value={term}
            onChange={(e) => {
              const v = e.target.value
              setTerm(v)
              if (!v.trim() && qParam) update({ q: null })
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                submitSearch(term)
              }
            }}
            onBlur={() => {
              if (term.trim() !== qParam) submitSearch(term)
            }}
            placeholder="在当前歌曲中筛选…"
            className="input h-10 rounded-full py-0 pl-9 pr-9"
            aria-label="筛选歌曲"
          />
          {term ? (
            <button
              type="button"
              className="absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-mute hover:bg-ink-700 hover:text-cream"
              onClick={() => {
                setTerm('')
                update({ q: null })
              }}
              aria-label="清空筛选"
            >
              <X size={14} />
            </button>
          ) : null}
        </form>

        <div className="flex items-center gap-1.5">
          {SORTS.map((s) => (
            <button
              key={s.value}
              type="button"
              onClick={() => update({ sort: s.value === 'title' ? null : s.value })}
              className={`rounded-full px-3 py-1.5 text-xs font-medium transition ${
                (sort || 'title') === s.value ? 'bg-amber-500/20 text-amber-200' : 'text-sand/80 hover:bg-ink-800 hover:text-cream'
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>

      {query.isLoading ? (
        <PageLoader label="正在加载歌曲…" />
      ) : query.isError ? (
        <ErrorState message={errorMessage(query.error)} onRetry={() => void query.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<Music2 size={32} />}
          title={qParam ? '没有找到匹配的歌曲' : '还没有歌曲'}
          description={qParam ? '试试更换关键词，或清空筛选条件。' : '请管理员先添加媒体库并完成扫描。'}
          action={
            qParam ? (
              <button
                className="btn-secondary"
                onClick={() => {
                  setTerm('')
                  update({ q: null })
                }}
              >
                清空筛选
              </button>
            ) : undefined
          }
        />
      ) : (
        <>
          <TrackTable tracks={items} showIndex showAlbum queueSource={queueSource} />
          <InfiniteScrollFooter
            hasMore={Boolean(query.hasNextPage)}
            loading={query.isFetchingNextPage}
            error={query.error}
            loadedCount={items.length}
            total={total}
            onLoadMore={() => void query.fetchNextPage()}
            onRetry={() => void query.fetchNextPage()}
          />
        </>
      )}
    </div>
  )
}
