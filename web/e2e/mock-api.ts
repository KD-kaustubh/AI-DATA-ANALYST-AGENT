import type { Page, Route } from '@playwright/test'

// A fake API at http://api.test, scripted per test. Shapes follow
// src/analyst/api/schemas.py.

const API = 'http://api.test/api'

const columns = [
  ['order_id', 'categorical', 1000],
  ['order_date', 'date', 341],
  ['region', 'categorical', 4],
  ['product', 'categorical', 6],
  ['units', 'numeric', 38],
  ['revenue', 'numeric', 892],
] as const

export const upload = {
  dataset_id: 'd1',
  filename: 'sample-sales.csv',
  row_count: 1000,
  column_count: columns.length,
  columns: columns.map(([name, kind, unique]) => ({ name, kind, dtype: 'x', missing_count: name === 'revenue' ? 12 : 0, unique_count: unique })),
  numeric_columns: ['units', 'revenue'],
  categorical_columns: ['order_id', 'order_date', 'region', 'product'],
  datetime_columns: [],
  warnings: [],
  created_at: '2026-12-11T00:00:00',
  preview: [
    { order_id: 'A0001', order_date: '2025-08-08', region: 'South', product: 'Notebook pack', units: 12, revenue: 116.64 },
    { order_id: 'A0002', order_date: '2025-11-12', region: 'South', product: 'Office chair', units: 8, revenue: 1285.2 },
  ],
}

const regionRows = [
  { region: 'East', revenue_mean: 982.87 },
  { region: 'West', revenue_mean: 1276.72 },
]

const step = (number: number, tool: string, rows = regionRows) => ({
  number,
  tool,
  arguments: { group_by: 'region', aggregations: { revenue: 'mean' } },
  row_count: rows.length,
  rows,
  error: null,
})

function answer(question: string, text: string, extra: Record<string, unknown> = {}) {
  return {
    question,
    answer: text,
    kind: 'answer',
    dataset_id: 'd1',
    session_id: 's1',
    tools_used: ['group_aggregate'],
    steps: [step(1, 'group_aggregate')],
    result: { rows: regionRows },
    grounding: { is_grounded: true, checked: ['1,276.72'], unsupported: [], sources: { '1,276.72': [1] } },
    chart: null,
    ...extra,
  }
}

// A 1x1 PNG, enough for an <img> to load.
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='

export const replies = {
  verified: (q: string) => ({ steps: [step(1, 'group_aggregate')], answer: answer(q, 'West leads with 1,276.72 average revenue.') }),
  flagged: (q: string) => ({
    steps: [step(1, 'group_aggregate')],
    answer: answer(q, 'West leads with 1,276.72, about 41% more.', {
      grounding: { is_grounded: false, checked: ['1,276.72', '41'], unsupported: ['41'], sources: { '1,276.72': [1] } },
    }),
  }),
  chart: (q: string) => ({
    steps: [step(1, 'create_chart')],
    answer: answer(q, 'The chart shows West ahead at 1,276.72.', {
      tools_used: ['create_chart'],
      steps: [step(1, 'create_chart')],
      chart: { type: 'bar', title: 'Revenue by region', image_base64: PNG },
    }),
  }),
  fromHistory: (q: string) => ({
    answer: answer(q, 'South is lowest at about 193,209.', { tools_used: [], steps: [], result: null, grounding: null }),
  }),
  rateLimited: () => ({ error: { code: 'rate_limited', detail: 'slow down' } }),
  cut: () => ({ steps: [step(1, 'group_aggregate')], cut: true }),
  lost: () => ({ lost: true }),
}

type Reply = { steps?: unknown[]; answer?: unknown; error?: unknown; cut?: boolean; lost?: boolean }

interface Options {
  healthFailures?: number
  replies?: Array<(question: string) => Reply>
  delayMs?: number
}

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body), headers: { 'access-control-allow-origin': '*' } })

export async function mockApi(page: Page, { healthFailures = 0, replies: script = [], delayMs = 0 }: Options = {}) {
  let failures = healthFailures
  let sessions = 0
  const asked: string[] = []

  await page.route(`${API}/**`, async (route) => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    if (request.method() === 'OPTIONS') {
      return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } })
    }
    if (path === '/api/health') {
      if (failures-- > 0) return route.abort('connectionrefused')
      return json(route, { status: 'ok', version: '0.1.0', provider: 'groq', model: 'test-model' })
    }
    if (path === '/api/datasets') return json(route, upload, 201)
    if (path === '/api/sessions') return json(route, { session_id: `s${++sessions}`, dataset_id: 'd1', created_at: '', turn_count: 0 }, 201)
    if (path.endsWith('/questions/stream')) {
      const question = (request.postDataJSON() as { question: string }).question
      asked.push(question)
      const reply = (script.shift() ?? replies.verified)(question)
      if (delayMs) await new Promise((resolve) => setTimeout(resolve, delayMs))
      if (reply.lost) return json(route, { code: 'not_found', detail: 'Unknown session' }, 404)
      const events = (reply.steps ?? []).map((s) => `event: step\ndata: ${JSON.stringify(s)}\n\n`)
      if (reply.answer) events.push(`event: answer\ndata: ${JSON.stringify(reply.answer)}\n\n`)
      if (reply.error) events.push(`event: error\ndata: ${JSON.stringify(reply.error)}\n\n`)
      return route.fulfill({ status: 200, contentType: 'text/event-stream', body: events.join(''), headers: { 'access-control-allow-origin': '*' } })
    }
    return json(route, { code: 'not_found', detail: 'no mock' }, 404)
  })
  return { asked }
}
