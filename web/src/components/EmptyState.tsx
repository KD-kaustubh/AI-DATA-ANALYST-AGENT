import { CircleCheck, FileSpreadsheet, LoaderCircle, Upload } from 'lucide-react'
import { useRef, useState } from 'react'

const MAX_BYTES = 10 * 1024 * 1024

interface Props {
  onFile: (file: File) => void
  onSample: () => void
  onTry: (question: string) => void
  uploading: boolean
  error?: string
}

function checkFile(file: File): string | null {
  if (!/\.(csv|xlsx)$/i.test(file.name)) return 'Choose a .csv or .xlsx file.'
  if (file.size > MAX_BYTES) return 'That file is over 10 MB. Upload a smaller file.'
  return null
}

// Starter questions for the bundled sample; picking one loads it and asks.
const SAMPLE_QUESTIONS = [
  'Which region brings in the most revenue?',
  'Plot total revenue by month of order_date',
  'Average discount by channel',
  'Which product sells the most units?',
]

export function EmptyState({ onFile, onSample, onTry, uploading, error }: Props) {
  const input = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)
  const [localError, setLocalError] = useState<string | null>(null)

  const take = (file: File | undefined) => {
    if (!file) return
    const problem = checkFile(file)
    setLocalError(problem)
    if (!problem) onFile(file)
  }

  const shownError = localError ?? error
  return (
    <div className="flex-1 overflow-y-auto">
      <div className="flex min-h-full items-center justify-center px-5 py-10 md:px-10">
        <div className="w-full max-w-3xl space-y-8">
          <header className="flex flex-col gap-4 rounded-[10px] border border-rule border-b-[3px] border-b-tick bg-sheet p-5 sm:flex-row sm:items-center md:p-6">
            <svg viewBox="0 0 32 32" className="hidden size-12 shrink-0 sm:block" aria-hidden="true">
              <rect width="32" height="32" rx="7" className="fill-ink" />
              <path d="M8 17.5l5 5L24 10" fill="none" stroke="#45C99B" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <div className="mr-auto space-y-1">
              <h1 className="text-xl font-semibold tracking-tight md:text-2xl">AI Data Analyst</h1>
              <p className="max-w-[56ch] text-sm text-graphite">
                Upload a CSV or Excel file and ask about it in plain English. pandas runs every calculation; the model only
                chooses which one.
              </p>
            </div>
            <span className="inline-flex w-fit shrink-0 items-center gap-1.5 rounded-full bg-highlight px-3 py-1.5 text-xs font-medium text-tick">
              <CircleCheck className="size-3.5" aria-hidden="true" />
              Every figure checked
            </span>
          </header>

          <div className="space-y-3 text-center">
            <h2 className="text-2xl leading-tight font-semibold tracking-tight text-balance md:text-[2rem]">
              Ask a spreadsheet a question. Get an answer you can check.
            </h2>
            <p className="mx-auto max-w-[56ch] text-graphite">
              Every number in the reply is matched against the computed results before you see it.
            </p>
          </div>

          <div
            onDragOver={(event) => {
              event.preventDefault()
              setDragging(true)
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(event) => {
              event.preventDefault()
              setDragging(false)
              take(event.dataTransfer.files[0])
            }}
            className={`rounded-[10px] border-2 border-dashed p-6 transition-colors ${dragging ? 'border-tick bg-highlight' : 'border-rule bg-sheet'}`}
          >
            <input
              ref={input}
              type="file"
              accept=".csv,.xlsx"
              className="sr-only"
              id="dataset-file"
              onChange={(event) => {
                take(event.target.files?.[0])
                event.target.value = ''
              }}
            />
            <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-center">
              <FileSpreadsheet className="size-8 shrink-0 text-graphite" aria-hidden="true" />
              <div className="mr-auto">
                <p className="font-medium">Drop a CSV or Excel file here</p>
                <p className="text-xs text-graphite">.csv or .xlsx, up to 10 MB</p>
              </div>
              <button
                type="button"
                disabled={uploading}
                onClick={() => input.current?.click()}
                className="inline-flex min-h-11 items-center gap-2 rounded-md border border-rule px-4 font-medium transition-colors hover:border-ink/40 disabled:opacity-50"
              >
                <Upload className="size-4" aria-hidden="true" />
                Choose file
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              disabled={uploading}
              onClick={onSample}
              className="inline-flex min-h-11 items-center gap-2 rounded-md bg-ink px-5 font-medium text-sheet transition-transform active:scale-[0.98] disabled:opacity-60"
            >
              {uploading && <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />}
              {uploading ? 'Loading your data' : 'Use sample sales data'}
            </button>
            <span className="text-xs text-graphite">1,000 orders across four regions</span>
          </div>
          {shownError && (
            <p role="alert" className="text-center text-sm text-correction">
              {shownError}
            </p>
          )}

          <section aria-labelledby="try-heading" className="space-y-3">
            <h3 id="try-heading" className="text-center text-sm text-graphite">
              Or try a question on the sample
            </h3>
            <div className="grid gap-3 sm:grid-cols-2">
              {SAMPLE_QUESTIONS.map((question) => (
                <button
                  key={question}
                  type="button"
                  disabled={uploading}
                  onClick={() => onTry(question)}
                  className="min-h-14 rounded-[10px] border border-rule bg-sheet px-4 py-3 text-sm transition-colors hover:border-ink/40 active:scale-[0.99] disabled:opacity-50"
                >
                  {question}
                </button>
              ))}
            </div>
          </section>

          <footer className="space-y-2 border-t border-rule pt-5 text-center text-xs text-graphite">
            <p className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2">
              <span className="inline-flex items-center gap-1.5">
                <span className="figure-verified num text-ink">325,564</span> found in the computed rows
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="figure-flagged num text-ink">41%</span> not found, so it's flagged
              </span>
            </p>
            <p>Your file is kept in the server's memory for this session only. Nothing is written to disk.</p>
          </footer>
        </div>
      </div>
    </div>
  )
}
