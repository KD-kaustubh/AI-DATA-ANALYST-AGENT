import { useCallback, useEffect, useState } from 'react'

export type Theme = 'system' | 'light' | 'dark'
const ORDER: Theme[] = ['system', 'light', 'dark']

function apply(theme: Theme) {
  const dark = theme === 'dark' || (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches)
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
}

export function useTheme() {
  const [theme, setTheme] = useState<Theme>(() => (localStorage.getItem('theme') as Theme | null) ?? 'system')

  useEffect(() => {
    apply(theme)
    localStorage.setItem('theme', theme)
    if (theme !== 'system') return
    const list = window.matchMedia('(prefers-color-scheme: dark)')
    const follow = () => apply('system')
    list.addEventListener('change', follow)
    return () => list.removeEventListener('change', follow)
  }, [theme])

  const cycle = useCallback(() => setTheme((t) => ORDER[(ORDER.indexOf(t) + 1) % ORDER.length]), [])
  return { theme, cycle }
}
