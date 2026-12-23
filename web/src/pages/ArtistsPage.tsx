import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Mic, Search, X } from 'lucide-react'
import { errorMessage, get, qs } from '../lib/api'
import type { ArtistSummary, Paged } from '../lib/types'
import { useDebounced } from '../hooks/useDebounced'
import { ArtistGrid } from '../components/cards'
import { EmptyState, ErrorState, PageLoader, Pagination } from '../components/ui'

const PAGE_SIZE = 24

export function ArtistsPage() {
  const [params, setParams] = useSearchParams()
  const page = Math.max(1, parseInt(params.get('page') ?? '1', 10) || 1)
  const qParam = params.get('q') ?? ''
  const [term, setTerm] = useState(qParam)
  const debounced = useDebounced(term.trim(), 300)

  useEffect(() => {
    const v = debounced.trim()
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
  }, [debounced, setParams])

  useEffect(() => {
    setTerm(qParam)
  }, [qParam])

  const query = useQuery({
    queryKey: ['artists', { page, q: qParam }],
    queryFn: () => get<Paged<ArtistSummary>>(`/artists${qs({ page, page_size: PAGE_SIZE, q: qParam })}`),
    placeholderData: (prev) => prev,
  })

  const items = query.data?.items ?? []
  const total = query.data?.total ?? 0

  const goPage = (p: number) => {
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
            const v = term.trim()
            setParams(
              (prev) => {
                const next = new URLSearchParams(prev)
                if (v) next.set('q', v)
                else next.delete('q')
                next.delete('page')
                return next
              },
              { replace: true },
            )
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
                setParams(
                  (prev) => {
                    const next = new URLSearchParams(prev)
                    next.delete('q')
                    next.delete('page')
                    return next
                  },
                  { replace: true },
                )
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
          <Pagination page={page} pageSize={PAGE_SIZE} total={total} onChange={goPage} />
        </>
      )}
    </div>
  )
}
