import { LoaderCircle, PlugZap } from 'lucide-react'
import { API_URL } from '../lib/api'

export function WakeScreen({ down }: { down: boolean }) {
  return (
    <div className="flex flex-1 items-center justify-center p-6">
      <div className="max-w-md space-y-3 text-center" role="status">
        {down ? (
          <>
            <PlugZap className="mx-auto size-8 text-correction" aria-hidden="true" />
            <h1 className="text-lg font-semibold">The analyst isn't responding</h1>
            <p className="text-graphite">
              Check that the API is running at <span className="font-mono text-xs">{API_URL}</span>, then reload this page.
            </p>
            <button type="button" onClick={() => window.location.reload()} className="min-h-11 rounded-md bg-ink px-4 font-medium text-sheet">
              Reload
            </button>
          </>
        ) : (
          <>
            <LoaderCircle className="mx-auto size-8 animate-spin text-tick" aria-hidden="true" />
            <h1 className="text-lg font-semibold">Waking the analyst</h1>
            <p className="text-graphite">The free server sleeps when idle, this can take up to a minute.</p>
          </>
        )}
      </div>
    </div>
  )
}
