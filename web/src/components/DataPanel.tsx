import { Calendar, Hash, Tag, TriangleAlert, Type, X } from 'lucide-react'
import { formatCount, plural } from '../lib/format'
import type { ChartInfo, ColumnInfo, Row, UploadResponse } from '../lib/types'
import { DataTable } from './DataTable'

export type PanelTab = 'columns' | 'preview' | 'chart'

interface Props {
  summary: UploadResponse
  tab: PanelTab
  onTab: (tab: PanelTab) => void
  chart?: { chart: ChartInfo; rows: Row[] }
  onPickColumn: (name: string) => void
  onClose?: () => void
}

const KIND_ICON = { numeric: Hash, categorical: Tag, date: Calendar } as Record<string, typeof Hash>

function ColumnRow({ column, rows, onPick }: { column: ColumnInfo; rows: number; onPick: () => void }) {
  const Icon = KIND_ICON[column.kind] ?? Type
  const missing = rows ? column.missing_count / rows : 0
  return (
    <li>
      <button
        type="button"
        onClick={onPick}
        className="w-full rounded-md px-3 py-2.5 text-left transition-colors hover:bg-paper"
        aria-label={`${column.name}, ${column.kind}, ${column.missing_count} missing, ${column.unique_count} unique. Ask about this column`}
      >
        <span className="flex items-center gap-2">
          <Icon className="size-3.5 shrink-0 text-graphite" aria-hidden="true" />
          <span className="truncate font-medium">{column.name}</span>
          <span className="ml-auto shrink-0 text-xs text-graphite">{column.kind}</span>
        </span>
        <span className="mt-1.5 flex items-center gap-3">
          <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-highlight" aria-hidden="true">
            <span className="block h-full rounded-full bg-correction" style={{ width: `${Math.max(missing * 100, missing > 0 ? 3 : 0)}%` }} />
          </span>
          <span className={`num w-20 shrink-0 text-right text-xs ${column.missing_count ? 'text-correction' : 'text-graphite'}`}>
            {column.missing_count ? `${formatCount(column.missing_count)} missing` : 'none missing'}
          </span>
          <span className="num w-20 shrink-0 text-right text-xs text-graphite">{formatCount(column.unique_count)} unique</span>
        </span>
      </button>
    </li>
  )
}

export function DataPanel({ summary, tab, onTab, chart, onPickColumn, onClose }: Props) {
  const tabs: Array<[PanelTab, string]> = [
    ['columns', `Columns (${summary.column_count})`],
    ['preview', 'Preview'],
  ]
  if (chart) tabs.push(['chart', 'Chart'])
  return (
    <div className="flex h-full flex-col bg-sheet">
      <div className="flex items-center gap-1 border-b border-rule px-2">
        <div
          role="tablist"
          aria-label="Dataset"
          className="flex flex-1 gap-1"
          onKeyDown={(event) => {
            if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return
            const index = tabs.findIndex(([id]) => id === tab)
            const next = tabs[(index + (event.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length][0]
            onTab(next)
            requestAnimationFrame(() => document.getElementById(`tab-${next}`)?.focus())
          }}
        >
          {tabs.map(([id, label]) => (
            <button
              key={id}
              id={`tab-${id}`}
              role="tab"
              type="button"
              aria-selected={tab === id}
              aria-controls="data-tabpanel"
              tabIndex={tab === id ? 0 : -1}
              onClick={() => onTab(id)}
              className={`min-h-11 border-b-2 px-3 text-sm font-medium transition-colors ${tab === id ? 'border-ink text-ink' : 'border-transparent text-graphite hover:text-ink'}`}
            >
              {label}
            </button>
          ))}
        </div>
        {onClose && (
          <button type="button" onClick={onClose} aria-label="Close data panel" className="inline-flex size-11 items-center justify-center rounded-md text-graphite hover:text-ink">
            <X className="size-5" aria-hidden="true" />
          </button>
        )}
      </div>

      <div role="tabpanel" id="data-tabpanel" aria-labelledby={`tab-${tab}`} className="min-h-0 flex-1 overflow-y-auto p-3">
        {tab === 'columns' && (
          <>
            <p className="px-3 pb-2 text-xs text-graphite">
              {plural(summary.row_count, 'row')}. Pick a column to ask about it.
            </p>
            {summary.warnings.map((warning) => (
              <p key={warning} className="mx-3 mb-2 flex gap-2 rounded-md bg-correction-wash px-3 py-2 text-xs text-correction">
                <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                {warning}
              </p>
            ))}
            <ul className="space-y-0.5">
              {summary.columns.map((column) => (
                <ColumnRow key={column.name} column={column} rows={summary.row_count} onPick={() => onPickColumn(column.name)} />
              ))}
            </ul>
          </>
        )}
        {tab === 'preview' && (
          <div className="space-y-2">
            <p className="text-xs text-graphite">First {summary.preview.length} of {plural(summary.row_count, 'row')}</p>
            <DataTable rows={summary.preview} caption={`First rows of ${summary.filename}`} />
          </div>
        )}
        {tab === 'chart' && chart && (
          <div className="space-y-3">
            <img src={`data:image/png;base64,${chart.chart.image_base64}`} alt={chart.chart.title || 'Chart'} className="chart-img w-full rounded-md" />
            <DataTable rows={chart.rows} caption={chart.chart.title || 'Chart data'} />
          </div>
        )}
      </div>
    </div>
  )
}
