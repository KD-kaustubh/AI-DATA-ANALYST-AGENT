interface Props {
  questions: string[]
  onPick: (question: string) => void
  label: string
  disabled?: boolean
}

export function Suggestions({ questions, onPick, label, disabled }: Props) {
  if (questions.length === 0) return null
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2">
      {questions.map((question) => (
        <button
          key={question}
          type="button"
          disabled={disabled}
          onClick={() => onPick(question)}
          className="min-h-11 rounded-full border border-rule bg-sheet px-3.5 text-left text-sm transition-colors hover:border-ink/40 active:scale-[0.98] disabled:opacity-50 md:min-h-9"
        >
          {question}
        </button>
      ))}
    </div>
  )
}
