import { create } from 'zustand'
import type { Track } from '../lib/types'
import { api } from '../lib/api'
import { advanceIndex, previousIndex, resumePositionSec, shuffleAround, type RepeatMode } from '../lib/queue'
import { buildStreamUrl, buildTranscodeUrl, canPlayNative, type SourceMode } from '../lib/player-source'

interface PlayerState {
  queue: Track[]
  /** Order before shuffling, so toggling shuffle off restores it. */
  originalQueue: Track[] | null
  index: number
  current: Track | null
  playing: boolean
  loading: boolean
  currentTime: number
  duration: number
  volume: number
  muted: boolean
  repeat: RepeatMode
  shuffle: boolean
  sourceMode: SourceMode | null
  /** Offset in seconds where the current transcoded stream starts. */
  transcodeStart: number
  bitrate: number
  error: string | null

  playQueue: (tracks: Track[], startIndex?: number) => void
  playTrack: (track: Track) => void
  playAt: (index: number) => void
  toggle: () => void
  next: () => void
  prev: () => void
  seek: (sec: number) => void
  setVolume: (v: number) => void
  toggleMute: () => void
  cycleRepeat: () => void
  toggleShuffle: () => void
  enqueue: (tracks: Track[]) => void
  playNext: (track: Track) => void
  removeFromQueue: (index: number) => void
  clearQueue: () => void
  stopAndClear: () => void
  setBitrate: (kbps: number) => void
  replaceTrack: (track: Track) => void
}

const VOLUME_KEY = 'musicx:volume'
const BITRATE_KEY = 'musicx:transcode-bitrate'

function readBitrate(): number {
  try {
    const n = parseInt(localStorage.getItem(BITRATE_KEY) ?? '', 10)
    if ([128, 192, 256, 320].includes(n)) return n
  } catch {
    /* ignore */
  }
  return 192
}

function readVolume(): number {
  try {
    const n = Number(localStorage.getItem(VOLUME_KEY))
    if (Number.isFinite(n) && n >= 0 && n <= 1) return n
  } catch {
    /* ignore */
  }
  return 1
}

// --- module-level audio engine state (not reactive) ---
let audio: HTMLAudioElement | null = null
let playToken = 0
let pendingStart = 0
let transcodeStart = 0
let wantPlay = false
let fallbackTried = false
let playedReported = false
let lastProgressSentAt = 0
let lastProgressSentPos = -1

