import { ArrowUp } from 'lucide-react'
import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react'

const LIMIT = 1000

interface Props {
  value: string
  onChange: (value: string) => void
  onSubmit: (question: string) => void
  disabled: boolean
  placeholder: string
}

export const Composer = forwardRef<HTMLTextAreaElement, Props>(function Composer({ value, onChange, onSubmit, disabled, placeholder }, ref) {
  const area = useRef<HTMLTextAreaElement>(null)
  useImperativeHandle(ref, () => area.current!)

  useEffect(() => {
    const el = area.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 168)}px`
  }, [value])

  const submit = () => {
    const question = value.trim()
    if (question && !disabled) onSubmit(question)
  }

  return (
    <form
      className="flex items-end gap-2 rounded-[10px] border border-rule bg-sheet p-2 focus-within:border-ink/40"
      onSubmit={(event) => {
        event.preventDefault()
        submit()
      }}
    >
      <label htmlFor="question" className="sr-only">
        Question
      </label>
      <textarea
        id="question"
        ref={area}
        rows={1}
        value={value}
        maxLength={LIMIT}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault()
            submit()
          }
        }}
        className="max-h-42 min-h-11 flex-1 resize-none bg-transparent px-2 py-2.5 placeholder:text-graphite focus:outline-none"
      />
      {value.length >= 900 && (
        <span className="num self-center text-xs text-graphite" aria-live="polite">
          {value.length}/{LIMIT}
        </span>
      )}
      <button
        type="submit"
        aria-label="Ask"
        disabled={disabled || !value.trim()}
        className="inline-flex size-11 shrink-0 items-center justify-center rounded-md bg-ink text-sheet transition-transform active:scale-95 disabled:opacity-40"
      >
        <ArrowUp className="size-5" aria-hidden="true" />
      </button>
    </form>
  )
})
