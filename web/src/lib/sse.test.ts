import { describe, expect, it } from 'vitest'
import { parseEvents, readStream } from './sse'

describe('parseEvents', () => {
  it('reads several events from one chunk', () => {
    const { events, carry } = parseEvents('event: step\ndata: {"a":1}\n\nevent: answer\ndata: {"b":2}\n\n', '')
    expect(events).toEqual([
      { event: 'step', data: '{"a":1}' },
      { event: 'answer', data: '{"b":2}' },
    ])
    expect(carry).toBe('')
  })

  it('keeps a partial event until the rest arrives', () => {
    const first = parseEvents('event: step\ndata: {"a"', '')
    expect(first.events).toEqual([])
    const second = parseEvents(':1}\n\n', first.carry)
    expect(second.events).toEqual([{ event: 'step', data: '{"a":1}' }])
  })

  it('accepts CRLF line endings', () => {
    const { events } = parseEvents('event: step\r\ndata: {}\r\n\r\n', '')
    expect(events).toEqual([{ event: 'step', data: '{}' }])
  })
})

function streamOf(...chunks: string[]): Response {
  const body = new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(chunk))
      controller.close()
    },
  })
  return new Response(body)
}

describe('readStream', () => {
  it('hands every event over in order across chunk boundaries', async () => {
    const seen: string[] = []
    await readStream(streamOf('event: step\nda', 'ta: 1\n\nevent: answer\ndata: 2\n\n'), (e) => seen.push(`${e.event}:${e.data}`))
    expect(seen).toEqual(['step:1', 'answer:2'])
  })

  it('ends without an answer when the stream is cut', async () => {
    const seen: string[] = []
    await readStream(streamOf('event: step\ndata: 1\n\nevent: ans'), (e) => seen.push(e.event))
    expect(seen).toEqual(['step'])
  })
})