export const usePlayer = create<PlayerState>((set, get) => ({
  queue: [],
  originalQueue: null,
  index: -1,
  current: null,
  playing: false,
  loading: false,
  currentTime: 0,
  duration: 0,
  volume: readVolume(),
  muted: false,
  repeat: 'off',
  shuffle: false,
  sourceMode: null,
  transcodeStart: 0,
  bitrate: readBitrate(),
  error: null,

  playQueue: (tracks, startIndex = 0) => {
    const list = tracks.filter(Boolean)
    if (!list.length) return
    const idx = Math.min(Math.max(0, startIndex), list.length - 1)
    flushCurrent()
    set({ queue: list, originalQueue: null, shuffle: false, index: idx })
    startQueueIndex(idx, true)
  },

  playTrack: (track) => {
    const s = get()
    if (s.current?.id === track.id) {
      if (!s.playing) get().toggle()
      return
    }
    flushCurrent()
    set({ queue: [track], originalQueue: null, shuffle: false, index: 0 })
    startQueueIndex(0, true)
  },

  playAt: (index) => {
    const s = get()
    if (index < 0 || index >= s.queue.length) return
    if (index === s.index && s.current) {
      if (!s.playing) get().toggle()
      return
    }
    startQueueIndex(index, true)
  },

  toggle: () => {
    const s = get()
    if (!s.current) {
      if (s.queue.length > 0) startQueueIndex(Math.min(Math.max(s.index, 0), s.queue.length - 1), true)
      return
    }
    if (s.error) {
      startQueueIndex(s.index, true)
      return
    }
    const a = getAudio()
    if (s.playing) {
      wantPlay = false
      a.pause()
      return
    }
    if (!a.src) {
      startQueueIndex(s.index, true)
      return
    }
    wantPlay = true
    void attemptPlay(playToken)
  },

  next: () => {
    const s = get()
    const ni = advanceIndex(s.queue.length, s.index, s.repeat, false)
    if (ni === null) {
      if (s.queue.length > 0 && s.index === s.queue.length - 1 && s.repeat === 'off') {
        // Already at the last track: nothing to advance to.
        return
      }
      return
    }
    startQueueIndex(ni, true)
  },

  prev: () => {
    const s = get()
    if (!s.queue.length) return
    const pi = previousIndex(s.queue.length, s.index, s.currentTime, s.repeat)
    if (pi < 0) return
    if (pi === s.index) {
      get().seek(0)
      return
    }
    startQueueIndex(pi, true)
  },

  seek: (sec) => {
    const s = get()
    const t = s.current
    if (!t) return
    const dur = s.duration > 0 ? s.duration : Math.max(0, sec)
    const target = Math.min(Math.max(0, sec), dur)
    if (s.sourceMode === 'native') {
      const a = getAudio()
      try {
        a.currentTime = target
      } catch {
        /* ignore */
      }
      set({ currentTime: target })
      flushCurrent()
      return
    }
    // Transcoded streams cannot seek server-side, so restart FFmpeg at the requested offset.
    const autoplay = s.playing || wantPlay
    loadTrack(t, { startAt: target, autoplay, forceTranscode: true })
  },

  setVolume: (v) => {
    const vol = Math.min(1, Math.max(0, v))
    const a = getAudio()
    a.volume = vol
    if (vol > 0 && a.muted) a.muted = false
    try {
      localStorage.setItem(VOLUME_KEY, String(vol))
    } catch {
      /* ignore */
    }
    set({ volume: vol, muted: a.muted })
  },

  toggleMute: () => {
    const a = getAudio()
    a.muted = !a.muted
    set({ muted: a.muted })
  },

  cycleRepeat: () => {
    const order: RepeatMode[] = ['off', 'all', 'one']
    const nextMode = order[(order.indexOf(get().repeat) + 1) % order.length]
    set({ repeat: nextMode })
  },

  toggleShuffle: () => {
    const s = get()
    if (s.queue.length <= 1) {
      set({ shuffle: !s.shuffle })
      return
    }
    if (!s.shuffle) {
      const { queue, index } = shuffleAround(s.queue, s.index)
      set({ shuffle: true, originalQueue: s.queue, queue, index })
      return
    }
    const orig = s.originalQueue ?? s.queue
    const cur = s.current
    const idx = cur ? Math.max(0, orig.findIndex((t) => t.id === cur.id)) : 0
    set({ shuffle: false, queue: orig, originalQueue: null, index: idx })
  },

  enqueue: (tracks) => {
    const s = get()
    if (!tracks.length) return
    if (!s.current) {
      get().playQueue(tracks, 0)
      return
    }
    const queue = [...s.queue]
    const add: Track[] = []
    for (const t of tracks) {
      if (!queue.some((q) => q.id === t.id) && !add.some((q) => q.id === t.id)) add.push(t)
    }
    if (!add.length) return
    queue.push(...add)
    let originalQueue = s.originalQueue
    if (originalQueue) {
      originalQueue = [...originalQueue]
      for (const t of add) {
        if (!originalQueue.some((q) => q.id === t.id)) originalQueue.push(t)
      }
    }
    set({ queue, originalQueue })
  },

  playNext: (track) => {
    const s = get()
    if (!s.current) {
      get().playQueue([track], 0)
      return
    }
    if (s.current.id === track.id) return
    const curId = s.current.id
    const insertAfter = (list: Track[], item: Track): { list: Track[]; index: number } => {
      const filtered = list.filter((t) => t.id !== item.id)
      const ci = Math.max(0, filtered.findIndex((t) => t.id === curId))
      filtered.splice(ci + 1, 0, item)
      return { list: filtered, index: ci }
    }
    const q = insertAfter(s.queue, track)
    const originalQueue = s.originalQueue ? insertAfter(s.originalQueue, track).list : null
    set({ queue: q.list, index: q.index, originalQueue })
  },

  removeFromQueue: (index) => {
    const s = get()
    if (index < 0 || index >= s.queue.length) return
    const removed = s.queue[index]
    const queue = s.queue.filter((_, i) => i !== index)
    const originalQueue = s.originalQueue ? s.originalQueue.filter((t) => t.id !== removed.id) : null
    if (index === s.index) {
      if (!queue.length) {
        stopAndReset()
        return
      }
      const newIndex = Math.min(index, queue.length - 1)
      set({ queue, originalQueue, index: newIndex })
      startQueueIndex(newIndex, s.playing || wantPlay)
      return
    }
    set({ queue, originalQueue, index: index < s.index ? s.index - 1 : s.index })
  },

  clearQueue: () => {
    stopAndReset()
  },

  stopAndClear: () => {
    stopAndReset()
  },

  setBitrate: (kbps) => {
    const value = [128, 192, 256, 320].includes(kbps) ? kbps : 192
    try {
      localStorage.setItem(BITRATE_KEY, String(value))
    } catch {
      /* ignore */
    }
    set({ bitrate: value })
    const s = get()
    if (s.current && s.sourceMode === 'transcode') {
      loadTrack(s.current, { startAt: s.currentTime, autoplay: s.playing || wantPlay, forceTranscode: true })
    }
  },

  replaceTrack: (track) => {
    const s = get()
    set({
      current: s.current?.id === track.id ? track : s.current,
      queue: s.queue.map((t) => (t.id === track.id ? track : t)),
      originalQueue: s.originalQueue ? s.originalQueue.map((t) => (t.id === track.id ? track : t)) : null,
    })
  },
}))

