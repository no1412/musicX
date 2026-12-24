import { create } from 'zustand'
import type { Paged, RandomTracksResponse, Track } from '../lib/types'
import { api, get as fetchJSON, qs } from '../lib/api'
import { advanceIndex, previousIndex, resumePositionSec, shuffled, shuffleAround, type RepeatMode } from '../lib/queue'
import { buildStreamUrl, buildTranscodeUrl, canPlayNative, type SourceMode } from '../lib/player-source'

/** Describes the remaining pages of a filtered/sorted track list for lazy queue loading. */
export interface QueueListSource {
  sort: string
  q: string
  pageSize: number
  /** Next page number to request (1-based). */
  nextPage: number
  total: number
}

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
  /** 0 means "original": follow the source track's own bitrate when transcoding. */
  bitrate: number
  error: string | null
  /** Total tracks available in the active lazy library-wide random queue (null when not lazy). */
  lazyTotal: number | null
  lazyLoading: boolean

  playQueue: (tracks: Track[], startIndex?: number, shuffle?: boolean, listSource?: QueueListSource) => void
  /** Starts a shuffled queue across every accessible track, extending it lazily as playback advances. */
  playRandomLibrary: () => Promise<boolean>
  /** Loads the next page into the active lazy queue (random library or paginated list queue). */
  loadQueueMore: () => Promise<number>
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
const VALID_BITRATES = [128, 192, 256, 320]
const RANDOM_PAGE_SIZE = 50

