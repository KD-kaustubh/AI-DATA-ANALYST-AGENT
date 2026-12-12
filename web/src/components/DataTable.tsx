import { formatCell, plural } from '../lib/format'
import type { Row } from '../lib/types'

interface Props {
  rows: Row[]
  limit?: number
  caption?: string
}

export function DataTable({ rows, limit = rows.length, caption }: Props) {
  if (rows.length === 0) return <p className="text-xs text-graphite">No rows.</p>
  const columns = Object.keys(rows[0])
  const shown = rows.slice(0, limit)
  return (
    <div className="max-w-full overflow-x-auto rounded-md border border-rule">
      <table className="num w-full border-collapse text-xs">
        {caption && <caption className="sr-only">{caption}</caption>}
        <thead>
          <tr className="bg-paper">
            {columns.map((column) => (
              <th key={column} scope="col" className="whitespace-nowrap border-b border-rule px-3 py-2 text-left font-semibold">
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {shown.map((row, index) => (
            <tr key={index} className="border-b border-rule last:border-0">
              {columns.map((column) => {
                const value = row[column]
                return (
                  <td key={column} className={`whitespace-nowrap px-3 py-1.5 ${typeof value === 'number' ? 'text-right' : ''}`}>
                    {formatCell(value)}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length > shown.length && (
        <p className="border-t border-rule px-3 py-1.5 text-xs text-graphite">{plural(rows.length - shown.length, 'more row')} not shown</p>
      )}
    </div>
  )
}
