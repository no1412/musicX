export interface LyricLine {
  time: number | null
  text: string
}

export interface ParsedLyrics {
  synced: boolean
  lines: LyricLine[]
  offsetMs: number
}

const TIME_TAG = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g
const META_TAG = /^\[(ti|ar|al|by|offset|re|ve|length|au|tool|encoding):(.*)\]$/i
const WORD_TAG = /<\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?>/g

/**
 * Parses LRC or plain text lyrics. Handles multiple timestamps per line,
 * [offset:ms] adjustments, and lines without timestamps.
 */
export function parseLyrics(raw: string): ParsedLyrics {
  const result: ParsedLyrics = { synced: false, lines: [], offsetMs: 0 }
  if (!raw || !raw.trim()) return result
  const sourceLines = raw.replace(/\r\n?/g, '\n').split('\n')
  const timed: LyricLine[] = []
  let offsetMs = 0

  for (const rawLine of sourceLines) {
    const line = rawLine.trim()
    if (!line) continue
    const meta = META_TAG.exec(line)
    if (meta) {
      if (meta[1].toLowerCase() === 'offset') {
        const v = parseInt(meta[2].trim(), 10)
        if (Number.isFinite(v)) offsetMs = v
      }
      continue
    }
    const times: number[] = []
    TIME_TAG.lastIndex = 0
    let m: RegExpExecArray | null
    while ((m = TIME_TAG.exec(line)) !== null) {
      const min = parseInt(m[1], 10)
      const sec = parseInt(m[2], 10)
      const fracRaw = m[3] ?? ''
      const frac = fracRaw ? parseInt(fracRaw, 10) / Math.pow(10, fracRaw.length) : 0
      times.push(min * 60 + sec + frac)
    }
    // Remove timestamp tags and enhanced-LRC word tags from the display text.
    const text = line.replace(/\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g, '').replace(WORD_TAG, '').trim()
    if (times.length > 0) {
      for (const t of times) timed.push({ time: t, text })
    } else {
      timed.push({ time: null, text })
    }
  }

  const hasTimes = timed.some((l) => l.time !== null)
  if (!hasTimes) {
    return { synced: false, lines: timed, offsetMs }
  }
  result.synced = true
  result.offsetMs = offsetMs
  // Lines with a timestamp are sorted; timestamp-less lines are dropped in synced mode.
  result.lines = timed
    .filter((l): l is { time: number; text: string } => l.time !== null)
    .map((l) => ({ ...l, time: Math.max(0, l.time - offsetMs / 1000) }))
    .sort((a, b) => (a.time as number) - (b.time as number))
  return result
}

/** Returns the index of the active lyric line for a playback position in seconds, or -1. */
export function activeLyricIndex(lines: LyricLine[], positionSec: number): number {
  let lo = 0
  let hi = lines.length - 1
  let ans = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    const t = lines[mid].time
    if (t !== null && t <= positionSec + 0.15) {
      ans = mid
      lo = mid + 1
    } else {
      hi = mid - 1
    }
  }
  return ans
}
