import { useEffect, useRef } from 'react'
import { suggestQuestions } from '../lib/suggestions'
import type { ChartInfo, Row } from '../lib/types'
import type { Dataset } from '../state/workspace'
import { AnswerBlock } from './AnswerBlock'
import { Suggestions } from './Suggestions'

interface Props {
  dataset: Dataset
  onAsk: (question: string) => void
  onEnlarge: (chart: ChartInfo, rows: Row[]) => void
}

export function Conversation({ dataset, onAsk, onEnlarge }: Props) {
  const end = useRef<HTMLDivElement>(null)
  const { messages, summary } = dataset
  const last = messages.at(-1)
  const busy = last?.status === 'working'
  const asked = messages.map((m) => m.question)

  useEffect(() => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    end.current?.scrollIntoView({ block: 'end', behavior: reduced ? 'auto' : 'smooth' })
  }, [messages.length, last?.steps.length, last?.status])

  if (messages.length === 0) {
    return (
      <div className="mx-auto w-full max-w-3xl space-y-4 px-4 py-8 md:px-8">
        <h2 className="text-lg font-semibold tracking-tight">What do you want to know about {summary.filename}?</h2>
        <p className="max-w-[60ch] text-graphite">
          Ask in plain words. Each answer shows the calculations behind it, and every number is checked against them.
        </p>
        <Suggestions questions={suggestQuestions(summary, [])} onPick={onAsk} label="Suggested questions" />
      </div>
    )
  }

  return (
    <div className="mx-auto w-full max-w-3xl space-y-8 px-4 py-6 md:px-8">
      {messages.map((message) => (
        <AnswerBlock key={message.id} message={message} onRetry={onAsk} onEnlarge={onEnlarge} busy={busy} />
      ))}
      {last?.status === 'done' && last.answer && (
        <Suggestions questions={suggestQuestions(summary, asked, last.answer)} onPick={onAsk} label="Follow-up questions" />
      )}
      <div ref={end} />
    </div>
  )
}
