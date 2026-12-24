import { create } from 'zustand'
import type { Track } from '../lib/types'
import { applyTheme, getStoredTheme, getTheme, type ThemeId } from '../lib/theme'
import {
  getStoredTrackDetailFontSize,
  getStoredTrackDetailLayout,
  saveTrackDetailFontSize,
  saveTrackDetailLayout,
  type TrackDetailFontSize,
  type TrackDetailLayout,
} from '../lib/detailLayout'

export type ToastKind = 'info' | 'success' | 'error'

export interface Toast {
  id: number
  kind: ToastKind
  message: string
}

interface UIState {
  toasts: Toast[]
  toast: (message: string, kind?: ToastKind) => void
  dismissToast: (id: number) => void
  sidebarOpen: boolean
  setSidebarOpen: (open: boolean) => void
  lyricsOpen: boolean
  setLyricsOpen: (open: boolean) => void
  queueOpen: boolean
  setQueueOpen: (open: boolean) => void
  pickerTrack: Track | null
  openPicker: (track: Track | null) => void
  /** Fullscreen immersive "now playing" experience. */
  immersiveOpen: boolean
  setImmersiveOpen: (open: boolean) => void
  theme: ThemeId
  setTheme: (theme: ThemeId) => void
  trackDetailLayout: TrackDetailLayout
  setTrackDetailLayout: (layout: TrackDetailLayout) => void
  trackDetailFontSize: TrackDetailFontSize
  setTrackDetailFontSize: (size: TrackDetailFontSize) => void
}

let toastSeq = 0

export const useUI = create<UIState>((set, get) => ({
  toasts: [],
  toast: (message, kind = 'info') => {
    const id = ++toastSeq
    set({ toasts: [...get().toasts.slice(-3), { id, kind, message }] })
    window.setTimeout(() => get().dismissToast(id), kind === 'error' ? 5000 : 3000)
  },
  dismissToast: (id) => set({ toasts: get().toasts.filter((t) => t.id !== id) }),
  sidebarOpen: false,
  setSidebarOpen: (open) => set({ sidebarOpen: open }),
  lyricsOpen: false,
  setLyricsOpen: (open) => set({ lyricsOpen: open, queueOpen: open ? false : get().queueOpen }),
  queueOpen: false,
  setQueueOpen: (open) => set({ queueOpen: open, lyricsOpen: open ? false : get().lyricsOpen }),
  pickerTrack: null,
  openPicker: (track) => set({ pickerTrack: track }),
  immersiveOpen: false,
  setImmersiveOpen: (open) =>
    set(open ? { immersiveOpen: true, lyricsOpen: false, queueOpen: false, sidebarOpen: false } : { immersiveOpen: false }),
  theme: getStoredTheme(),
  setTheme: (theme) => {
    applyTheme(theme)
    set({ theme })
    get().toast(`已切换主题：${getTheme(theme).name}`, 'success')
  },
  trackDetailLayout: getStoredTrackDetailLayout(),
  setTrackDetailLayout: (layout) => {
    saveTrackDetailLayout(layout)
    set({ trackDetailLayout: layout })
  },
  trackDetailFontSize: getStoredTrackDetailFontSize(),
  setTrackDetailFontSize: (size) => {
    saveTrackDetailFontSize(size)
    set({ trackDetailFontSize: size })
  },
}))
