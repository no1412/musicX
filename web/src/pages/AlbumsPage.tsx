import { useEffect, useMemo, useState } from 'react'
import { useLocation, useSearchParams } from 'react-router-dom'
import { useInfiniteQuery } from '@tanstack/react-query'
import { Disc3, Search, X } from 'lucide-react'
import { errorMessage, get, qs } from '../lib/api'
import type { AlbumSummary, Paged } from '../lib/types'
import { useDebounced } from '../hooks/useDebounced'
import { useScrollRestoration } from '../hooks/useScroll'
import { AlbumGrid } from '../components/cards'
import { InfiniteScrollFooter } from '../components/InfiniteScroll'
import { EmptyState, ErrorState, PageLoader } from '../components/ui'

const PAGE_SIZE = 24

export function AlbumsPage() {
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
    queryKey: ['albums', { q: qParam }],
    queryFn: ({ pageParam }) =>
      get<Paged<AlbumSummary>>(`/albums${qs({ page: pageParam, page_size: PAGE_SIZE, q: qParam })}`),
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
    const out: AlbumSummary[] = []
    for (const page of query.data?.pages ?? []) {
      for (const album of page.items) {
        if (seen.has(album.id)) continue
        seen.add(album.id)
        out.push(album)
      }
    }
    return out
  }, [query.data])
  const total = query.data?.pages[0]?.total ?? 0

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="page-title">专辑</h1>
          <p className="mt-1 text-sm text-mute">共 {total} 张专辑{qParam ? ` · 搜索“${qParam}”` : ''}</p>
        </div>
        <form
          className="relative w-full sm:w-72"
          onSubmit={(e) => {
            e.preventDefault()
            setQuery(term)
          }}
        >
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-mute" />
          <input value={term} onChange={(e) => setTerm(e.target.value)} placeholder="搜索专辑名称或歌手…" className="input h-10 rounded-full py-0 pl-9 pr-9" aria-label="搜索专辑" />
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
        <PageLoader label="正在加载专辑…" />
      ) : query.isError ? (
        <ErrorState message={errorMessage(query.error)} onRetry={() => void query.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<Disc3 size={32} />}
          title={qParam ? '没有找到匹配的专辑' : '还没有专辑'}
          description={qParam ? '试试更换关键词。' : '扫描包含专辑标签或同名文件夹的音乐后，专辑会自动出现在这里。'}
        />
      ) : (
        <>
          <AlbumGrid albums={items} />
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
