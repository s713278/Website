import { Button } from '@/shared/components/ui'
import { canDiscardStep9, changedStep9Labels, formatStep9Labels, pendingSteps } from '../../lib/onboarding-progress'
import { useOnboardingStore } from '../../store/onboarding-store'
import { brandOutline, Hint } from './StepPrimitives'

/** Step 9's unsaved changes, by name, with the way to undo them. */
function useUnsavedStore() {
  const pending = useOnboardingStore((state) => pendingSteps(state).includes(9))
  const names = useOnboardingStore((state) => formatStep9Labels(changedStep9Labels(state)))
  const discardable = useOnboardingStore(canDiscardStep9)
  const discard = useOnboardingStore((state) => state.discardStep9Changes)
  return { pending, names, discard: discardable ? discard : null }
}

function Notice({ tone, message, discard }: { tone: 'neutral' | 'brand'; message: string; discard: (() => void) | null }) {
  return (
    <Hint tone={tone} className="sm:items-center sm:[&>span]:mt-0">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <p className="min-w-0 break-words">{message}</p>
        {discard ? <Button type="button" size="sm" variant="outline" className={brandOutline} onClick={discard}>Discard</Button> : null}
      </div>
    </Hint>
  )
}

/** Above Step 9's form, only while the changes can be put back. */
export function UnsavedStoreStrip() {
  const { pending, names, discard } = useUnsavedStore()
  if (!pending || !discard) return null
  return <div className="mb-4"><Notice tone="neutral" message={names ? `Unsaved changes: ${names}` : 'Unsaved changes'} discard={discard} /></div>
}

/** On Step 10: the action saves these first, so they block nothing. */
export function UnsavedStoreReview({ submitsToAccount }: { submitsToAccount: boolean }) {
  const { pending, names, discard } = useUnsavedStore()
  if (!pending) return null
  const message = submitsToAccount
    ? names ? `Store changes will be saved when you submit: ${names}.` : 'Your latest store details will be saved when you submit.'
    : names ? `Store changes will be included in your preview: ${names}.` : 'Your latest store details will be included in your preview.'
  return <Notice tone="brand" message={message} discard={discard} />
}
