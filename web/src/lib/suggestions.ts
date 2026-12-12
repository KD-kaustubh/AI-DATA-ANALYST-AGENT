import type { AnswerResponse, DatasetSummary } from './types'

export const CHART_THIS = 'Chart this'

// A column where (nearly) every row differs is an identifier; grouping by it
// or ranking it answers nothing.
function isIdentifier(summary: DatasetSummary, name: string): boolean {
  const column = summary.columns.find((c) => c.name === name)
  return Boolean(column && summary.row_count > 20 && column.unique_count >= summary.row_count * 0.9)
}

function candidates(summary: DatasetSummary): string[] {
  const [num, num2] = summary.numeric_columns
  // Dates stored as text are listed as categorical too; they are not categories.
  const dates = new Set([...summary.datetime_columns, ...summary.columns.filter((c) => c.kind === 'date').map((c) => c.name)])
  const [cat, cat2] = summary.categorical_columns.filter((name) => !dates.has(name) && !isIdentifier(summary, name))
  const [date] = [...summary.datetime_columns, ...summary.columns.filter((c) => c.kind === 'date').map((c) => c.name)]
  const list: string[] = []
  if (num && cat) list.push(`Average ${num} by ${cat}`)
  if (num && date) list.push(`Show total ${num} by month of ${date}`)
  if (num) list.push(`Show the distribution of ${num}`)
  if (cat) list.push(`Which ${cat} appears most often?`)
  if (num && cat) list.push(`Which ${cat} has the highest total ${num}?`)
  if (num2 && cat) list.push(`Compare average ${num2} across ${cat}`)
  if (num && num2) list.push(`How are ${num} and ${num2} correlated?`)
  if (cat2) list.push(`Which ${cat2} appears most often?`)
  if (num) list.push(`Summary statistics for ${num}`)
  if (cat && !num) list.push(`How many different ${cat} values are there?`)
  return list
}

/**
 * Questions to offer: four starters on an empty chat, three follow-ups after
 * an answer. Built from the dataset's own columns; nothing asked twice.
 */
export function suggestQuestions(summary: DatasetSummary, asked: string[], last?: AnswerResponse): string[] {
  const seen = new Set(asked.map((q) => q.trim().toLowerCase()))
  const fresh = candidates(summary).filter((q) => !seen.has(q.toLowerCase()))
  if (!last) return fresh.slice(0, 4)

  const followUps: string[] = []
  if (!last.chart && (last.result?.rows?.length ?? 0) > 0) followUps.push(CHART_THIS)
  return [...followUps, ...fresh].slice(0, 3)
}
