import { describe, expect, it } from 'vitest'
import { suggestQuestions } from './suggestions'
import type { AnswerResponse, ColumnInfo, DatasetSummary } from './types'

function summary(columns: Array<[string, ColumnInfo['kind']]>): DatasetSummary {
  return {
    dataset_id: 'd',
    filename: 'f.csv',
    row_count: 10,
    column_count: columns.length,
    columns: columns.map(([name, kind]) => ({ name, kind, dtype: 'x', missing_count: 0, unique_count: 3 })),
    numeric_columns: columns.filter(([, k]) => k === 'numeric').map(([n]) => n),
    categorical_columns: columns.filter(([, k]) => k === 'categorical').map(([n]) => n),
    datetime_columns: columns.filter(([, k]) => k === 'date').map(([n]) => n),
    warnings: [],
    created_at: '',
  }
}

const sales = summary([
  ['order_date', 'date'],
  ['region', 'categorical'],
  ['revenue', 'numeric'],
  ['units', 'numeric'],
])

describe('suggestQuestions', () => {
  it('writes four starters from the real column names', () => {
    const questions = suggestQuestions(sales, [])
    expect(questions).toHaveLength(4)
    expect(questions).toContain('Average revenue by region')
    expect(questions.join(' ')).toContain('order_date')
  })

  it('works for a dataset with only categorical columns', () => {
    const questions = suggestQuestions(summary([['team', 'categorical'], ['city', 'categorical']]), [])
    expect(questions.length).toBeGreaterThan(0)
    expect(questions.join(' ')).not.toMatch(/undefined/)
  })

  it('never repeats a question already asked', () => {
    const questions = suggestQuestions(sales, ['average revenue by region'])
    expect(questions).not.toContain('Average revenue by region')
  })

  it('offers three follow-ups, including a chart of a table answer', () => {
    const last = {
      chart: null,
      result: { rows: [{ region: 'West', revenue: 1 }] },
    } as unknown as AnswerResponse
    const questions = suggestQuestions(sales, ['x'], last)
    expect(questions).toHaveLength(3)
    expect(questions[0]).toBe('Chart this')
  })

  it('does not offer a chart when the answer already had one', () => {
    const last = { chart: { type: 'bar', title: null, image_base64: '' }, result: { rows: [{ a: 1 }] } } as unknown as AnswerResponse
    expect(suggestQuestions(sales, ['x'], last)).not.toContain('Chart this')
  })

  it('skips identifier columns, where every value is different', () => {
    const data = summary([
      ['order_id', 'categorical'],
      ['region', 'categorical'],
      ['revenue', 'numeric'],
    ])
    data.row_count = 1000
    data.columns[0].unique_count = 1000
    data.columns[1].unique_count = 4
    const questions = suggestQuestions(data, [])
    expect(questions.join(' ')).not.toContain('order_id')
    expect(questions).toContain('Average revenue by region')
  })

  it('never treats a date stored as text as a category', () => {
    const data = summary([
      ['order_date', 'date'],
      ['region', 'categorical'],
      ['revenue', 'numeric'],
    ])
    data.categorical_columns = ['order_date', 'region']
    const questions = suggestQuestions(data, [])
    expect(questions).toContain('Average revenue by region')
    expect(questions.join(' ')).not.toMatch(/by order_date|Which order_date/)
  })
})
