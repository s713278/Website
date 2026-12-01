import { useRef, useState, type ReactNode } from 'react'
import { Drawer, DrawerContent } from '@/components/ui/drawer'
import { ConfirmDialog } from '@/shared/components/ConfirmDialog'
import { useMediaQuery } from '@/shared/hooks/useMediaQuery'

/**
 * The editors' drawer: on a phone it rises from the bottom and can be swiped down to close; from
 * tablet width it slides in from the right, leaving the list in view. It cannot be dismissed while
 * `busy`, closing it with unsaved changes (`dirty`) asks first, and focus goes back to the control
 * that opened it.
 */
export function GuardedDrawer({
  open,
  busy,
  dirty,
  discardDescription,
  onClose,
  children,
}: {
  open: boolean
  busy: boolean
  dirty: boolean
  /** The discard question's detail, naming what would lose its changes. */
  discardDescription: string
  onClose: () => void
  children: ReactNode
}) {
  const wide = useMediaQuery('(min-width: 640px)')
  const [confirming, setConfirming] = useState(false)
  const sheet = useRef<HTMLDivElement>(null)
  // The control that opened the drawer, which takes focus back on close. vaul has no trigger to
  // return it to, since the editors open from the page's state.
  const opener = useRef<HTMLElement | null>(null)
  // What had focus in the drawer when a close was asked for, which takes it back if editing goes
  // on; the drawer itself when nothing inside had it, as after a tap outside.
  const askedFrom = useRef<HTMLElement | null>(null)
  const discarding = useRef(false)

  // Every way of closing lands here: the close button, Cancel, Escape, a tap outside and a swipe.
  function requestClose() {
    if (busy) return
    if (!dirty) {
      onClose()
      return
    }
    const focused = document.activeElement
    askedFrom.current = focused instanceof HTMLElement && sheet.current?.contains(focused) ? focused : null
    setConfirming(true)
    snapBack()
  }

  // A swipe that vaul took for a dismissal has moved the sheet and dimmed the overlay by hand;
  // staying open means undoing that. The sheet's own styles take it back with their transition; the
  // overlay has none, so it eases back to full instead of jumping there while the confirm rises.
  function snapBack() {
    const element = sheet.current
    if (!element) return
    element.style.removeProperty('transform')
    element.style.removeProperty('transition')
    // The overlay is rendered just before this sheet in the same portal.
    const overlay = element.previousElementSibling
    if (!(overlay instanceof HTMLElement) || !overlay.matches('[data-vaul-overlay]') || !overlay.style.opacity) return
    overlay.style.transition = 'opacity 0.3s cubic-bezier(0.32, 0.72, 0, 1)'
    overlay.style.opacity = '1'
    overlay.addEventListener(
      'transitionend',
      () => {
        overlay.style.removeProperty('opacity')
        overlay.style.removeProperty('transition')
      },
      { once: true },
    )
  }

  return (
    <>
      <Drawer
        open={open}
        direction={wide ? 'right' : 'bottom'}
        dismissible={!busy}
        autoFocus
        onOpenChange={(next) => {
          if (!next) requestClose()
        }}
      >
        {/* Portalled to <body>, outside the console, so it brings the console tokens with it. */}
        <DrawerContent
          ref={sheet}
          className="vendor-portal-scope"
          onOpenAutoFocus={() => {
            opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            if (opener.current?.isConnected) opener.current.focus()
          }}
        >
          {children}
        </DrawerContent>
      </Drawer>
      <ConfirmDialog
        open={confirming}
        title="Discard your changes?"
        description={discardDescription}
        confirmLabel="Discard"
        cancelLabel="Keep editing"
        tone="danger"
        overSheet
        onConfirm={() => {
          discarding.current = true
          onClose()
        }}
        onOpenChange={setConfirming}
        onCloseAutoFocus={(event) => {
          // A discard leaves focus to the drawer's own close, which returns it to the opener.
          if (discarding.current) {
            discarding.current = false
            return
          }
          event.preventDefault()
          const target = askedFrom.current?.isConnected ? askedFrom.current : sheet.current
          target?.focus()
        }}
      />
    </>
  )
}
