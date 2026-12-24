import { useCallback, useEffect, useLayoutEffect, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'

/**
 * Scroll positions for list pages are remembered per route + query string so
 * opening a detail page and navigating back restores the exact spot.
 */
const STORAGE_PREFIX = 'musicx:scroll:'
const memory = new Map<string, number>()

function readScroll(key: string): number {
  if (memory.has(key)) return memory.get(key) ?? 0
  try {
    const raw = window.sessionStorage.getItem(STORAGE_PREFIX + key)
    const value = raw === null ? 0 : Number(raw)
    if (Number.isFinite(value) && value > 0) {
      memory.set(key, value)
      return value
    }
  } catch {
    /* ignore storage failures */
  }
  return 0
}

function writeScroll(key: string, y: number) {
  const value = Math.max(0, Math.round(y))
  memory.set(key, value)
  try {
    if (value > 0) window.sessionStorage.setItem(STORAGE_PREFIX + key, String(value))
    else window.sessionStorage.removeItem(STORAGE_PREFIX + key)
  } catch {
    /* ignore storage failures */
  }
}

/** Scrolls immediately (ignoring the global smooth-scroll rule). */
function jumpTo(y: number) {
  const root = document.documentElement
  const prev = root.style.scrollBehavior
  root.style.scrollBehavior = 'auto'
  window.scrollTo(0, y)
  root.style.scrollBehavior = prev
}

/**
 * Restores the saved scroll offset for `key` once `ready` is true (i.e. the
 * first page has rendered), while continuously saving the position as the user scrolls.
 */
export function useScrollRestoration(key: string, ready: boolean) {
  const restoredKey = useRef<string | null>(null)
  const activeKey = useRef(key)
  activeKey.current = key

  useEffect(() => {
    let frame = 0
    let pending: { key: string; y: number } | null = null
    const flush = () => {
      frame = 0
      if (!pending) return
      const next = pending
      pending = null
      writeScroll(next.key, next.y)
    }
    const onScroll = () => {
      if (restoredKey.current !== activeKey.current) return
      pending = { key: activeKey.current, y: window.scrollY }
      if (!frame) frame = window.requestAnimationFrame(flush)
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      if (frame) {
        window.cancelAnimationFrame(frame)
        flush()
      }
      window.removeEventListener('scroll', onScroll)
    }
  }, [])

  useLayoutEffect(() => {
    if (!ready || restoredKey.current === key) return
    const target = readScroll(key)
    restoredKey.current = key
    jumpTo(target)
    // Store the clamped position so a page shorter than the saved offset doesn't
    // keep an unreachable value around.
    writeScroll(key, window.scrollY)
  }, [key, ready])
}

/** Resets scroll to the top when a detail-style page mounts. */
export function useScrollToTop() {
  useLayoutEffect(() => {
    jumpTo(0)
  }, [])
}

/**
 * Back button helper: returns to the previous in-app page (preserving filters
 * and scroll position) and falls back to a fixed route when opened directly.
 */
export function useBack(fallback: string) {
  const navigate = useNavigate()
  const location = useLocation()
  return useCallback(() => {
    const state = window.history.state as { idx?: number } | null
    const hasHistory = typeof state?.idx === 'number' ? state.idx > 0 : location.key !== 'default'
    if (hasHistory) navigate(-1)
    else navigate(fallback)
  }, [fallback, location.key, navigate])
}
