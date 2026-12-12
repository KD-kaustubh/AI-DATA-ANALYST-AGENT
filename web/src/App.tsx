import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { useEffect, useRef, useState } from 'react'
import { Composer } from './components/Composer'
import { Conversation } from './components/Conversation'
import { DataPanel, type PanelTab } from './components/DataPanel'
import { DatasetHeader } from './components/DatasetHeader'
import { EmptyState } from './components/EmptyState'
import { Rail } from './components/Rail'
import { TopBar } from './components/TopBar'
import { WakeScreen } from './components/WakeScreen'
import { useMediaQuery } from './hooks/useMediaQuery'
import { useTheme } from './hooks/useTheme'
import type { ChartInfo, Row } from './lib/types'
import { useWorkspace } from './state/workspace'

// Puts a failed question back in its own dataset's box, unless something new was typed there.
const keepQuestion = (localId: string, question: string) => (drafts: Record<string, string>) => ({
  ...drafts,
  [localId]: drafts[localId] || question,
})

interface PanelState {
  open: boolean
  tab: PanelTab
  chart?: { chart: ChartInfo; rows: Row[] }
}

export default function App() {
  const { state, active, upload, loadSample, ask, select } = useWorkspace()
  const { theme, cycle } = useTheme()
  const wide = useMediaQuery('(min-width: 1100px)')
  const desktop = useMediaQuery('(min-width: 768px)')
  const reduced = useReducedMotion()
  // One draft per dataset, so a question never lands in another file's box.
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const draft = (active && drafts[active.localId]) || ''
  const setDraft = (value: string) => {
    if (active) setDrafts((all) => ({ ...all, [active.localId]: value }))
  }
  const [panel, setPanel] = useState<PanelState>({ open: false, tab: 'columns' })
  const composer = useRef<HTMLTextAreaElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)

  const busy = active?.messages.at(-1)?.status === 'working'

  // A different dataset starts with its own panel.
  const [shownId, setShownId] = useState(active?.localId)
  if (shownId !== active?.localId) {
    setShownId(active?.localId)
    setPanel({ open: false, tab: 'columns' })
  }

  const overlayOpen = Boolean(active) && !wide && panel.open
  useEffect(() => {
    if (!overlayOpen) return
    const opener = document.activeElement as HTMLElement | null
    panelRef.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus()
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPanel((p) => ({ ...p, open: false }))
      if (event.key !== 'Tab' || !panelRef.current) return
      // Keep keyboard focus inside the open panel.
      const items = [...panelRef.current.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], [tabindex="0"]')]
      const first = items[0]
      const last = items.at(-1)
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last?.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first?.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      opener?.focus()
    }
  }, [overlayOpen])

  const onAsk = async (question: string) => {
    if (!active) return
    const { localId } = active
    setDraft('')
    const ok = await ask(question)
    // Keep the question so it can be sent again after a failure.
    if (!ok) setDrafts(keepQuestion(localId, question))
  }

  // A starter question from the landing page: load the sample, then ask it.
  const pending = useRef<string>(undefined)
  const onTry = (question: string) => {
    pending.current = question
    void loadSample()
  }
  const activeId = active?.localId
  useEffect(() => {
    const question = pending.current
    if (!activeId || !question) return
    pending.current = undefined
    void ask(question).then((ok) => {
      if (!ok) setDrafts(keepQuestion(activeId, question))
    })
  }, [activeId, ask])

  const onPickColumn = (name: string) => {
    setDraft(`Tell me about ${name}`)
    if (!wide) setPanel((p) => ({ ...p, open: false }))
    requestAnimationFrame(() => composer.current?.focus())
  }

  const onEnlarge = (chart: ChartInfo, rows: Row[]) => setPanel({ open: true, tab: 'chart', chart: { chart, rows } })

  const panelBody = active && (
    <DataPanel
      summary={active.summary}
      tab={panel.tab}
      onTab={(tab) => setPanel((p) => ({ ...p, tab }))}
      chart={panel.chart}
      onPickColumn={onPickColumn}
      onClose={wide ? undefined : () => setPanel((p) => ({ ...p, open: false }))}
    />
  )

  let main
  if (state.server !== 'ready') {
    main = <WakeScreen down={state.server === 'down'} />
  } else if (!active) {
    main = (
      <EmptyState
        onFile={(file) => {
          pending.current = undefined
          void upload(file)
        }}
        onSample={() => {
          pending.current = undefined
          void loadSample()
        }}
        onTry={onTry} uploading={state.uploading} error={state.uploadError} />
    )
  } else {
    main = (
      <>
        <DatasetHeader summary={active.summary} onOpenData={() => setPanel((p) => ({ ...p, open: true }))} />
        <div className="min-h-0 flex-1 overflow-y-auto">
          <Conversation dataset={active} onAsk={onAsk} onEnlarge={onEnlarge} />
        </div>
        <div className="mx-auto w-full max-w-3xl px-4 pt-2 pb-4 md:px-8">
          <Composer
            ref={composer}
            value={draft}
            onChange={setDraft}
            onSubmit={onAsk}
            disabled={busy}
            placeholder={`Ask about ${active.summary.filename}`}
          />
        </div>
      </>
    )
  }

  return (
    <div className="flex h-full overflow-hidden">
      <Rail datasets={state.datasets} activeId={state.activeId} onSelect={select} model={state.model} theme={theme} onTheme={cycle} />
      <main className="flex min-w-0 flex-1 flex-col">
        <TopBar datasets={state.datasets} activeId={state.activeId} onSelect={select} theme={theme} onTheme={cycle} />
        {main}
      </main>

      {active && wide && (
        <aside aria-label="Dataset details" className="w-[360px] shrink-0 border-l border-rule">
          {panelBody}
        </aside>
      )}

      <AnimatePresence>
        {overlayOpen && (
          <>
            <motion.div
              key="backdrop"
              className="fixed inset-0 z-30 bg-ink/30"
              initial={reduced ? false : { opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={reduced ? undefined : { opacity: 0 }}
              transition={{ duration: 0.18 }}
              onClick={() => setPanel((p) => ({ ...p, open: false }))}
            />
            <motion.div
              key="panel"
              ref={panelRef}
              role="dialog"
              aria-modal="true"
              aria-label="Dataset details"
              className={
                desktop
                  ? 'fixed inset-y-0 right-0 z-40 w-[380px] max-w-full border-l border-rule shadow-xl'
                  : 'fixed inset-x-0 bottom-0 z-40 h-[85dvh] overflow-hidden rounded-t-[14px] border-t border-rule shadow-xl'
              }
              initial={reduced ? false : desktop ? { x: '100%' } : { y: '100%' }}
              animate={desktop ? { x: 0 } : { y: 0 }}
              exit={reduced ? undefined : desktop ? { x: '100%' } : { y: '100%' }}
              transition={{ duration: 0.24, ease: [0.32, 0.72, 0, 1] }}
            >
              {panelBody}
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  )
}