// --- engine helpers ---

function sendProgress(trackId: string, positionMs: number) {
  void api(`/tracks/${encodeURIComponent(trackId)}/progress`, {
    method: 'POST',
    json: { position_ms: Math.max(0, Math.round(positionMs)) },
    keepalive: true,
  }).catch(() => {})
}

function sendPlayed(trackId: string, msPlayed: number, completed: boolean) {
  void api(`/tracks/${encodeURIComponent(trackId)}/played`, {
    method: 'POST',
    json: { ms_played: Math.max(0, Math.round(msPlayed)), completed },
    keepalive: true,
  }).catch(() => {})
}

/** Persists the current position when pausing or switching tracks (skips trivially small positions). */
function flushCurrent(completed = false) {
  const s = usePlayer.getState()
  const t = s.current
  if (!t) return
  const posMs = completed ? 0 : Math.round(s.currentTime * 1000)
  if (!completed && posMs < 500) return
  lastProgressSentAt = Date.now()
  lastProgressSentPos = s.currentTime
  sendProgress(t.id, posMs)
}

function stopAndReset() {
  playToken++
  wantPlay = false
  flushCurrent()
  const a = audio
  if (a) {
    a.pause()
    a.removeAttribute('src')
    a.load()
  }
  transcodeStart = 0
  pendingStart = 0
  usePlayer.setState({
    queue: [],
    originalQueue: null,
    index: -1,
    current: null,
    playing: false,
    loading: false,
    currentTime: 0,
    duration: 0,
    sourceMode: null,
    transcodeStart: 0,
    error: null,
  })
  updateMediaSession(null)
}

function startQueueIndex(index: number, autoplay: boolean) {
  const s = usePlayer.getState()
  const track = s.queue[index]
  if (!track) return
  flushCurrent()
  usePlayer.setState({ index })
  loadTrack(track, { startAt: resumePositionSec(track.progress_ms, track.duration_ms), autoplay })
}

function loadTrack(track: Track, opts: { startAt?: number; autoplay?: boolean; forceTranscode?: boolean }) {
  const a = getAudio()
  const token = ++playToken
  const s = usePlayer.getState()
  const startAt = Math.max(0, opts.startAt ?? 0)
  const native = !opts.forceTranscode && canPlayNative(track.format, (mime) => a.canPlayType(mime))
  const mode: SourceMode = native ? 'native' : 'transcode'
  const url = native ? buildStreamUrl(track.id) : buildTranscodeUrl(track.id, startAt, s.bitrate)
  fallbackTried = !native
  playedReported = false
  lastProgressSentAt = 0
  lastProgressSentPos = -1
  pendingStart = native ? startAt : 0
  transcodeStart = native ? 0 : startAt
  wantPlay = opts.autoplay !== false
  usePlayer.setState({
    current: track,
    sourceMode: mode,
    transcodeStart,
    currentTime: startAt,
    duration: track.duration_ms > 0 ? track.duration_ms / 1000 : 0,
    playing: false,
    loading: true,
    error: null,
  })
  updateMediaSession(track)
  a.src = url
  a.load()
  if (wantPlay) void attemptPlay(token)
}

async function attemptPlay(token: number) {
  const a = audio
  if (!a) return
  try {
    await a.play()
    if (token === playToken) usePlayer.setState({ playing: true, loading: false })
  } catch (err) {
    if (token !== playToken) return
    const name = (err as { name?: string } | null)?.name
    if (name === 'AbortError') return
    usePlayer.setState({ playing: false, loading: false })
    if (name === 'NotSupportedError') handleError()
  }
}

function handleEnded() {
  const s = usePlayer.getState()
  const t = s.current
  if (t) {
    lastProgressSentAt = Date.now()
    sendProgress(t.id, 0)
    if (!playedReported) {
      playedReported = true
      sendPlayed(t.id, (s.duration || s.currentTime) * 1000, true)
    }
  }
  const next = advanceIndex(s.queue.length, s.index, s.repeat, true)
  if (next === null) {
    usePlayer.setState({ playing: false, loading: false, currentTime: s.duration })
    return
  }
  if (next === s.index) {
    // repeat-one: replay the same track
    wantPlay = true
    loadTrack(s.queue[next], { startAt: 0, autoplay: true })
    return
  }
  startQueueIndex(next, true)
}

