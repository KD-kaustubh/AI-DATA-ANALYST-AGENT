export function BrandMark({ compact = false }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <svg viewBox="0 0 32 32" className="size-8 shrink-0" aria-hidden="true">
        <rect width="32" height="32" rx="7" className="fill-ink" />
        <path d="M8 17.5l5 5L24 10" fill="none" stroke="#45C99B" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      {!compact && <span className="font-semibold tracking-tight">AI Data Analyst</span>}
    </div>
  )
}
