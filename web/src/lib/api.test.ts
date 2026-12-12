import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, askStream, friendlyMessage, uploadDataset } from './api'

afterEach(() => vi.unstubAllGlobals())

function sse(body: string, status = 200): Response {
  return new Response(body, { status, headers: { 'content-type': 'text/event-stream' } })
}

describe('askStream', () => {
  it('reports steps and resolves with the answer', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => sse('event: step\ndata: {"number":1,"tool":"t"}\n\nevent: answer\ndata: {"answer":"ok"}\n\n')))
    const steps: number[] = []
    const answer = await askStream('s', 'q?', (step) => steps.push(step.number))
    expect(steps).toEqual([1])
    expect(answer.answer).toBe('ok')
  })

  it('rejects with the server code on an error event', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => sse('event: error\ndata: {"code":"rate_limited","detail":"slow down"}\n\n')))
    await expect(askStream('s', 'q?', () => {})).rejects.toMatchObject({ code: 'rate_limited' })
  })

  it('rejects when the stream ends without an answer', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => sse('event: step\ndata: {"number":1}\n\n')))
    await expect(askStream('s', 'q?', () => {})).rejects.toMatchObject({ code: 'stream_ended' })
  })

  it('gives up with stream_ended when the stream goes silent', async () => {
    const silent = new ReadableStream({ start() {} }) // never sends, never closes
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
      init.signal?.addEventListener('abort', () => silent.cancel().catch(() => {}))
      return new Response(silent, { status: 200 })
    }))
    await expect(askStream('s', 'q?', () => {}, { idleMs: 50 })).rejects.toMatchObject({ code: 'stream_ended' })
  })

  it('rejects with not_found on a 404 before streaming', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"code":"not_found","detail":"Unknown session"}', { status: 404 })))
    await expect(askStream('s', 'q?', () => {})).rejects.toMatchObject({ code: 'not_found', status: 404 })
  })
})

describe('uploadDataset', () => {
  it('turns a network failure into a network ApiError', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch') }))
    await expect(uploadDataset(new File(['a'], 'a.csv'))).rejects.toMatchObject({ code: 'network' })
  })
})

describe('friendlyMessage', () => {
  it('explains a rate limit in plain words', () => {
    expect(friendlyMessage(new ApiError('rate_limited', 'x', 429))).toBe('The model provider is rate-limiting. Wait a minute and ask again.')
  })
  it('explains a network failure', () => {
    expect(friendlyMessage(new ApiError('network', 'x', 0))).toBe("Can't reach the analyst. Check your connection and try again.")
  })
  it('passes a dataset problem through', () => {
    expect(friendlyMessage(new ApiError('invalid_dataset', 'The file has no rows.', 400))).toBe('The file has no rows.')
  })
  it('explains a lost session without the server id', () => {
    expect(friendlyMessage(new ApiError('not_found', "No session with id 'abc'.", 404))).toBe(
      'The server lost this file. Upload it again to keep asking.',
    )
  })
})
