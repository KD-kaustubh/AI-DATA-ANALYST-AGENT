import { animate, useReducedMotion } from 'motion/react'
import { useEffect, useState } from 'react'
import { formatCount } from '../lib/format'

/** Counts up to `value` once, so a freshly loaded row count reads as new. */
export function NumberTicker({ value }: { value: number }) {
  const reduced = useReducedMotion()
  const [shown, setShown] = useState(0)
  useEffect(() => {
    if (reduced) return
    const controls = animate(0, value, { duration: 0.6, ease: 'easeOut', onUpdate: (v) => setShown(Math.round(v)) })
    return () => controls.stop()
  }, [value, reduced])
  return <span className="num">{formatCount(reduced ? value : shown)}</span>
}
