import { useCallback, useEffect, useState } from 'react'

export type ThemeId = 'obsidian' | 'dracula' | 'nord' | 'emerald' | 'light'

export interface ThemeMeta {
  id: ThemeId
  name: string
  bgSwatch: string
  accentSwatch: string
  isLight: boolean
}

export const THEMES: ThemeMeta[] = [
  {
    id: 'obsidian',
    name: 'Obsidian',
    bgSwatch: '#0c0e13',
    accentSwatch: '#6366f1',
    isLight: false
  },
  {
    id: 'dracula',
    name: 'Dracula',
    bgSwatch: '#21222c',
    accentSwatch: '#bd93f9',
    isLight: false
  },
  {
    id: 'nord',
    name: 'Nord',
    bgSwatch: '#2e3440',
    accentSwatch: '#88c0d0',
    isLight: false
  },
  {
    id: 'emerald',
    name: 'Emerald',
    bgSwatch: '#091110',
    accentSwatch: '#10b981',
    isLight: false
  },
  {
    id: 'light',
    name: 'Daylight (Claro)',
    bgSwatch: '#f8fafc',
    accentSwatch: '#4f46e5',
    isLight: true
  }
]

const STORAGE_KEY = 'kalyxdb-theme'
const LEGACY_STORAGE_KEY = 'auradb-theme'

export function isValidThemeId(value: string | null | undefined): value is ThemeId {
  return Boolean(value && THEMES.some((t) => t.id === value))
}

export function getThemeMeta(id: ThemeId): ThemeMeta {
  return THEMES.find((t) => t.id === id) ?? THEMES[0]
}

export function useTheme() {
  const [theme, setThemeState] = useState<ThemeId>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY) ?? localStorage.getItem(LEGACY_STORAGE_KEY)
      return isValidThemeId(saved) ? saved : 'obsidian'
    } catch {
      return 'obsidian'
    }
  })

  const meta = getThemeMeta(theme)

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    document.documentElement.classList.toggle('dark', !meta.isLight)
    try {
      localStorage.setItem(STORAGE_KEY, theme)
    } catch {
      // ignore storage errors
    }
  }, [theme, meta.isLight])

  const setTheme = useCallback((next: ThemeId) => {
    setThemeState(next)
  }, [])

  return {
    theme,
    meta,
    isLight: meta.isLight,
    setTheme,
    themes: THEMES
  }
}
