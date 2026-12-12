import { CircleAlert, CircleHelp, Info, RotateCcw } from 'lucide-react'
import { useState } from 'react'
import type { Message } from '../state/workspace'
import type { ChartInfo, Row } from '../lib/types'
import { ChartCard } from './ChartCard'
import { FigureText } from './FigureText'
import { StepsList } from './StepsList'
import { VerdictPill } from './VerdictPill'

interface Props {
  message: Message
  onRetry: (question: string) => void
  onEnlarge: (chart: ChartInfo, rows: Row[]) => void
  busy: boolean
}

export function AnswerBlock({ message, onRetry, onEnlarge, busy }: Props) {
  const [stepsOpen, setStepsOpen] = useState(false)
  const [traced, setTraced] = useState<number[]>([])
  const answer = message.answer

  return (
    <article className="space-y-3" aria-label={`Answer to: ${message.question}`}>
      <div className="flex justify-end">
        <p className="max-w-[85%] rounded-[10px] bg-ink px-4 py-2.5 text-sheet [overflow-wrap:anywhere]">{message.question}</p>
      </div>

      <div className="space-y-3 rounded-[10px] border border-rule bg-sheet p-4 md:p-5" aria-live="polite" aria-busy={message.status === 'working'}>
        {message.notice && (
          <p className="flex items-center gap-2 text-xs text-graphite">
            <RotateCcw className="size-3.5" aria-hidden="true" />
            {message.notice}
          </p>
        )}

        {message.status === 'working' && (
          <StepsList steps={message.steps} live open onToggle={() => {}} highlighted={[]} />
        )}

        {message.status === 'error' && (
          <div role="alert" className="flex flex-wrap items-center gap-3 rounded-md bg-correction-wash px-3 py-2.5 text-sm text-correction">
            <CircleAlert className="size-4 shrink-0" aria-hidden="true" />
            <span className="mr-auto">{message.error}</span>
            <button
              type="button"
              disabled={busy}
              onClick={() => onRetry(message.question)}
              className="min-h-11 rounded-md px-2 font-medium underline underline-offset-4 disabled:opacity-50 md:min-h-8"
            >
              Ask again
            </button>
          </div>
        )}

        {answer && (
          <>
            {answer.kind === 'clarification' && (
              <p className="flex items-center gap-1.5 text-xs font-medium text-graphite">
                <CircleHelp className="size-3.5" aria-hidden="true" />
                The analyst needs more detail
              </p>
            )}
            <div className={answer.kind === 'incomplete' ? 'text-graphite' : ''}>
              <FigureText
                text={answer.answer}
                grounding={answer.grounding}
                steps={answer.steps}
                onTrace={(numbers) => {
                  setTraced(numbers)
                  if (numbers.length) setStepsOpen(true)
                }}
              />
            </div>
            <VerdictPill grounding={answer.grounding} />
            {answer.kind === 'answer' && answer.steps.length === 0 && (
              <p className="flex items-center gap-1.5 text-xs text-graphite">
                <Info className="size-3.5 shrink-0" aria-hidden="true" />
                No calculation ran for this answer, so its numbers were not checked.
              </p>
            )}
            {answer.chart && (
              <ChartCard
                chart={answer.chart}
                rows={answer.result?.rows ?? []}
                onEnlarge={() => onEnlarge(answer.chart!, answer.result?.rows ?? [])}
              />
            )}
            <StepsList steps={answer.steps} live={false} open={stepsOpen} onToggle={() => setStepsOpen(!stepsOpen)} highlighted={traced} />
          </>
        )}
      </div>
    </article>
  )
}
