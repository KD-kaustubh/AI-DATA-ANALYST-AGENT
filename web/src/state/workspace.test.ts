import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as api from '../lib/api'
import type { AnswerResponse, UploadResponse } from '../lib/types'
import { RESTART_NOTICE, useWorkspace } from './workspace'

vi.mock('../lib/api', async (original) => {
  const real = await original<typeof import('../lib/api')>()
  return { ...real, health: vi.fn(), uploadDataset: vi.fn(), createSession: vi.fn(), askStream: vi.fn() }
})

const mocked = vi.mocked(api)
const summary = (id: string) => ({ dataset_id: id, filename: 'sales.csv', row_count: 3, columns: [], preview: [] }) as unknown as UploadResponse
const answer = { answer: 'North leads.', steps: [] } as unknown as AnswerResponse
const file = new File(['a,b\n1,2\n'], 'sales.csv')

beforeEach(() => {
  vi.resetAllMocks()
  mocked.health.mockResolvedValue({ status: 'ok', version: '1', provider: null, model: null })
  mocked.uploadDataset.mockResolvedValueOnce(summary('d1')).mockResolvedValueOnce(summary('d2'))
  mocked.createSession.mockResolvedValueOnce({ session_id: 's1' } as never).mockResolvedValueOnce({ session_id: 's2' } as never)
})

async function ready() {
  const hook = renderHook(() => useWorkspace({ pollMs: 5, timeoutMs: 50 }))
  await waitFor(() => expect(hook.result.current.state.server).toBe('ready'))
  return hook
}

describe('useWorkspace', () => {
  it('opens a session for an uploaded file and makes it active', async () => {
    const { result } = await ready()
    await act(() => result.current.upload(file))
    expect(result.current.active?.sessionId).toBe('s1')
    expect(result.current.active?.summary.dataset_id).toBe('d1')
  })

  it('streams steps into the message, then stores the answer', async () => {
    mocked.askStream.mockImplementation(async (_s, _q, onStep) => {
      onStep({ number: 1, tool: 'group_aggregate', arguments: {}, row_count: 1, rows: [], error: null })
      return answer
    })
    const { result } = await ready()
    await act(() => result.current.upload(file))
    await act(() => result.current.ask('Who leads?'))
    const [message] = result.current.active!.messages
    expect(message.steps.map((s) => s.tool)).toEqual(['group_aggregate'])
    expect(message.status).toBe('done')
    expect(message.answer?.answer).toBe('North leads.')
  })

  it('recovers once when the server lost the dataset', async () => {
    mocked.askStream.mockRejectedValueOnce(new api.ApiError('not_found', 'Unknown session', 404)).mockResolvedValueOnce(answer)
    const { result } = await ready()
    await act(() => result.current.upload(file))
    await act(() => result.current.ask('Who leads?'))
    const [message] = result.current.active!.messages
    expect(message.status).toBe('done')
    expect(message.notice).toBe(RESTART_NOTICE)
    expect(result.current.active?.sessionId).toBe('s2')
    expect(mocked.uploadDataset).toHaveBeenLastCalledWith(file)
  })

  it('reports a second loss as an error instead of looping', async () => {
    mocked.askStream.mockRejectedValue(new api.ApiError('not_found', 'Unknown session', 404))
    const { result } = await ready()
    await act(() => result.current.upload(file))
    await act(() => result.current.ask('Who leads?'))
    const [message] = result.current.active!.messages
    expect(message.status).toBe('error')
    expect(mocked.askStream).toHaveBeenCalledTimes(2)
  })

  it('marks the server down when health never answers', async () => {
    mocked.health.mockRejectedValue(new api.ApiError('network', 'x', 0))
    const { result } = renderHook(() => useWorkspace({ pollMs: 5, timeoutMs: 30 }))
    await waitFor(() => expect(result.current.state.server).toBe('down'))
  })
})
