// Server-sent events over a fetch() body. EventSource can't POST, so the
// stream is read and split by hand.

export interface StreamEvent {
  event: string
  data: string
}

/** Split complete events out of `carry + chunk`; return the unfinished tail. */
export function parseEvents(chunk: string, carry: string): { events: StreamEvent[]; carry: string } {
  const text = (carry + chunk).replace(/\r\n/g, '\n')
  const blocks = text.split('\n\n')
  const rest = blocks.pop() ?? ''
  const events: StreamEvent[] = []
  for (const block of blocks) {
    let event = 'message'
    const data: string[] = []
    for (const line of block.split('\n')) {
      if (line.startsWith('event:')) event = line.slice(6).trim()
      else if (line.startsWith('data:')) data.push(line.slice(5).trimStart())
    }
    if (data.length) events.push({ event, data: data.join('\n') })
  }
  return { events, carry: rest }
}

/** Read a streamed response to the end, handing each event over in order. */
export async function readStream(
  response: Response,
  onEvent: (event: StreamEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  if (!response.body) return
  const reader = response.body.getReader()
  // Ends a pending read at once, whatever the fetch implementation does on abort.
  signal?.addEventListener('abort', () => void reader.cancel().catch(() => {}))
  const decoder = new TextDecoder()
  let carry = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    const parsed = parseEvents(decoder.decode(value, { stream: true }), carry)
    carry = parsed.carry
    parsed.events.forEach(onEvent)
  }
}
