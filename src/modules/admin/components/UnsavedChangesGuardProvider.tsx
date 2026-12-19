import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { matchPath, useLocation } from 'react-router-dom'
import {
  opensElsewhere,
  UnsavedChangesGuardContext,
  type UnsavedWork,
} from '@/modules/admin/hooks/use-unsaved-changes-guard'
import { ConfirmDialog } from '@/shared/components/ConfirmDialog'

/**
 * Asks before a link in a managed store's dashboard drops unsaved work, and has the browser warn
 * before a reload or close does. Browser Back is not guarded.
 */
export function UnsavedChangesGuardProvider({ children }: { children: ReactNode }) {
  const location = useLocation()
  const [work, hold] = useState<UnsavedWork | null>(null)
  const [asking, setAsking] = useState(false)
  /** The link that was clicked, and what takes focus back when the question closes. */
  const askedFrom = useRef<{ link: HTMLAnchorElement; focus: HTMLElement } | null>(null)
  const following = useRef(false)

  const guarding = work !== null
  const saving = work?.saving ?? false
  useEffect(() => {
    if (!guarding) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [guarding])

  // Browser Back can move the page from under the question, which then no longer applies.
  useEffect(() => setAsking(false), [location.key])

  const guardLink = useCallback((event: MouseEvent<HTMLAnchorElement>) => {
    if (!guarding || following.current || opensElsewhere(event)) return
    event.preventDefault()
    const link = event.currentTarget
    // A running save keeps its page, so a link to that page has nowhere to go until it settles.
    if (saving && matchPath(link.pathname, location.pathname)) return
    const focused = document.activeElement
    askedFrom.current = { link, focus: focused instanceof HTMLElement && link.contains(focused) ? focused : link }
    setAsking(true)
  }, [guarding, saving, location.pathname])

  const leave = () => {
    // A running save records the draft as saved when it lands, so the draft must stay as sent;
    // leaving the page, as any link held meanwhile does, ends that save and drops the draft.
    if (work && !work.saving) work.discard()
    // The same click again, so the link keeps its own state and history behaviour.
    following.current = true
    askedFrom.current?.link.click()
    following.current = false
  }

  const guard = useMemo(() => ({ hold, guardLink }), [guardLink])

  return (
    <UnsavedChangesGuardContext value={guard}>
      {children}
      <ConfirmDialog
        open={asking}
        title="Leave without saving?"
        description="Changes you haven’t saved in Store setup will be lost, in every section."
        confirmLabel="Discard and leave"
        cancelLabel="Keep editing"
        tone="danger"
        onConfirm={leave}
        onOpenChange={setAsking}
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          const focus = askedFrom.current?.focus
          if (focus?.isConnected) focus.focus()
        }}
      />
    </UnsavedChangesGuardContext>
  )
}
