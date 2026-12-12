import { ChartColumn, Download, Maximize2, Table2 } from 'lucide-react'
import { useState } from 'react'
import type { ChartInfo, Row } from '../lib/types'
import { DataTable } from './DataTable'

interface Props {
  chart: ChartInfo
  rows: Row[]
  onEnlarge: () => void
}

const fileName = (title: string | null) => `${(title || 'chart').replace(/[^\w-]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'chart'}.png`

export function ChartCard({ chart, rows, onEnlarge }: Props) {
  const [asTable, setAsTable] = useState(false)
  const src = `data:image/png;base64,${chart.image_base64}`
  const title = chart.title || 'Chart'
  const tool = 'inline-flex min-h-11 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-graphite transition-colors hover:bg-rule/60 hover:text-ink md:min-h-9'
  return (
    <figure className="max-w-2xl overflow-hidden rounded-[10px] border border-rule bg-sheet">
      <div className="p-3">
        {asTable ? <DataTable rows={rows} caption={title} /> : <img src={src} alt={title} className="chart-img w-full rounded-md" />}
      </div>
      <figcaption className="flex flex-wrap items-center gap-1 border-t border-rule px-2 py-1">
        <span className="mr-auto px-1.5 text-xs text-graphite">{title}</span>
        <button type="button" className={tool} onClick={() => setAsTable(!asTable)} aria-pressed={asTable}>
          {asTable ? <ChartColumn className="size-3.5" aria-hidden="true" /> : <Table2 className="size-3.5" aria-hidden="true" />}
          {asTable ? 'View as chart' : 'View as table'}
        </button>
        <button type="button" className={tool} onClick={onEnlarge}>
          <Maximize2 className="size-3.5" aria-hidden="true" />
          Enlarge
        </button>
        <a className={tool} href={src} download={fileName(chart.title)}>
          <Download className="size-3.5" aria-hidden="true" />
          Download PNG
        </a>
      </figcaption>
    </figure>
  )
}
