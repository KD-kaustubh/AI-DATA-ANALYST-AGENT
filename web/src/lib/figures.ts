import type { GroundingInfo } from './types'
import { splitBold } from './format'

export type Segment =
  | { text: string }
  | { text: string; status: 'verified' | 'flagged'; steps: number[] }

// The same pattern the server's grounding check uses (src/analyst/grounding.py),
// so a figure is split out exactly as it was checked.
const NUMBER = /-?\d[\d,]*(?:\.\d+)?/g
// Date labels (2025-03, 2025-03-14, 2025-Q1, any hyphen) are not figures.
// "Mar 2025" and "September 2025" too, so the year is not taken for a figure.
const DATE =
  /(?<!\d)\d{4}[-\u2010-\u2013/](?:Q[1-4]|\d{1,2}(?:[-\u2010-\u2013/]\d{1,2})?)(?!\d)|\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+\d{4}(?!\d)/g

/** Split answer text into plain runs and checked figures. */
export function markFigures(text: string, grounding: GroundingInfo | null): Segment[] {
  // Some models space with U+202F, which this typeface draws almost zero-width.
  const answer = text.replace(/\u202f/g, ' ')
  if (!grounding || grounding.checked.length === 0) return [{ text: answer }]
  const checked = new Set(grounding.checked)
  const flagged = new Set(grounding.unsupported)

  const segments: Segment[] = []
  let plain = ''
  let last = 0
  // Blank dates out, keeping positions, so indexes still point into `answer`.
  const masked = answer.replace(DATE, (date) => ' '.repeat(date.length))
  for (const match of masked.matchAll(NUMBER)) {
    const written = match[0]
    if (!checked.has(written)) continue
    // A sentence comma after a figure is part of the match; keep it plain.
    const shown = written.replace(/,+$/, '')
    plain += answer.slice(last, match.index)
    if (plain) segments.push({ text: plain })
    plain = written.slice(shown.length)
    segments.push(
      flagged.has(written)
        ? { text: shown, status: 'flagged', steps: [] }
        : { text: shown, status: 'verified', steps: grounding.sources[written] ?? [] },
    )
    last = match.index + written.length
  }
  plain += answer.slice(last)
  if (plain) segments.push({ text: plain })
  return segments
}

/** Answer text split into bold runs first, then figures, so a figure inside **bold** stays bold. */
export function markAnswer(text: string, grounding: GroundingInfo | null): Array<Segment & { bold: boolean }> {
  return splitBold(text).flatMap((part) => markFigures(part.text, grounding).map((segment) => ({ ...segment, bold: part.bold })))
}
