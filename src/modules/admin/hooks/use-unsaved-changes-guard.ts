import { createContext, useContext, type MouseEvent } from 'react'

/** Work a managed page would lose if the administrator left it now. */
export type UnsavedWork = {
  /** A save is running: leaving stops what it has not written yet, and nothing may be discarded. */
  saving: boolean
  /** Put everything unsaved on the page back to its saved copy. */
  discard: () => void
}

export type UnsavedChangesGuard = {
  /** Hold the page's unsaved work, or `null` once there is none. The holder clears it on unmount. */
  hold: (work: UnsavedWork | null) => void
  /** A link's `onClick`: with work held, asks first, then follows the link as it stands. */
  guardLink: (event: MouseEvent<HTMLAnchorElement>) => void
}

/** Guards nothing unless a managed store's shell provides it. */
export const UnsavedChangesGuardContext = createContext<UnsavedChangesGuard>({
  hold: () => undefined,
  guardLink: () => undefined,
})

export function useUnsavedChangesGuard(): UnsavedChangesGuard {
  return useContext(UnsavedChangesGuardContext)
}

/** A click that opens somewhere else and leaves this page, with its edits, where it is. */
export function opensElsewhere(event: MouseEvent<HTMLAnchorElement>): boolean {
  const { target } = event.currentTarget
  return event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey
    || Boolean(target && target !== '_self')
}
