export type TrackDetailLayout = 'classic' | 'lyrics' | 'compact'
export type TrackDetailFontSize = 'sm' | 'md' | 'lg'

export const TRACK_DETAIL_LAYOUTS: { value: TrackDetailLayout; label: string; description: string }[] = [
  { value: 'classic', label: '标准分栏', description: '封面页头，歌词与歌曲信息左右分栏（默认）' },
  { value: 'lyrics', label: '歌词优先', description: '歌词通栏居中放大展示，歌曲信息移到下方' },
  { value: 'compact', label: '紧凑布局', description: '缩小封面、间距与信息栏，适合小屏或高信息密度' },
]

export const TRACK_DETAIL_FONT_SIZES: { value: TrackDetailFontSize; label: string }[] = [
  { value: 'sm', label: '小' },
  { value: 'md', label: '标准' },
  { value: 'lg', label: '大' },
]

const LAYOUT_KEY = 'musicx:track-detail-layout'
const FONT_SIZE_KEY = 'musicx:track-detail-font-size'

export function getStoredTrackDetailLayout(): TrackDetailLayout {
  try {
    const saved = window.localStorage.getItem(LAYOUT_KEY)
    if (saved === 'classic' || saved === 'lyrics' || saved === 'compact') return saved
  } catch {
    /* ignore storage failures */
  }
  return 'classic'
}

export function saveTrackDetailLayout(layout: TrackDetailLayout): void {
  try {
    window.localStorage.setItem(LAYOUT_KEY, layout)
  } catch {
    /* ignore storage failures */
  }
}

export function getStoredTrackDetailFontSize(): TrackDetailFontSize {
  try {
    const saved = window.localStorage.getItem(FONT_SIZE_KEY)
    if (saved === 'sm' || saved === 'md' || saved === 'lg') return saved
  } catch {
    /* ignore storage failures */
  }
  return 'md'
}

export function saveTrackDetailFontSize(size: TrackDetailFontSize): void {
  try {
    window.localStorage.setItem(FONT_SIZE_KEY, size)
  } catch {
    /* ignore storage failures */
  }
}
