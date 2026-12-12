import { ChevronRight, LoaderCircle } from 'lucide-react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { useState } from 'react'
import { describeArguments, plural } from '../lib/format'
import type { StepInfo } from '../lib/types'
import { DataTable } from './DataTable'

interface Props {
  steps: StepInfo[]
  live: boolean
  open: boolean
  onToggle: () => void
  highlighted: number[]
}

function StepLine({ step }: { step: StepInfo }) {
  if (step.tool === '(unreadable reply)') {
    return <span className="text-graphite">The model's reply couldn't be read, so it was asked again</span>
  }
  return (
    <span className="min-w-0">
      <span className="font-mono text-xs font-medium">{step.tool}</span>
      {Object.keys(step.arguments).length > 0 && (
        <span className="ml-2 break-words font-mono text-xs text-graphite">{describeArguments(step.arguments)}</span>
      )}
    </span>
  )
}

function Outcome({ step }: { step: StepInfo }) {
  if (step.error) return <span className="shrink-0 text-xs text-correction">refused</span>
  if (step.row_count === null) return null
  return <span className="num shrink-0 text-xs text-graphite">{plural(step.row_count, 'row')}</span>
}

/** The agent's tool calls: live while it works, then folded away. */
export function StepsList({ steps, live, open, onToggle, highlighted }: Props) {
  const reduced = useReducedMotion()
  const [expanded, setExpanded] = useState<number | null>(null)

  if (live) {
    return (
      <ol className="space-y-1.5" aria-live="polite" aria-label="Steps so far">
        {steps.map((step) => (
          <motion.li
            key={step.number}
            initial={reduced ? false : { opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.18, ease: 'easeOut' }}
            className="flex items-baseline gap-3 rounded-md bg-paper px-3 py-2"
          >
            <span className="num w-4 shrink-0 text-xs text-graphite">{step.number}</span>
            <StepLine step={step} />
            <span className="ml-auto"><Outcome step={step} /></span>
          </motion.li>
        ))}
        <li className="flex items-center gap-2 px-3 py-1 text-sm text-graphite">
          <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
          {steps.length === 0 ? 'Choosing which calculation to run' : 'Deciding the next step'}
        </li>
      </ol>
    )
  }

  if (steps.length === 0) return null
  return (
    <div>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="inline-flex min-h-11 items-center gap-1.5 rounded-md text-sm font-medium text-graphite transition-colors hover:text-ink md:min-h-9"
      >
        <ChevronRight className={`size-4 transition-transform duration-200 ${open ? 'rotate-90' : ''}`} aria-hidden="true" />
        How I got this ({plural(steps.length, 'step')})
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.ol
            initial={reduced ? false : { opacity: 0, scale: 0.98 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={reduced ? undefined : { opacity: 0, scale: 0.98 }}
            transition={{ duration: 0.18 }}
            style={{ transformOrigin: 'top left' }}
            className="mt-2 space-y-1.5"
          >
            {steps.map((step) => {
              const lit = highlighted.includes(step.number)
              const isOpen = expanded === step.number
              const canOpen = step.rows.length > 0 || Boolean(step.error)
              return (
                <li
                  key={step.number}
                  data-step={step.number}
                  className={`rounded-md border transition-colors ${lit ? 'border-tick bg-highlight' : 'border-rule bg-paper'}`}
                >
                  <button
                    type="button"
                    disabled={!canOpen}
                    onClick={() => setExpanded(isOpen ? null : step.number)}
                    aria-expanded={canOpen ? isOpen : undefined}
                    className="flex min-h-11 w-full items-baseline gap-3 px-3 py-2 text-left disabled:cursor-default md:min-h-9"
                  >
                    <span className="num w-4 shrink-0 text-xs text-graphite">{step.number}</span>
                    <StepLine step={step} />
                    <span className="ml-auto"><Outcome step={step} /></span>
                  </button>
                  {isOpen && (
                    <div className="space-y-2 px-3 pb-3">
                      {step.error ? (
                        <p className="text-xs text-correction">{step.error}</p>
                      ) : (
                        <DataTable rows={step.rows} limit={10} caption={`Rows returned by step ${step.number}`} />
                      )}
                    </div>
                  )}
                </li>
              )
            })}
          </motion.ol>
        )}
      </AnimatePresence>
    </div>
  )
}
