import { readStream } from './sse'
import type { AnswerResponse, ErrorResponse, HealthResponse, SessionResponse, StepInfo, UploadResponse } from './types'

export const API_URL = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') || 'http://localhost:8000'

export class ApiError extends Error {
  code: string
  status: number
  constructor(code: string, detail: string, status: number) {
    super(detail)
    this.code = code
    this.status = status
  }
}

async function send(path: string, init?: RequestInit): Promise<Response> {
  let response: Response
  try {
    response = await fetch(`${API_URL}${path}`, init)
  } catch {
    throw new ApiError('network', 'Network request failed.', 0)
  }
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as ErrorResponse | null
    throw new ApiError(body?.code ?? 'http_error', body?.detail ?? response.statusText, response.status)
  }
  return response
}

const json = { 'content-type': 'application/json' }

export async function health(): Promise<HealthResponse> {
  return (await send('/api/health')).json()
}

export async function uploadDataset(file: File): Promise<UploadResponse> {
  const form = new FormData()
  form.append('file', file)
  return (await send('/api/datasets', { method: 'POST', body: form })).json()
}

export async function createSession(datasetId: string): Promise<SessionResponse> {
  return (await send('/api/sessions', { method: 'POST', headers: json, body: JSON.stringify({ dataset_id: datasetId }) })).json()
}

// The server sends an event per tool call; a model call is capped at about
// 90 s server-side, so this long without any event means the answer is stuck.
const IDLE_MS = 120_000

/** Ask a question, reporting each tool call as it finishes. */
export async function askStream(
  sessionId: string,
  question: string,
  onStep: (step: StepInfo) => void,
  { idleMs = IDLE_MS }: { idleMs?: number } = {},
): Promise<AnswerResponse> {
  const controller = new AbortController()
  let timer = setTimeout(() => controller.abort(), idleMs)
  const stillAlive = () => {
    clearTimeout(timer)
    timer = setTimeout(() => controller.abort(), idleMs)
  }

  let answer: AnswerResponse | null = null
  let failure: ErrorResponse | null = null
  let status = 0
  try {
    const response = await send(`/api/sessions/${sessionId}/questions/stream`, {
      method: 'POST',
      headers: json,
      body: JSON.stringify({ question }),
      signal: controller.signal,
    })
    status = response.status
    await readStream(response, ({ event, data }) => {
      stillAlive()
      if (event === 'step') onStep(JSON.parse(data))
      else if (event === 'answer') answer = JSON.parse(data)
      else if (event === 'error') failure = JSON.parse(data)
    }, controller.signal)
  } catch (error) {
    // A refusal before streaming (404, 429...) keeps its own code; a drop or
    // a silent stream mid-way is reported below as stream_ended.
    if (error instanceof ApiError && !controller.signal.aborted) throw error
  } finally {
    clearTimeout(timer)
  }
  if (failure) {
    const { code, detail } = failure as ErrorResponse
    throw new ApiError(code, detail, status)
  }
  if (!answer) throw new ApiError('stream_ended', 'The stream ended before the answer arrived.', status)
  return answer
}

const MESSAGES: Record<string, string> = {
  rate_limited: 'The model provider is rate-limiting. Wait a minute and ask again.',
  network: "Can't reach the analyst. Check your connection and try again.",
  stream_ended: 'The connection dropped before the answer arrived. Ask again.',
  provider_unconfigured: 'The analyst has no model provider configured on the server.',
  provider_error: 'The model provider failed to answer. Ask again in a moment.',
  internal_error: 'The analyst hit an unexpected error. Ask again, or rephrase the question.',
  not_found: 'The server lost this file. Upload it again to keep asking.',
}

/** A plain-words explanation of a failure, saying what to do next. */
export function friendlyMessage(error: unknown): string {
  if (error instanceof ApiError) return MESSAGES[error.code] ?? error.message
  return MESSAGES.internal_error
}
