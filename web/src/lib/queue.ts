export type RepeatMode = 'off' | 'all' | 'one'

/** Fisher–Yates shuffle returning a new array. */
export function shuffled<T>(items: readonly T[], rng: () => number = Math.random): T[] {
  const out = [...items]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

/**
 * Index to play next. auto=true means the current track ended naturally
 * (so repeat-one replays it); manual "next" ignores repeat-one.
 * Returns null when playback should stop.
 */
export function advanceIndex(length: number, index: number, repeat: RepeatMode, auto: boolean): number | null {
  if (length <= 0 || index < 0 || index >= length) return null
  if (auto && repeat === 'one') return index
  if (index + 1 < length) return index + 1
  if (repeat === 'all') return 0
  return null
}

/** Index for "previous": restarts the track when past 3 seconds, otherwise steps back. */
export function previousIndex(length: number, index: number, positionSec: number, repeat: RepeatMode): number {
  if (length <= 0) return -1
  if (positionSec > 3) return index
  if (index > 0) return index - 1
  if (repeat === 'all') return length - 1
  return 0
}

/** Moves the current track to the front and shuffles everything else around it. */
export function shuffleAround<T>(queue: readonly T[], currentIndex: number, rng: () => number = Math.random): { queue: T[]; index: number } {
  if (queue.length === 0) return { queue: [], index: 0 }
  if (currentIndex < 0 || currentIndex >= queue.length) {
    return { queue: shuffled(queue, rng), index: 0 }
  }
  const current = queue[currentIndex]
  const rest = queue.filter((_, i) => i !== currentIndex)
  return { queue: [current, ...shuffled(rest, rng)], index: 0 }
}

/** Decides where a track should resume from given its duration. */
export function resumePositionSec(savedMs: number, durationMs: number): number {
  const saved = savedMs / 1000
  if (!(saved > 3)) return 0
  if (durationMs > 0 && saved >= durationMs / 1000 - 8) return 0
  return saved
}