function handleError() {
  const s = usePlayer.getState()
  const t = s.current
  if (!t) return
  if (s.sourceMode === 'native' && !fallbackTried) {
    fallbackTried = true
    loadTrack(t, { startAt: s.currentTime > 0 ? s.currentTime : 0, autoplay: wantPlay, forceTranscode: true })
    return
  }
  usePlayer.setState({ playing: false, loading: false, error: '播放失败：文件可能已丢失，或服务器无法解码该格式' })
}

function reportProgressTick(abs: number, duration: number, trackId: string) {
  const now = Date.now()
  if (now - lastProgressSentAt >= 4000 && Math.abs(abs - lastProgressSentPos) >= 1.5) {
    lastProgressSentAt = now
    lastProgressSentPos = abs
    sendProgress(trackId, abs * 1000)
  }
  if (!playedReported) {
    const threshold = duration > 0 ? Math.min(20, duration * 0.5) : 3
    if (abs >= threshold && abs >= 3) {
      playedReported = true
      sendPlayed(trackId, abs * 1000, false)
    }
  }
}

function getAudio(): HTMLAudioElement {
  if (audio) return audio
  const a = new Audio()
  a.preload = 'auto'
  a.volume = readVolume()
  audio = a

  a.addEventListener('loadedmetadata', () => {
    const s = usePlayer.getState()
    if (pendingStart > 0) {
      const limit = Number.isFinite(a.duration) && a.duration > 0 ? a.duration - 0.3 : pendingStart
      try {
        a.currentTime = Math.min(pendingStart, Math.max(0, limit))
      } catch {
        /* ignore */
      }
      pendingStart = 0
    }
    let dur = s.duration
    if (s.sourceMode === 'native') {
      if (Number.isFinite(a.duration) && a.duration > 0) dur = a.duration
    } else if (!(dur > 0) && Number.isFinite(a.duration) && a.duration > 0) {
      dur = transcodeStart + a.duration
    }
    usePlayer.setState({ duration: dur })
  })

  a.addEventListener('durationchange', () => {
    const s = usePlayer.getState()
    if (!s.current) return
    if (s.sourceMode === 'native' && Number.isFinite(a.duration) && a.duration > 0) {
      usePlayer.setState({ duration: a.duration })
    }
  })

  a.addEventListener('timeupdate', () => {
    const s = usePlayer.getState()
    if (!s.current) return
    let abs = transcodeStart + a.currentTime
    if (s.duration > 0 && abs > s.duration) abs = s.duration
    if (abs < 0) abs = 0
    usePlayer.setState({ currentTime: abs })
    reportProgressTick(abs, s.duration, s.current.id)
  })

  a.addEventListener('playing', () => {
    wantPlay = true
    usePlayer.setState({ playing: true, loading: false, error: null })
  })

  a.addEventListener('waiting', () => {
    if (usePlayer.getState().playing) usePlayer.setState({ loading: true })
  })

  a.addEventListener('pause', () => {
    const s = usePlayer.getState()
    if (!s.playing) return
    wantPlay = false
    usePlayer.setState({ playing: false, loading: false })
    if (a.readyState >= 2) flushCurrent()
  })

  a.addEventListener('ended', () => handleEnded())
  a.addEventListener('error', () => handleError())

  window.addEventListener('pagehide', () => {
    const s = usePlayer.getState()
    if (s.current && s.currentTime > 0.5) flushCurrent()
  })

  initMediaSession()
  return a
}

function updateMediaSession(track: Track | null) {
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return
  try {
    if (!track) {
      navigator.mediaSession.metadata = null
      return
    }
    navigator.mediaSession.metadata = new MediaMetadata({
      title: track.title,
      artist: track.artist_display,
      album: track.album_title,
      artwork: [{ src: `/api/v1/tracks/${encodeURIComponent(track.id)}/cover?size=600`, sizes: '600x600', type: 'image/jpeg' }],
    })
  } catch {
    /* MediaMetadata may be unavailable in some browsers */
  }
}

let mediaSessionReady = false
function initMediaSession() {
  if (mediaSessionReady || typeof navigator === 'undefined' || !('mediaSession' in navigator)) return
  mediaSessionReady = true
  const ms = navigator.mediaSession
  const bind = (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
    try {
      ms.setActionHandler(action, handler)
    } catch {
      /* action unsupported */
    }
  }
  bind('play', () => {
    if (!usePlayer.getState().playing) usePlayer.getState().toggle()
  })
  bind('pause', () => {
    if (usePlayer.getState().playing) usePlayer.getState().toggle()
  })
  bind('previoustrack', () => usePlayer.getState().prev())
  bind('nexttrack', () => usePlayer.getState().next())
  bind('seekto', (details) => {
    if (typeof details.seekTime === 'number') usePlayer.getState().seek(details.seekTime)
  })
}
