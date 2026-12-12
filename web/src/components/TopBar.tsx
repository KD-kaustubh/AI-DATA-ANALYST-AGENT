import type { Theme } from '../hooks/useTheme'
import type { Dataset } from '../state/workspace'
import { BrandMark } from './BrandMark'
import { ThemeToggle } from './ThemeToggle'

interface Props {
  datasets: Dataset[]
  activeId?: string
  onSelect: (localId?: string) => void
  theme: Theme
  onTheme: () => void
}

export function TopBar({ datasets, activeId, onSelect, theme, onTheme }: Props) {
  return (
    <div className="flex items-center gap-2 border-b border-rule bg-sheet px-3 py-1.5 md:hidden">
      <BrandMark compact />
      {datasets.length > 0 && (
        <>
          <label htmlFor="dataset-switch" className="sr-only">
            Dataset
          </label>
          <select
            id="dataset-switch"
            value={activeId ?? 'new'}
            onChange={(event) => onSelect(event.target.value === 'new' ? undefined : event.target.value)}
            className="min-h-11 min-w-0 flex-1 rounded-md border border-rule bg-sheet px-2 text-sm"
          >
            {datasets.map((dataset) => (
              <option key={dataset.localId} value={dataset.localId}>
                {dataset.summary.filename}
              </option>
            ))}
            <option value="new">New dataset…</option>
          </select>
        </>
      )}
      <span className="ml-auto">
        <ThemeToggle theme={theme} onCycle={onTheme} />
      </span>
    </div>
  )
}
