export type ThemeId = 'warm' | 'ocean' | 'forest' | 'dusk' | 'light'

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
    id: 'warm',
    name: '琥珀暖夜',
    description: '温暖琥珀与深棕夜色',
    dark: true,
    preview: { bg: '#13100d', surface: '#28221b', accent: '#fbbf24', accent2: '#f97316', text: '#f5efe5' },
  },
  {
    id: 'ocean',
    name: '深海蓝调',
    description: '静谧深海与冷蓝光晕',
    dark: true,
    preview: { bg: '#0b1220', surface: '#1d2f4d', accent: '#60bdfa', accent2: '#6366f1', text: '#eef4ff' },
  },
  {
    id: 'forest',
    name: '森林青苔',
    description: '沉静墨绿与森系清新',
    dark: true,
    preview: { bg: '#0c1711', surface: '#1e3529', accent: '#34d399', accent2: '#14b8a6', text: '#f0f7ef' },
  },
  {
    id: 'dusk',
    name: '暮霭紫霞',
    description: '暮色紫罗兰与玫瑰粉',
    dark: true,
    preview: { bg: '#130e1b', surface: '#2d2241', accent: '#c084fc', accent2: '#ec4899', text: '#f7f0fb' },
  },
  {
    id: 'light',
    name: '晨光纸白',
    description: '柔和纸感浅色主题',
    dark: false,
    preview: { bg: '#faf6ef', surface: '#ffffff', accent: '#d9480f', accent2: '#9a3412', text: '#2a2118' },
  },
]

const STORAGE_KEY = 'musicx:theme'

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
  } catch {
    /* ignore storage failures */
  }
  return 'warm'
}

export function applyTheme(id: ThemeId, persist = true): void {
  const theme = getTheme(id)
  const root = document.documentElement
  root.dataset.theme = theme.id
  root.style.colorScheme = theme.dark ? 'dark' : 'light'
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
