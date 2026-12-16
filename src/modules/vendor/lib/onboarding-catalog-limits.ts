import type { DraftSku } from '../types/onboarding'
import { serverSkuIdOf } from './onboarding-sku-id'

/**
 * Cumulative catalog capacity: what the vendor's account would hold if the current draft
 * were saved on top of what is already assigned.
 *
 * A vendor account is capped on categories, products, and sizes together, and assignment
 * is one-way — nothing here can be given back. So the number a limit must be checked
 * against is never the draft count alone; it is the *projected account total*, the union
 * of what the account already holds and what this draft would add. Counting the draft
 * alone is the over-limit bug: after any path that empties the draft while keeping the
 * account writes, the draft count resets to zero and a fresh full allowance opens on top of
 * a full account.
 *
 * These are pure so both the interactive controls and the validation "second line of
 * defence" can share one answer, testable without rendering.
 */

/** Distinct ids across the account snapshot and the draft. */
function unionCount(accountIds: readonly number[], draftIds: readonly number[]): number {
  const distinct = new Set(accountIds)
  for (const id of draftIds) distinct.add(id)
  return distinct.size
}

/**
 * Projected category count = |account categories ∪ draft categories|.
 *
 * A draft category already on the account is the same slot, counted once. A pending
 * authored category carries a negative id the account never returns, so it always adds.
 */
export function projectedCategoryTotal(
  accountCategoryIds: readonly number[],
  draftCategoryIds: readonly number[],
): number {
  return unionCount(accountCategoryIds, draftCategoryIds)
}

/** Projected product count = |account products ∪ draft products|. */
export function projectedProductTotal(
  accountProductIds: readonly number[],
  draftProductIds: readonly number[],
): number {
  return unionCount(accountProductIds, draftProductIds)
}

/**
 * Projected size count against `maxSkus`, post-save.
 *
 * An account size counts once, whether or not the current draft shows it. A draft
 * size that carries an account id (`sku-<serverId>`) is an edit or in-place replacement of
 * that same account size, so it is net-zero: already counted in the account set, never as
 * removed-plus-added. Only a genuinely new local size (`draft-sku-*`) consumes a fresh
 * slot.
 */
export function projectedSkuTotal(
  accountSkuIds: readonly number[],
  draftSkus: readonly DraftSku[],
  unlistedSkuCount = 0,
): number {
  const distinct = new Set(accountSkuIds)
  let newLocalSizes = 0
  for (const sku of draftSkus) {
    const serverId = serverSkuIdOf(sku.id)
    if (serverId != null) distinct.add(serverId)
    else newLocalSizes += 1
  }
  return distinct.size + newLocalSizes + unlistedSkuCount
}
