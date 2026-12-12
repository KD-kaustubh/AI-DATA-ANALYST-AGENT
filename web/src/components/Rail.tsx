import { FileSpreadsheet, Plus } from 'lucide-react'
import type { Theme } from '../hooks/useTheme'
import { formatCount } from '../lib/format'
import type { Dataset } from '../state/workspace'
import { BrandMark } from './BrandMark'
import { ThemeToggle } from './ThemeToggle'

interface Props {
  datasets: Dataset[]
  activeId?: string
  onSelect: (localId?: string) => void
  model?: string
  theme: Theme
  onTheme: () => void
}

export function Rail({ datasets, activeId, onSelect, model, theme, onTheme }: Props) {
  return (
    <nav aria-label="Datasets" className="hidden w-16 shrink-0 flex-col border-r border-rule bg-sheet md:flex wide:w-56">
      <div className="flex h-16 items-center px-4">
        <span className="wide:hidden"><BrandMark compact /></span>
        <span className="hidden wide:block"><BrandMark /></span>
      </div>
      <div className="px-2">
        <button
          type="button"
          onClick={() => onSelect(undefined)}
          aria-label="New dataset"
          className="flex min-h-11 w-full items-center justify-center gap-2 rounded-md border border-rule text-sm font-medium transition-colors hover:border-ink/40 wide:justify-start wide:px-3"
        >
          <Plus className="size-4" aria-hidden="true" />
          <span className="hidden wide:inline">New dataset</span>
        </button>
      </div>
      {datasets.length === 0 && <Guide />}
      <ul className="mt-4 flex-1 space-y-0.5 overflow-y-auto px-2">
        {datasets.map((dataset) => {
          const active = dataset.localId === activeId
          return (
            <li key={dataset.localId}>
              <button
                type="button"
                onClick={() => onSelect(dataset.localId)}
                aria-current={active ? 'true' : undefined}
                aria-label={dataset.summary.filename}
                className={`flex min-h-11 w-full items-center justify-center gap-2.5 rounded-md text-left text-sm transition-colors wide:justify-start wide:px-3 ${active ? 'bg-highlight font-medium' : 'hover:bg-paper'}`}
              >
                <FileSpreadsheet className="size-4 shrink-0 text-graphite" aria-hidden="true" />
                <span className="hidden min-w-0 wide:block">
                  <span className="block truncate">{dataset.summary.filename}</span>
                  <span className="num block text-xs text-graphite">{formatCount(dataset.summary.row_count)} rows</span>
                </span>
              </button>
            </li>
          )
        })}
      </ul>
      <div className="space-y-1 border-t border-rule p-2">
        {model && (
          <p className="hidden truncate px-2 text-xs text-graphite wide:block" title={model}>
            Model: {model}
          </p>
        )}
        <div className="flex justify-center wide:hidden">
          <ThemeToggle theme={theme} onCycle={onTheme} />
        </div>
        <div className="hidden wide:block">
          <ThemeToggle theme={theme} onCycle={onTheme} showLabel />
        </div>
      </div>
    </nav>
  )
}

const CAN_DO = [
  ['Totals and averages', 'by any group'],
  ['Trends over time', 'by month or quarter'],
  ['Filters and rankings', 'top values, sorted rows'],
  ['Summaries', 'spread, correlations'],
  ['Charts', 'bar, line, histogram, scatter, box, heatmap'],
]

/** What the analyst can do, shown in the rail before any file is loaded. */
function Guide() {
  return (
    <div className="mt-4 hidden space-y-3 px-2 wide:block">
      <section className="rounded-[10px] border border-rule border-t-[3px] border-t-tick p-3">
        <h2 className="mb-2 text-sm font-semibold">What it can do</h2>
        <ul className="space-y-2">
          {CAN_DO.map(([what, detail]) => (
            <li key={what} className="text-xs">
              <span className="block font-medium text-ink">{what}</span>
              <span className="text-graphite">{detail}</span>
            </li>
          ))}
        </ul>
      </section>
      <section className="rounded-[10px] border border-rule p-3">
        <h2 className="mb-2 text-sm font-semibold">Tips</h2>
        <ul className="space-y-2 text-xs text-graphite">
          <li>Name the column, e.g. "Average revenue by region".</li>
          <li>Ask follow-ups naturally, e.g. "Which one is lowest?"</li>
          <li>Hover a highlighted number to see the step behind it.</li>
        </ul>
      </section>
    </div>
  )
}
