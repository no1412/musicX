import { useEffect, useRef, type RefObject } from 'react'
import { errorMessage } from '../lib/api'
import { Spinner } from './ui'

/** Observes a sentinel element and invokes `onIntersect` when it scrolls into view. */
function useIntersectionSentinel(enabled: boolean, onIntersect: () => void): RefObject<HTMLDivElement | null> {
  const ref = useRef<HTMLDivElement | null>(null)
  const callback = useRef(onIntersect)
  callback.current = onIntersect

  useEffect(() => {
    const el = ref.current
    if (!enabled || !el || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) callback.current()
      },
      { rootMargin: '640px 0px' },
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [enabled])

  return ref
}

/**
 * Footer for infinite-scroll lists: auto-loads the next page when it becomes
 * visible and also offers a manual button/retry for accessibility and errors.
 */
export function InfiniteScrollFooter({
  hasMore,
  loading,
  error,
  loadedCount,
  total,
  onLoadMore,
  onRetry,
}: {
  hasMore: boolean
  loading: boolean
  error?: unknown
  loadedCount: number
  total: number
  onLoadMore: () => void
  onRetry?: () => void
}) {
  const sentinelRef = useIntersectionSentinel(hasMore && !loading && !error, onLoadMore)

  if (!hasMore) {
    return (
      <div className="mt-8 text-center text-xs text-mute/80">
        已加载全部 {total > 0 ? total : loadedCount} 条
      </div>
    )
  }

  return (
    <div ref={sentinelRef} className="mt-8 flex flex-col items-center gap-2 pb-2 text-sm text-mute">
      {loading ? (
        <span className="flex items-center gap-2 text-xs">
          <Spinner className="h-4 w-4 text-amber-400" />
          正在加载更多…
        </span>
      ) : error ? (
        <div className="flex flex-col items-center gap-2 text-center">
          <span className="text-xs text-rose-300">{errorMessage(error)}</span>
          <button type="button" className="btn-secondary px-3 py-1.5 text-xs" onClick={onRetry ?? onLoadMore}>
            重试加载更多
          </button>
        </div>
      ) : (
        <button type="button" className="btn-ghost px-3 py-1.5 text-xs" onClick={onLoadMore}>
          加载更多（已加载 {loadedCount} / {total}）
        </button>
      )}
    </div>
  )
}
