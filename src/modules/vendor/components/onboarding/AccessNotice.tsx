import { BuildingIcon, CheckCircle2Icon, ClockIcon, DatabaseIcon, StoreIcon, UserXIcon } from 'lucide-react'
import { Button } from '@/shared/components/ui'
import type { OnboardingAccess } from '../../lib/onboarding-access'
import { Hint } from './StepPrimitives'

/** The 36px small button, with its hit area extended past 44px. */
const smallButtonHitArea = 'relative before:absolute before:inset-x-0 before:-inset-y-1.5'

type AccessNoticeProps = {
  access: OnboardingAccess
  onSelectVendor: (vendorId: string) => void
  onSignOut: () => void
}

function Shell({
  icon,
  title,
  children,
}: {
  icon: React.ReactNode
  title: string
  children: React.ReactNode
}) {
  return (
    <div className="mx-auto max-w-lg rounded-xl border border-[var(--ob-line)] bg-[var(--ob-sheet)] p-6 shadow-[0_1px_2px_rgba(16,36,29,0.05)]">
      <div className="flex gap-3.5">
        <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-[var(--ob-canvas)] text-[var(--ob-ink-soft)]" aria-hidden="true">{icon}</span>
        {/* The top padding centres a one-line title on the 40px icon tile. */}
        <div className="min-w-0 space-y-2.5 pt-1.5">
          <h3 className="font-display text-lg font-semibold tracking-[-0.02em] text-[var(--ob-ink)]">{title}</h3>
          {children}
        </div>
      </div>
    </div>
  )
}

/**
 * Shown instead of Steps 3-10 when the session cannot be scoped to a vendor. Each case
 * keeps the local draft intact so nothing the vendor typed is lost — until "Start over"
 * signs them out, which abandons the draft and warns first. The dead ends carry it
 * because the header control is hidden while there is no vendor to enter the steps as.
 */
export function AccessNotice({ access, onSelectVendor, onSignOut }: AccessNoticeProps) {
  if (access.state === 'not-a-vendor') {
    return (
      <Shell icon={<UserXIcon className="size-5" />} title="This number is not a vendor account">
        <p className="text-sm leading-5 text-[var(--ob-ink-soft)]">
          The number you verified is registered, but it does not have vendor access. Sign in with a
          vendor number to continue setting up a store.
        </p>
        <Button variant="outline" size="sm" className={smallButtonHitArea} onClick={onSignOut}>Start over</Button>
      </Shell>
    )
  }

  if (access.state === 'vendor-not-provisioned') {
    return (
      <Shell icon={<BuildingIcon className="size-5" />} title="Your vendor account is not ready yet">
        <p className="text-sm leading-5 text-[var(--ob-ink-soft)]">
          Your number is verified as a vendor, but no store record has been created for it yet, so
          there is nothing to save your setup against.
        </p>
        <p className="text-sm leading-5 text-[var(--ob-ink-soft)]">
          Everything you have entered stays saved in this browser as long as you stay signed in.
          Please contact MithraDirect support to have your store created, then return here.
        </p>
        <Button variant="outline" size="sm" className={smallButtonHitArea} onClick={onSignOut}>Start over</Button>
      </Shell>
    )
  }

  if (access.state === 'vendor-selection-required') {
    return (
      <Shell icon={<StoreIcon className="size-5" />} title="Choose which store to set up">
        <p className="text-sm leading-5 text-[var(--ob-ink-soft)]">
          This number manages more than one store. Pick the one you want to configure — the rest are
          left untouched.
        </p>
        <ul className="space-y-2">
          {access.vendors.map((vendor) => (
            <li key={vendor.vendorId}>
              <Button
                variant="outline"
                fullWidth
                onClick={() => onSelectVendor(vendor.vendorId)}
              >
                {vendor.name ?? `Store ${vendor.vendorId}`}
              </Button>
            </li>
          ))}
        </ul>
      </Shell>
    )
  }

  return null
}

/**
 * The wizard's one step-level notice. Every message in Steps 3-10 has a fixed home by kind,
 * so a vendor learns where to look once:
 *
 * - how to fill the step: the step description under the title, never a box;
 * - what saving does that cannot be taken back: the save note beside Continue
 *   (`saveNote` in `ONBOARDING_STEPS`), so it is in view at the moment of the save;
 * - a plan limit: next to the list or counter it limits;
 * - the step cannot be used as it is: this notice, at the top of the step.
 *
 * Nothing a vendor must read before saving goes in a tooltip: it is invisible until found,
 * and unreliable on the phones most vendors set up from.
 */
export function StepNotice({
  message,
  tone = 'warning',
}: {
  message: string
  /** Neutral information, amber restrictions/cautions, or red failures. */
  tone?: 'info' | 'warning' | 'error'
}) {
  return (
    <Hint
      role={tone === 'error' ? 'alert' : 'status'}
      tone={tone === 'info' ? 'neutral' : tone}
      // A notice is the step's state rather than an aside, so its neutral text is full ink.
      className={tone === 'info' ? 'text-[var(--ob-ink)]' : undefined}
    >
      <p>{message}</p>
    </Hint>
  )
}

/** A quiet status row for state that applies to the whole setup. */
export function OnboardingStatus({
  demo = false,
  submitted = false,
  approved = false,
}: {
  demo?: boolean
  submitted?: boolean
  approved?: boolean
}) {
  if (!demo && !submitted) return null

  const status = demo
    ? {
        label: 'Demo mode',
        detail: 'Changes stay in this browser.',
        Icon: DatabaseIcon,
        pillClassName: 'bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-200',
      }
    : approved
      ? {
          label: 'Approved',
          detail: 'You can add to your catalog, edit sizes and update store details.',
          Icon: CheckCircle2Icon,
          pillClassName: 'bg-[var(--ob-brand-soft)] text-[var(--ob-brand-ink)]',
        }
      : {
          label: 'Under review',
          detail: 'You can still add categories and products.',
          Icon: ClockIcon,
          pillClassName: 'bg-[var(--ob-brand-soft)] text-[var(--ob-brand-ink)]',
        }

  const { Icon, pillClassName } = status

  return (
    // Top-aligned, so the pill stays with the first line when the detail wraps on a phone.
    <div role="status" className="flex w-full items-start gap-2 py-1 text-xs leading-5 text-[var(--ob-ink-soft)]">
      <span className={`inline-flex h-5 shrink-0 items-center gap-1 rounded-full px-2 font-semibold ${pillClassName}`}>
        <Icon className="size-3 shrink-0" aria-hidden="true" />
        <span>{status.label}</span>
      </span>
      <p className="min-w-0">{status.detail}</p>
    </div>
  )
}
