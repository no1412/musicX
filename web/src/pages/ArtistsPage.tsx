import { useEffect, useMemo, useState } from 'react'
import { useLocation, useSearchParams } from 'react-router-dom'
import { useInfiniteQuery } from '@tanstack/react-query'
import { Mic, Search, X } from 'lucide-react'
import { errorMessage, get, qs } from '../lib/api'
import type { ArtistSummary, Paged } from '../lib/types'
import { useDebounced } from '../hooks/useDebounced'
import { useScrollRestoration } from '../hooks/useScroll'
import { ArtistGrid } from '../components/cards'
import { InfiniteScrollFooter } from '../components/InfiniteScroll'
import { EmptyState, ErrorState, PageLoader } from '../components/ui'

const PAGE_SIZE = 24

export function ArtistsPage() {
  const [params, setParams] = useSearchParams()
  const location = useLocation()
  const qParam = params.get('q') ?? ''
  const [term, setTerm] = useState(qParam)
  const debounced = useDebounced(term.trim(), 300)

  const setQuery = (value: string) => {
    const v = value.trim()
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        const current = next.get('q') ?? ''
        if (v === current) return prev
        if (v) next.set('q', v)
        else next.delete('q')
        next.delete('page')
        return next
      },
      { replace: true },
    )
  }

  useEffect(() => {
    setQuery(debounced)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debounced, setParams])

  useEffect(() => {
    setTerm(qParam)
  }, [qParam])

  const query = useInfiniteQuery({
    queryKey: ['artists', { q: qParam }],
    queryFn: ({ pageParam }) =>
      get<Paged<ArtistSummary>>(`/artists${qs({ page: pageParam, page_size: PAGE_SIZE, q: qParam })}`),
    initialPageParam: 1,
    getNextPageParam: (lastPage, allPages) => {
      const loaded = allPages.reduce((sum, p) => sum + p.items.length, 0)
      if (lastPage.items.length === 0 || loaded >= lastPage.total) return undefined
      return allPages.length + 1
    },
  })

  useScrollRestoration(location.pathname + location.search, query.data !== undefined)

  const items = useMemo(() => {
    const seen = new Set<string>()
    const out: ArtistSummary[] = []
    for (const page of query.data?.pages ?? []) {
      for (const artist of page.items) {
        if (seen.has(artist.id)) continue
        seen.add(artist.id)
        out.push(artist)
      }
    }
    return out
  }, [query.data])
  const total = query.data?.pages[0]?.total ?? 0

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="page-title">歌手</h1>
          <p className="mt-1 text-sm text-mute">共 {total} 位歌手{qParam ? ` · 搜索“${qParam}”` : ''}</p>
        </div>
        <form
          className="relative w-full sm:w-72"
          onSubmit={(e) => {
            e.preventDefault()
            setQuery(term)
          }}
        >
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-mute" />
          <input value={term} onChange={(e) => setTerm(e.target.value)} placeholder="搜索歌手…" className="input h-10 rounded-full py-0 pl-9 pr-9" aria-label="搜索歌手" />
          {term ? (
            <button
              type="button"
              className="absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-mute hover:bg-ink-700 hover:text-cream"
              onClick={() => {
                setTerm('')
                setQuery('')
              }}
              aria-label="清空搜索"
            >
              <X size={14} />
            </button>
          ) : null}
        </form>
      </div>

      {query.isLoading ? (
        <PageLoader label="正在加载歌手…" />
      ) : query.isError ? (
        <ErrorState message={errorMessage(query.error)} onRetry={() => void query.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<Mic size={32} />}
          title={qParam ? '没有找到匹配的歌手' : '还没有歌手'}
          description={qParam ? '试试更换关键词。' : '扫描音乐后，歌曲的歌手标签会汇聚成歌手列表。'}
        />
      ) : (
        <>
          <ArtistGrid artists={items} />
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
