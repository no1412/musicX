export type ThemeId = 'dark' | 'light'

export interface ThemeDefinition {
  id: ThemeId
  name: string
  description: string
  dark: boolean
  preview: {
    bg: string
    surface: string
    accent: string
    accent2: string
    text: string
  }
}

export const THEMES: ThemeDefinition[] = [
  {
    id: 'dark',
    name: '深色',
    description: '沉稳深灰背景与蓝色强调色',
    dark: true,
    preview: { bg: '#0f0f12', surface: '#18181b', accent: '#3b82f6', accent2: '#6366f1', text: '#f4f4f5' },
  },
  {
    id: 'light',
    name: '浅色',
    description: '清爽白色卡片与浅灰背景',
    dark: false,
    preview: { bg: '#f4f6fa', surface: '#ffffff', accent: '#2563eb', accent2: '#4f46e5', text: '#0f172a' },
  },
]

const STORAGE_KEY = 'musicx:theme'
const LEGACY_DARK_THEMES = ['warm', 'ocean', 'forest', 'dusk']

export function isThemeId(value: unknown): value is ThemeId {
  return typeof value === 'string' && THEMES.some((theme) => theme.id === value)
}

export function getTheme(id: ThemeId): ThemeDefinition {
  return THEMES.find((theme) => theme.id === id) ?? THEMES[0]
}

export function getStoredTheme(): ThemeId {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY)
    if (isThemeId(saved)) return saved
    if (saved && LEGACY_DARK_THEMES.includes(saved)) {
      // Migrate legacy theme names to the standard dark theme.
      window.localStorage.setItem(STORAGE_KEY, 'dark')
      return 'dark'
    }
  } catch {
    /* ignore storage failures */
  }
  return 'dark'
}

export function applyTheme(id: ThemeId, persist = true): void {
  const theme = getTheme(id)
  const root = document.documentElement
  root.dataset.theme = theme.id
  root.style.colorScheme = theme.dark ? 'dark' : 'light'
  const meta = document.querySelector('meta[name="theme-color"]')
  if (meta) meta.setAttribute('content', theme.preview.bg)
  if (persist) {
    try {
      window.localStorage.setItem(STORAGE_KEY, theme.id)
    } catch {
      /* ignore storage failures */
    }
  }
}

/** Apply the saved theme before the first React render to avoid a flash. */
export function initTheme(): ThemeId {
  const id = getStoredTheme()
  applyTheme(id, false)
  return id
}
