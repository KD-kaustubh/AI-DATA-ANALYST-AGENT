import { Monitor, Moon, Sun } from 'lucide-react'
import type { Theme } from '../hooks/useTheme'

const ICONS = { system: Monitor, light: Sun, dark: Moon }
const NEXT = { system: 'light', light: 'dark', dark: 'system' } as const

export function ThemeToggle({ theme, onCycle, showLabel = false }: { theme: Theme; onCycle: () => void; showLabel?: boolean }) {
  const Icon = ICONS[theme]
  return (
    <button
      type="button"
      onClick={onCycle}
      aria-label={`Theme: ${theme}. Switch to ${NEXT[theme]}`}
      className="inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-md px-2 text-sm text-graphite transition-colors hover:bg-rule/60 hover:text-ink"
    >
      <Icon className="size-4.5" aria-hidden="true" />
      {showLabel && <span>{theme[0].toUpperCase() + theme.slice(1)} theme</span>}
    </button>
  )
}
