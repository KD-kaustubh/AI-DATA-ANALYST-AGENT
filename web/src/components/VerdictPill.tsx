import { BadgeCheck, TriangleAlert } from 'lucide-react'
import type { GroundingInfo } from '../lib/types'

/** Whether every figure in the answer was found in the computed results. */
export function VerdictPill({ grounding }: { grounding: GroundingInfo | null }) {
  if (!grounding || grounding.checked.length === 0) return null
  const missing = grounding.unsupported.length
  if (missing > 0) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-correction-wash px-3 py-1 text-xs font-medium text-correction">
        <TriangleAlert className="size-3.5" aria-hidden="true" />
        {missing === 1 ? '1 figure not found' : `${missing} figures not found`} in the computed results
      </span>
    )
  }
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full bg-highlight px-3 py-1 text-xs font-medium text-tick"
      title="Every number in this answer was found in the computed results."
    >
      <BadgeCheck className="size-3.5" aria-hidden="true" />
      Figures verified
    </span>
  )
}