function readBitrate(): number {
  try {
    const raw = localStorage.getItem(BITRATE_KEY)
    if (raw !== null) {
      const n = parseInt(raw, 10)
      if (n === 0 || VALID_BITRATES.includes(n)) return n
    }
  } catch {
    /* ignore */
  }
  // Default to "original" (follow the source bitrate).
  return 0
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

/** State of the lazily extended, library-wide random queue. */
interface LazyRandomState {
  seed: number
  nextPage: number
  pageSize: number
  total: number
  exclude: string[]
  exhausted: boolean
}

/** State of a lazily extended queue backed by a paginated /tracks listing. */
interface LazyListState {
  sort: string
  q: string
  pageSize: number
  nextPage: number
  total: number
  exhausted: boolean
}

let lazyRandom: LazyRandomState | null = null
let lazyList: LazyListState | null = null
let lazyPromise: Promise<number> | null = null
let lazyGeneration = 0
let lazyRetryAfter = 0
let lastRandomFirstId: string | null = null
let advanceBusy = false

function clearLazy() {
  lazyGeneration++
  lazyRandom = null
  lazyList = null
  lazyPromise = null
  lazyRetryAfter = 0
}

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
  lazyTotal: null,
  lazyLoading: false,

  playQueue: (tracks, startIndex = 0, shuffle = false, listSource) => {
    const list = tracks.filter(Boolean)
    if (!list.length) return
    flushCurrent()
    clearLazy()
    let lazyTotal: number | null = null
    if (listSource && listSource.total > list.length) {
      lazyList = {
        sort: listSource.sort,
        q: listSource.q,
        pageSize: listSource.pageSize > 0 ? listSource.pageSize : RANDOM_PAGE_SIZE,
        nextPage: listSource.nextPage,
        total: listSource.total,
        exhausted: listSource.nextPage <= 0 || list.length >= listSource.total,
      }
      lazyTotal = listSource.total
    }
    if (shuffle) {
      const order = shuffled(list)
      set({ queue: order, originalQueue: list, shuffle: true, index: 0, lazyTotal, lazyLoading: false })
      startQueueIndex(0, true)
      return
    }
    const idx = Math.min(Math.max(0, startIndex), list.length - 1)
    set({ queue: list, originalQueue: null, shuffle: false, index: idx, lazyTotal, lazyLoading: false })
    startQueueIndex(idx, true)
  },

  loadQueueMore: () => loadLazyBatch(),

  playRandomLibrary: async () => {
    const previousFirst = lastRandomFirstId ? [lastRandomFirstId] : []
    const fetchFirst = (exclude: string[]) =>
      fetchJSON<RandomTracksResponse>(
        `/tracks/random${qs({ page: 1, page_size: RANDOM_PAGE_SIZE, exclude: exclude.join(',') })}`,
      )
    let res = await fetchFirst(previousFirst)
    let usedExclude = previousFirst
    if (!res.items.length && previousFirst.length) {
      // Libraries with a single accessible track cannot exclude it; play it again.
      usedExclude = []
      res = await fetchFirst([])
    }
    if (!res.items.length) return false
    const list = res.items.filter(Boolean)
    if (!list.length) return false
    flushCurrent()
    clearLazy()
    const pageSize = res.page_size > 0 ? res.page_size : RANDOM_PAGE_SIZE
    const state: LazyRandomState = {
      seed: res.seed,
      nextPage: 2,
      pageSize,
      total: res.total,
      exclude: usedExclude,
      exhausted: list.length >= res.total || pageSize >= res.total,
    }
    lazyRandom = state
    lastRandomFirstId = list[0].id
    set({
      queue: list,
      originalQueue: null,
      shuffle: true,
      index: 0,
      lazyTotal: res.total,
      lazyLoading: false,
    })
    startQueueIndex(0, true)
    return true
  },

  playTrack: (track) => {
    const s = get()
    if (s.current?.id === track.id) {
      if (!s.playing) get().toggle()
      return
    }
    flushCurrent()
    clearLazy()
    set({ queue: [track], originalQueue: null, shuffle: false, index: 0, lazyTotal: null, lazyLoading: false })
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
    void advanceQueue(false)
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
    if (s.shuffle) {
      if (lazyRandom) {
        // Fix the currently loaded random order in place and stop lazy extension.
        clearLazy()
        const cur = s.current
        const idx = cur ? s.queue.findIndex((t) => t.id === cur.id) : s.index
        set({
          shuffle: false,
          originalQueue: null,
          index: Math.max(0, idx),
          lazyTotal: null,
          lazyLoading: false,
        })
        return
      }
      const orig = s.originalQueue ?? s.queue
      const cur = s.current
      const idx = cur ? Math.max(0, orig.findIndex((t) => t.id === cur.id)) : 0
      set({ shuffle: false, queue: orig, originalQueue: null, index: idx })
      return
    }
    if (s.queue.length <= 1) {
      set({ shuffle: true })
      return
    }
    const { queue, index } = shuffleAround(s.queue, s.index)
    set({ shuffle: true, originalQueue: s.queue, queue, index })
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
    const value = kbps === 0 || VALID_BITRATES.includes(kbps) ? kbps : 0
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
  clearLazy()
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
    lazyTotal: null,
    lazyLoading: false,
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

/** Fetches the next page of the active lazy queue (random library or paginated list) and appends it. */
function loadLazyBatch(): Promise<number> {
  if (!lazyRandom && !lazyList) return Promise.resolve(0)
  if (lazyPromise) return lazyPromise
  const generation = lazyGeneration
  const randomState = lazyRandom
  const listState = randomState ? null : lazyList
  const state = randomState ?? listState
  if (!state || state.exhausted) return Promise.resolve(0)
  if (Date.now() < lazyRetryAfter) return Promise.resolve(0)
  const page = state.nextPage
  usePlayer.setState({ lazyLoading: true })
  const request = (async () => {
    try {
      const res: Paged<Track> | RandomTracksResponse = randomState
        ? await fetchJSON<RandomTracksResponse>(
            `/tracks/random${qs({
              seed: randomState.seed,
              page,
              page_size: randomState.pageSize,
              exclude: randomState.exclude.join(','),
            })}`,
          )
        : await fetchJSON<Paged<Track>>(
            `/tracks${qs({
              page,
              page_size: listState!.pageSize,
              sort: listState!.sort,
              q: listState!.q,
            })}`,
          )
      if (generation !== lazyGeneration) return 0
      if (randomState ? lazyRandom !== randomState : lazyList !== listState) return 0
      const received = res.items.length
      state.nextPage = page + 1
      state.total = res.total
      const current = usePlayer.getState()
      const existing = new Set<string>()
      for (const t of current.queue) existing.add(t.id)
      for (const t of current.originalQueue ?? []) existing.add(t.id)
      const fresh = res.items.filter((t) => t && !existing.has(t.id))
      const totalNow = current.queue.length + fresh.length
      if (fresh.length > 0) {
        if (current.originalQueue) {
          // Shuffled list queue: keep the original order and append a shuffled batch to the play order.
          usePlayer.setState({
            queue: [...current.queue, ...shuffled(fresh)],
            originalQueue: [...current.originalQueue, ...fresh],
            lazyTotal: res.total,
          })
        } else {
          usePlayer.setState({ queue: [...current.queue, ...fresh], lazyTotal: res.total })
        }
      } else {
        usePlayer.setState({ lazyTotal: res.total })
      }
      const pageSize = res.page_size > 0 ? res.page_size : state.pageSize
      if (received === 0 || page * pageSize >= res.total || totalNow >= res.total) {
        state.exhausted = true
      }
      lazyRetryAfter = 0
      return fresh.length
    } catch {
      lazyRetryAfter = Date.now() + 2500
      return -1
    } finally {
      if (generation === lazyGeneration && (randomState ? lazyRandom === randomState : lazyList === listState)) {
        lazyPromise = null
        usePlayer.setState({ lazyLoading: false })
      }
    }
  })()
  lazyPromise = request
  return request
}

async function advanceQueue(auto: boolean) {
  if (advanceBusy) return
  advanceBusy = true
  try {
    const s = usePlayer.getState()
    if (!s.queue.length) return
    if (auto && s.repeat === 'one' && s.index >= 0 && s.index < s.queue.length) {
      // repeat-one: replay the same track
      wantPlay = true
      loadTrack(s.queue[s.index], { startAt: 0, autoplay: true })
      return
    }
    const cur = usePlayer.getState()
    const ni = advanceIndex(cur.queue.length, cur.index, cur.repeat, auto)
    if (ni === null) {
      if (auto) usePlayer.setState({ playing: false, loading: false, currentTime: cur.duration })
      return
    }
    if (ni === cur.index) {
      wantPlay = true
      loadTrack(cur.queue[ni], { startAt: 0, autoplay: true })
      return
    }
    startQueueIndex(ni, true)
  } finally {
    advanceBusy = false
  }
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
  void advanceQueue(true)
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
