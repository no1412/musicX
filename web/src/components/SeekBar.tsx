import { useRef, useState } from 'react'

interface SeekBarProps {
  value: number
  max: number
  onSeek: (v: number) => void
  label: string
  className?: string
}

/** Draggable playback progress bar shared by the bottom player and immersive view. */
export function SeekBar({ value, max, onSeek, label, className = '' }: SeekBarProps) {
  const ref = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState<number | null>(null)
  const shown = drag ?? value
  const pct = max > 0 ? Math.min(100, Math.max(0, (shown / max) * 100)) : 0

  const posFromEvent = (clientX: number) => {
    const el = ref.current
    if (!el || max <= 0) return 0
    const r = el.getBoundingClientRect()
    const ratio = Math.min(1, Math.max(0, (clientX - r.left) / r.width))
    return ratio * max
  }

  return (
    <div
      ref={ref}
      role="slider"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={Math.round(max)}
      aria-valuenow={Math.round(value)}
      tabIndex={0}
      className={`group relative flex h-4 cursor-pointer touch-none select-none items-center outline-none ${className}`}
      onPointerDown={(e) => {
        if (max <= 0) return
        e.currentTarget.setPointerCapture(e.pointerId)
        setDrag(posFromEvent(e.clientX))
      }}
      onPointerMove={(e) => {
        if (drag !== null) setDrag(posFromEvent(e.clientX))
      }}
      onPointerUp={(e) => {
        if (drag === null) return
        const v = posFromEvent(e.clientX)
        setDrag(null)
        onSeek(v)
      }}
      onPointerCancel={() => setDrag(null)}
      onKeyDown={(e) => {
        if (max <= 0) return
        if (e.key === 'ArrowRight') {
          e.preventDefault()
          onSeek(Math.min(max, value + 5))
        } else if (e.key === 'ArrowLeft') {
          e.preventDefault()
          onSeek(Math.max(0, value - 5))
        }
      }}
    >
      <div className="h-1 w-full overflow-hidden rounded-full bg-ink-700 transition-all group-hover:h-1.5 group-focus-visible:h-1.5">
        <div className="h-full rounded-full bg-gradient-to-r from-amber-400 to-orange-500" style={{ width: `${pct}%` }} />
      </div>
      <div
        className="pointer-events-none absolute top-1/2 h-3.5 w-3.5 -translate-y-1/2 rounded-full bg-white shadow-md ring-1 ring-black/10 opacity-0 transition group-hover:opacity-100 group-focus-visible:opacity-100"
        style={{ left: `calc(${pct}% - 7px)` }}
      />
    </div>
  )
}
