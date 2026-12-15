/**
 * Shared Go to Cart dismiss state so the WhatsApp dock can rest when the bar is closed.
 * Dismissal is tied to the current item count — a count change shows the bar again.
 */

type Dismissed = { storeId: string; count: number }

let dismissed: Dismissed | null = null
const listeners = new Set<() => void>()

function emit() {
  for (const listener of listeners) listener()
}

export function dismissStoreCartBar(storeId: string, count: number) {
  dismissed = { storeId, count }
  emit()
}

export function clearStoreCartBarDismiss() {
  if (!dismissed) return
  dismissed = null
  emit()
}

export function isStoreCartBarDismissed(storeId: string, count: number): boolean {
  return dismissed?.storeId === storeId && dismissed.count === count
}

export function subscribeStoreCartBarVisibility(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** Snapshot for `useSyncExternalStore` — identity changes only when dismiss state changes. */
export function getStoreCartBarVisibilitySnapshot(): Dismissed | null {
  return dismissed
}
