import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ADMIN_HOME_HREF } from '@/app/router/role-home'
import { landingPathIfKnown, resolveLandingPath } from '@/app/router/vendor-landing'
import { holdsBothSides, useAuthStore, type DashboardSide } from '@/shared/auth/store/auth-store'
import { cn } from '@/shared/lib/utils'

const SIDES: { side: DashboardSide; label: string }[] = [
  { side: 'vendor', label: 'Vendor' },
  { side: 'admin', label: 'Admin' },
]

/**
 * The rail's Vendor | Admin switch, for a person whose verified roles hold both.
 *
 * Switching sets the active role through the store, so it persists and a reload stays on that
 * side. The admin side opens at its root; the vendor side lands exactly as a vendor sign-in
 * does, so several stores still ask which one and an unsubmitted store still goes to setup.
 */
export function SideSwitch({ current }: { current: DashboardSide }) {
  const roles = useAuthStore((s) => s.user?.roles)
  const switchSide = useAuthStore((s) => s.switchSide)
  const navigate = useNavigate()
  const [pending, setPending] = useState(false)
  const mounted = useRef(true)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  if (!holdsBothSides(roles)) return null

  async function choose(side: DashboardSide) {
    if (side === current || pending) return
    switchSide(side)
    if (side === 'admin') {
      navigate(ADMIN_HOME_HREF)
      return
    }
    const user = useAuthStore.getState().user
    if (!user) return
    const known = landingPathIfKnown(user)
    if (known) {
      navigate(known)
      return
    }
    // A live vendor's landing needs the account read; the switch waits for it in place.
    setPending(true)
    const path = await resolveLandingPath(user)
    if (!mounted.current) return
    setPending(false)
    navigate(path)
  }

  return (
    <div
      role="group"
      aria-label="Dashboard side"
      aria-busy={pending || undefined}
      className="mx-2 grid grid-cols-2 gap-1 rounded-lg border border-[var(--vc-edge)] bg-white p-1"
    >
      {SIDES.map(({ side, label }) => (
        <button
          key={side}
          type="button"
          aria-pressed={side === current}
          disabled={pending}
          onClick={() => void choose(side)}
          className={cn(
            'min-h-10 rounded-md px-2 text-xs font-bold transition',
            side === current
              ? 'bg-[var(--vc-tint)] text-[var(--vc-tint-ink)]'
              : 'text-slate-600 hover:bg-[var(--vc-tint)] hover:text-[var(--vc-tint-ink)]',
          )}
        >
          {label}
        </button>
      ))}
    </div>
  )
}
