import { useOnboardingFeedback } from './onboarding-feedback'
import { useState, type FormEvent } from 'react'
import { PlusIcon } from 'lucide-react'
import { Button } from '@/shared/components/ui'
import type { CategoryReference, ProductReference } from '@/shared/api'
import { cn } from '@/lib/utils'
import { measurementLabel } from '../../lib/onboarding-measurement'
import {
  selectCategoryLimitReached,
  selectProductLimitReached,
} from '../../store/onboarding-store'
import type { DraftCategory, SelectedProduct } from '../../types/onboarding'
import { useContextOnboardingStore } from '../../store/onboarding-store-context'
import { brandOutline, fieldShell } from './StepPrimitives'

/** A quiet inset tray that holds an add-your-own form, on the step ground or inside a panel. */
const authoringTray = 'rounded-xl border border-[var(--ob-line)] bg-[var(--ob-canvas)] p-3 max-[30rem]:p-2.5'
const trayLabel = 'mb-2 block text-sm leading-5 text-[var(--ob-ink-soft)]'

/** A name as it is sent: trimmed, with one space between words. */
const cleanName = (name: string) => name.trim().replace(/\s+/g, ' ')

/** The entry already holding this name, whatever its case or spacing. */
function findByName<T extends { name: string }>(entries: T[], name: string) {
  const wanted = cleanName(name).toLowerCase()
  return entries.find((entry) => cleanName(entry.name).toLowerCase() === wanted)
}

/**
 * One name field and one button, always in view, as in the design reference. The step
 * already explains what is saved; repeating it here made a quick add read like a form.
 */
export function AuthorCategoryForm({
  selected,
  listed,
  onExistingMatch,
  onAdded,
}: {
  /** The draft's categories: saved, picked or authored here. */
  selected: DraftCategory[]
  /** Every platform category read so far. */
  listed: CategoryReference[]
  /** A listed, unpicked category holds the name: the caller can bring its card into view. */
  onExistingMatch?: (name: string) => void
  onAdded: (entry: { id: number; name: string }) => void
}) {
  const addPendingCategory = useContextOnboardingStore((state) => state.addPendingCategory)
  const [name, setName] = useState('')
  const feedback = useOnboardingFeedback()
  const [nameError, setLocalNameError] = useState<string | null>(null)
  const setNameError = (message: string | null) => {
    setLocalNameError(message)
    if (message) feedback.show(message, 'error')
  }
  const atLimit = useContextOnboardingStore(selectCategoryLimitReached)
  // A disabled field cannot be corrected, so its error would only linger.
  const error = atLimit ? null : nameError

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const cleanedName = cleanName(name)
    if (!cleanedName) {
      setNameError('Enter a category name.')
      return
    }
    if (atLimit) return
    const chosen = findByName(selected, cleanedName)
    if (chosen) {
      setNameError(`“${chosen.name}” is already selected.`)
      return
    }
    const existing = findByName(listed, cleanedName)
    if (existing) {
      onExistingMatch?.(existing.name)
      setNameError(`“${existing.name}” already exists. Select it from the list above.`)
      return
    }

    const id = addPendingCategory({ name: cleanedName })
    setName('')
    onAdded({ id, name: cleanedName })
  }

  return (
    <form aria-label="Add your own category" className={authoringTray} onSubmit={submit}>
      <label htmlFor="authored-category-name" className={trayLabel}>
        Can’t find yours? Create your own category.
      </label>
      <div className="flex flex-col gap-2 @min-[30rem]:flex-row">
        <input
          id="authored-category-name"
          value={name}
          autoComplete="off"
          disabled={atLimit}
          aria-invalid={Boolean(error) || undefined}
          aria-describedby={error ? 'authored-category-name-error' : undefined}
          className={cn(fieldShell, 'min-w-0 @min-[30rem]:flex-1')}
          placeholder="Category name"
          onChange={(event) => {
            setName(event.target.value)
            if (nameError) setNameError(null)
          }}
        />
        <Button type="submit" variant="outline" className={cn(brandOutline, 'h-11 shrink-0')} disabled={atLimit}>
          <PlusIcon /> Add Category
        </Button>
      </div>
      {error ? (
        <p id="authored-category-name-error" className="mt-1.5 text-xs font-medium text-destructive">
          {error}
        </p>
      ) : null}
    </form>
  )
}

