import { Table2 } from 'lucide-react'
import type { UploadResponse } from '../lib/types'
import { NumberTicker } from './NumberTicker'

export function DatasetHeader({ summary, onOpenData }: { summary: UploadResponse; onOpenData: () => void }) {
  return (
    <header className="flex items-center gap-3 border-b border-rule bg-paper px-4 py-3 md:px-8">
      <div className="min-w-0">
        <h1 className="truncate font-semibold">{summary.filename}</h1>
        <p className="text-xs text-graphite">
          <NumberTicker key={summary.dataset_id} value={summary.row_count} /> rows, {summary.column_count} columns
        </p>
      </div>
      <button
        type="button"
        onClick={onOpenData}
        className="ml-auto inline-flex min-h-11 items-center gap-2 rounded-md border border-rule bg-sheet px-3 text-sm font-medium wide:hidden"
      >
        <Table2 className="size-4" aria-hidden="true" />
        Data
      </button>
    </header>
  )
}
