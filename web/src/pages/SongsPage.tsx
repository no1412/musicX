import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Music2, Play, Search, Shuffle, X } from 'lucide-react'
import { errorMessage, get, qs } from '../lib/api'
import type { Paged, Track } from '../lib/types'
import { usePlayer } from '../stores/player'
import { TrackTable } from '../components/TrackTable'
import { EmptyState, ErrorState, PageLoader, Pagination } from '../components/ui'

const SORTS: { value: string; label: string }[] = [
  { value: 'title', label: '按标题' },
  { value: 'recent', label: '最近添加' },
  { value: 'artist', label: '按歌手' },
  { value: 'album', label: '按专辑' },
]

const PAGE_SIZE = 50

export function SongsPage() {
  const [params, setParams] = useSearchParams()
  const page = Math.max(1, parseInt(params.get('page') ?? '1', 10) || 1)
  const sort = params.get('sort') ?? 'title'
  const qParam = params.get('q') ?? ''
  const [term, setTerm] = useState(qParam)

  const update = (patch: Record<string, string | null>) => {
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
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

  const query = useQuery({
    queryKey: ['tracks', { page, sort, q: qParam }],
    queryFn: () => get<Paged<Track>>(`/tracks${qs({ page, page_size: PAGE_SIZE, sort, q: qParam })}`),
    placeholderData: (prev) => prev,
  })

  const items = query.data?.items ?? []
  const total = query.data?.total ?? 0

  const submitSearch = (value: string) => {
    update({ q: value.trim() || null, page: null })
  }

  const playAll = (shuffle: boolean) => {
    if (!items.length) return
    usePlayer.getState().playQueue(items, 0)
    if (shuffle && items.length > 1) usePlayer.getState().toggleShuffle()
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
            播放本页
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
              if (!v.trim() && qParam) update({ q: null, page: null })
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
                update({ q: null, page: null })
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
              onClick={() => update({ sort: s.value === 'title' ? null : s.value, page: null })}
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
                  update({ q: null, page: null })
                }}
              >
                清空筛选
              </button>
            ) : undefined
          }
        />
      ) : (
        <>
          <TrackTable tracks={items} showIndex showAlbum />
          <Pagination page={page} pageSize={PAGE_SIZE} total={total} onChange={(p) => update({ page: p > 1 ? String(p) : null })} />
        </>
      )}
    </div>
  )
}
