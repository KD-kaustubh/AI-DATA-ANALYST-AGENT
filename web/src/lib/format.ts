const numberFormat = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 })

export function formatCell(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—'
  if (typeof value === 'number') return numberFormat.format(value)
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}

export const formatCount = (n: number) => numberFormat.format(n)

export const plural = (n: number, one: string, many = `${one}s`) => `${formatCount(n)} ${n === 1 ? one : many}`

/** One readable line for a tool call's arguments: `group_by=region, aggregations={revenue: mean}`. */
export function describeArguments(args: Record<string, unknown>): string {
  return Object.entries(args)
    .map(([key, value]) => {
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        const inner = Object.entries(value as Record<string, unknown>).map(([k, v]) => `${k}: ${String(v)}`)
        return `${key}={${inner.join(', ')}}`
      }
      return `${key}=${Array.isArray(value) ? value.join(', ') : String(value)}`
    })
    .join(', ')
}

/** Split the `**bold**` runs models like to write out of plain text. */
export function splitBold(text: string): Array<{ text: string; bold: boolean }> {
  return text
    .split(/\*\*(.+?)\*\*/)
    .map((part, index) => ({ text: index % 2 === 1 ? part : part.replaceAll("**", ""), bold: index % 2 === 1 }))
    .filter((part) => part.text)
}
