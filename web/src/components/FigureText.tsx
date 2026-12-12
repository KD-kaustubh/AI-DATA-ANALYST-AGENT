import { useId } from 'react'
import { markAnswer } from '../lib/figures'
import type { GroundingInfo, StepInfo } from '../lib/types'

interface Props {
  text: string
  grounding: GroundingInfo | null
  steps: StepInfo[]
  onTrace: (steps: number[]) => void
}

/** Answer text with every checked figure marked as verified or flagged. */
export function FigureText({ text, grounding, steps, onTrace }: Props) {
  const segments = markAnswer(text, grounding)
  return (
    <p className="max-w-[70ch] whitespace-pre-line text-base leading-relaxed [overflow-wrap:anywhere]">
      {segments.map((segment, index) => {
        const shown =
          'status' in segment ? (
            <Figure text={segment.text} status={segment.status} stepNumbers={segment.steps} steps={steps} onTrace={onTrace} />
          ) : (
            segment.text
          )
        return segment.bold ? (
          <strong key={index} className="font-semibold">
            {shown}
          </strong>
        ) : (
          <span key={index}>{shown}</span>
        )
      })}
    </p>
  )
}

function Figure({
  text,
  status,
  stepNumbers,
  steps,
  onTrace,
}: {
  text: string
  status: 'verified' | 'flagged'
  stepNumbers: number[]
  steps: StepInfo[]
  onTrace: (steps: number[]) => void
}) {
  const tipId = useId()
  const sources = stepNumbers.map((n) => `step ${n} (${steps.find((s) => s.number === n)?.tool ?? 'tool'})`)
  const tip =
    status === 'flagged'
      ? 'Not found in the computed results'
      : sources.length
        ? `From ${sources.join(' and ')}`
        : 'Matches the computed results'
  return (
    <span className="group relative">
      <button
        type="button"
        aria-describedby={tipId}
        onClick={() => onTrace(stepNumbers)}
        data-figure={status}
        className={`num whitespace-nowrap ${status === 'verified' ? 'figure-verified' : 'figure-flagged'}`}
        onMouseEnter={() => onTrace(stepNumbers)}
        onMouseLeave={() => onTrace([])}
        onFocus={() => onTrace(stepNumbers)}
        onBlur={() => onTrace([])}
      >
        {text}
      </button>
      <span
        id={tipId}
        role="tooltip"
        className="pointer-events-none absolute bottom-full left-1/2 z-20 mb-1.5 hidden w-max max-w-60 -translate-x-1/2 rounded-md bg-ink px-2.5 py-1.5 text-xs text-sheet shadow-sm group-focus-within:block group-hover:block"
      >
        {tip}
      </span>
    </span>
  )
}