/**
 * The reference's "Can’t find it? Add your own" row: a name, how it is measured, and one
 * button. Sizes and prices come on the next step, so nothing else is asked here.
 */
export function AuthorProductForm({
  categoryId,
  categoryName,
  added,
  listed,
  onExistingMatch,
  onAdded,
}: {
  categoryId: number
  categoryName: string
  /** The draft's products in this category. */
  added: SelectedProduct[]
  /** This category's platform products read so far. */
  listed: ProductReference[]
  /** A listed, unpicked product holds the name: the caller can bring its card into view. */
  onExistingMatch?: (name: string) => void
  onAdded: (entry: { id: number; name: string }) => void
}) {
  const measurementCatalog = useContextOnboardingStore((state) => state.measurementCatalog)
  const addPendingProduct = useContextOnboardingStore((state) => state.addPendingProduct)
  // Authoring a product counts against the same cumulative cap as selecting one.
  const atLimit = useContextOnboardingStore(selectProductLimitReached)
  const [name, setName] = useState('')
  const [measurementId, setMeasurementId] = useState<number | null>(
    measurementCatalog[0]?.id ?? null,
  )
  const feedback = useOnboardingFeedback()
  const [nameError, setLocalNameError] = useState<string | null>(null)
  const setNameError = (message: string | null) => {
    setLocalNameError(message)
    if (message) feedback.show(message, 'error')
  }
  const selectedMeasurement =
    measurementCatalog.find((entry) => entry.id === measurementId) ??
    measurementCatalog[0] ??
    null
  // A disabled field cannot be corrected, so its error would only linger.
  const error = atLimit ? null : nameError
  const nameId = `authored-product-name-${categoryId}`
  const errorId = `authored-product-name-error-${categoryId}`

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const cleanedName = cleanName(name)
    if (cleanedName.length < 3) {
      setNameError('Enter a product name with at least 3 characters.')
      return
    }
    if (!selectedMeasurement || atLimit) return
    // A name is unique within its category, however it is measured.
    const chosen = findByName(added, cleanedName)
    if (chosen) {
      setNameError(`“${chosen.name}” is already added in this category.`)
      return
    }
    const existing = findByName(listed, cleanedName)
    if (existing) {
      onExistingMatch?.(existing.name)
      setNameError(`“${existing.name}” already exists in this category. Select it from the list above.`)
      return
    }

    const id = addPendingProduct({
      name: cleanedName,
      categoryId,
      measurementId: selectedMeasurement.id,
      measurementName: selectedMeasurement.type,
      description: null,
    })
    setName('')
    onAdded({ id, name: cleanedName })
  }

  return (
    <form aria-label={`Add your own product to ${categoryName}`} className={authoringTray} onSubmit={submit}>
      <label htmlFor={nameId} className={trayLabel}>
        Can’t find it? Add your own.
      </label>
      <div className="flex flex-wrap gap-2">
        <input
          id={nameId}
          value={name}
          autoComplete="off"
          disabled={atLimit}
          aria-invalid={Boolean(error) || undefined}
          aria-describedby={error ? errorId : undefined}
          className={cn(fieldShell, 'min-w-0 basis-full @min-[30rem]:basis-0 @min-[30rem]:flex-1')}
          placeholder="Product name"
          onChange={(event) => {
            setName(event.target.value)
            if (nameError) setNameError(null)
          }}
        />
        <select
          aria-label="How it is measured"
          value={selectedMeasurement?.id ?? ''}
          disabled={atLimit || !measurementCatalog.length}
          // Sized from its options: on a narrow tray the button wraps before they are clipped.
          className={cn(fieldShell, 'w-auto max-w-full flex-auto @min-[30rem]:flex-none')}
          onChange={(event) => setMeasurementId(Number(event.target.value))}
        >
          {measurementCatalog.map((entry) => (
            <option key={entry.id} value={entry.id}>
              {measurementLabel(entry.type)}
            </option>
          ))}
        </select>
        <Button type="submit" variant="outline" className={cn(brandOutline, 'h-11 shrink-0 grow @min-[30rem]:grow-0')} disabled={atLimit || !selectedMeasurement}>
          <PlusIcon /> Add Product
        </Button>
      </div>
      {error ? (
        <p id={errorId} className="mt-1.5 text-xs font-medium text-destructive">
          {error}
        </p>
      ) : null}
    </form>
  )
}
