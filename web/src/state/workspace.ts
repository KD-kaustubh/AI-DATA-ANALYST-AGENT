import { useCallback, useEffect, useReducer, useRef } from 'react'
import { ApiError, askStream, createSession, friendlyMessage, health, uploadDataset } from '../lib/api'
import type { AnswerResponse, StepInfo, UploadResponse } from '../lib/types'

export const RESTART_NOTICE = 'The server restarted, so I reloaded your file. Earlier chat context was reset.'

export interface Message {
  id: string
  question: string
  status: 'working' | 'done' | 'error'
  steps: StepInfo[]
  answer?: AnswerResponse
  error?: string
  notice?: string
}

export interface Dataset {
  localId: string
  // Kept so the file can be re-uploaded if the free server restarts.
  file: File
  summary: UploadResponse
  sessionId: string
  messages: Message[]
}

export interface WorkspaceState {
  server: 'waking' | 'ready' | 'down'
  // Which model answers, from /api/health; shown in the rail.
  model?: string
  datasets: Dataset[]
  activeId?: string
  uploading: boolean
  uploadError?: string
}

type Action =
  | { type: 'server'; server: WorkspaceState['server']; model?: string }
  | { type: 'uploading' }
  | { type: 'uploadFailed'; error: string }
  | { type: 'added'; dataset: Dataset }
  | { type: 'select'; localId?: string }
  | { type: 'reloaded'; localId: string; summary: UploadResponse; sessionId: string }
  | { type: 'message'; localId: string; message: Message }
  | { type: 'patch'; localId: string; id: string; patch: Partial<Message> }
  | { type: 'step'; localId: string; id: string; step: StepInfo }

function updateDataset(state: WorkspaceState, localId: string, change: (d: Dataset) => Dataset): WorkspaceState {
  return { ...state, datasets: state.datasets.map((d) => (d.localId === localId ? change(d) : d)) }
}

function updateMessage(state: WorkspaceState, localId: string, id: string, change: (m: Message) => Message): WorkspaceState {
  return updateDataset(state, localId, (d) => ({ ...d, messages: d.messages.map((m) => (m.id === id ? change(m) : m)) }))
}

export function reducer(state: WorkspaceState, action: Action): WorkspaceState {
  switch (action.type) {
    case 'server':
      return { ...state, server: action.server, model: action.model ?? state.model }
    case 'uploading':
      return { ...state, uploading: true, uploadError: undefined }
    case 'uploadFailed':
      return { ...state, uploading: false, uploadError: action.error }
    case 'added':
      return { ...state, uploading: false, datasets: [...state.datasets, action.dataset], activeId: action.dataset.localId }
    case 'select':
      return { ...state, activeId: action.localId }
    case 'reloaded':
      return updateDataset(state, action.localId, (d) => ({ ...d, summary: action.summary, sessionId: action.sessionId }))
    case 'message':
      return updateDataset(state, action.localId, (d) => ({ ...d, messages: [...d.messages, action.message] }))
    case 'patch':
      return updateMessage(state, action.localId, action.id, (m) => ({ ...m, ...action.patch }))
    case 'step':
      return updateMessage(state, action.localId, action.id, (m) => ({ ...m, steps: [...m.steps, action.step] }))
  }
}

let counter = 0
const nextId = (prefix: string) => `${prefix}${++counter}`

export function useWorkspace({ pollMs = 3000, timeoutMs = 90_000 } = {}) {
  const [state, dispatch] = useReducer(reducer, { server: 'waking', datasets: [], uploading: false })
  // Async handlers read the latest datasets without re-creating callbacks.
  const latest = useRef(state)
  useEffect(() => {
    latest.current = state
  })

  useEffect(() => {
    let stopped = false
    const started = Date.now()
    const poll = async () => {
      while (!stopped) {
        try {
          const info = await health()
          if (!stopped) dispatch({ type: 'server', server: 'ready', model: info.model ?? undefined })
          return
        } catch {
          if (Date.now() - started >= timeoutMs) {
            if (!stopped) dispatch({ type: 'server', server: 'down' })
            return
          }
          await new Promise((resolve) => setTimeout(resolve, pollMs))
        }
      }
    }
    void poll()
    return () => {
      stopped = true
    }
  }, [pollMs, timeoutMs])

  const upload = useCallback(async (file: File) => {
    dispatch({ type: 'uploading' })
    try {
      const summary = await uploadDataset(file)
      const { session_id } = await createSession(summary.dataset_id)
      dispatch({ type: 'added', dataset: { localId: nextId('d'), file, summary, sessionId: session_id, messages: [] } })
    } catch (error) {
      dispatch({ type: 'uploadFailed', error: friendlyMessage(error) })
    }
  }, [])

  const loadSample = useCallback(async () => {
    dispatch({ type: 'uploading' })
    try {
      const response = await fetch('/sample-sales.csv')
      if (!response.ok) throw new Error('sample missing')
      const file = new File([await response.blob()], 'sample-sales.csv', { type: 'text/csv' })
      await upload(file)
    } catch {
      dispatch({ type: 'uploadFailed', error: "Couldn't load the sample data. Upload a file instead." })
    }
  }, [upload])

  /** Ask the active dataset a question; resolves false if it failed. */
  const ask = useCallback(async (question: string): Promise<boolean> => {
    const dataset = latest.current.datasets.find((d) => d.localId === latest.current.activeId)
    if (!dataset) return false
    const { localId } = dataset
    const id = nextId('m')
    dispatch({ type: 'message', localId, message: { id, question, status: 'working', steps: [] } })

    let sessionId = dataset.sessionId
    for (let attempt = 0; ; attempt++) {
      try {
        const answer = await askStream(sessionId, question, (step) => dispatch({ type: 'step', localId, id, step }))
        dispatch({ type: 'patch', localId, id, patch: { status: 'done', answer } })
        return true
      } catch (error) {
        const lost = error instanceof ApiError && error.code === 'not_found'
        if (!lost || attempt > 0) {
          dispatch({ type: 'patch', localId, id, patch: { status: 'error', error: friendlyMessage(error) } })
          return false
        }
        // The server restarted and forgot the dataset: upload it again once.
        try {
          const summary = await uploadDataset(dataset.file)
          sessionId = (await createSession(summary.dataset_id)).session_id
          dispatch({ type: 'reloaded', localId, summary, sessionId })
          dispatch({ type: 'patch', localId, id, patch: { notice: RESTART_NOTICE, steps: [] } })
        } catch (reloadError) {
          dispatch({ type: 'patch', localId, id, patch: { status: 'error', error: friendlyMessage(reloadError) } })
          return false
        }
      }
    }
  }, [])

  const select = useCallback((localId?: string) => dispatch({ type: 'select', localId }), [])

  const active = state.datasets.find((d) => d.localId === state.activeId)
  return { state, active, upload, loadSample, ask, select }
}
