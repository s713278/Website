/**
 * Focus a setup step's field by its id and bring its message into view, opening the group that
 * holds it. `fallback` runs when the field is not on screen.
 */
export function focusSetupField(field: string, fallback: () => void): void {
  window.setTimeout(() => {
    const target = document.getElementById(field)
    // A disclosure is focused by its summary. The field's message is what gets centred: a
    // group such as an open panel or a list of panels is taller than the screen, so centring
    // the field itself pushes its message out of view.
    const element = target instanceof HTMLDetailsElement ? target.querySelector(':scope > summary')
      : target instanceof HTMLInputElement && target.type === 'file' ? document.getElementById(`${field}-button`) : target
    if (element instanceof HTMLElement) {
      const scrollTarget = document.getElementById(`${field}-error`) ?? element
      const reveal = () => {
        const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
        scrollTarget.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'center' })
      }
      const disclosure = element.closest('details')
      if (disclosure instanceof HTMLDetailsElement && !disclosure.open) {
        // Opening a group closes the one that was open, often above it, once its toggle
        // re-renders. Scrolling before that collapse lands past the target on short screens.
        disclosure.addEventListener('toggle', () => window.setTimeout(reveal, 0), { once: true })
        disclosure.open = true
      } else window.setTimeout(reveal, 0)
      if (!element.hasAttribute('tabindex') && !element.matches('input,button,select,textarea,a,summary')) {
        element.setAttribute('tabindex', '-1')
      }
      element.focus({ preventScroll: true })
    } else fallback()
  }, 0)
}
