import { useEffect, type ReactNode } from 'react'
import {
  CheckIcon,
  ChevronDownIcon,
  ImageIcon,
  LayoutGridIcon,
  MessageSquareIcon,
  PlusIcon,
  Trash2Icon,
  TypeIcon,
} from 'lucide-react'
import { Label } from '@/components/ui/label'
import { cn } from '@/lib/utils'
import { writesReachAccount } from '../../lib/onboarding-sync'
import { StoreImageInputs } from './StoreImageInput'
import { Button, Input } from '@/shared/components/ui'
import type { VendorImageKind } from '@/shared/api'
import { ensureFontLoaded } from '@/shared/lib/fonts'
import { ACCENT_PRESETS, FONT_PRESETS, PRIMARY_PRESETS } from '@/shared/lib/theme'
import {
  ONBOARDING_THEME_PRESETS,
  storefrontPatchForPreset,
} from '../../data/onboarding-theme-presets'
import type { ResourceStatus } from '../../lib/onboarding-resume'
import { useContextOnboardingStore } from '../../store/onboarding-store-context'
import type {
  StorefrontButtonShape,
  StorefrontCardStyle,
  StorefrontDraft,
  ValidationIssue,
} from '../../types/onboarding'
import { useSetupCopy } from './setup-copy'
import { brandOutline, FieldLabel, StepSection, stepInputClass } from './StepPrimitives'
import { TaglineExamplesDialog } from './TaglineExamplesDialog'

/** A pick control in the `ChoiceCard` family: chosen is an emerald border and mint fill, focus an offset outline. */
const pickCard =
  'relative cursor-pointer rounded-xl border text-[var(--ob-ink)] outline-none transition-[border-color,background-color,box-shadow] duration-150 focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-[var(--ob-brand)] disabled:cursor-not-allowed disabled:opacity-60 motion-reduce:transition-none'

const pickState = (selected: boolean) => selected
  ? 'border-[var(--ob-brand)] bg-[var(--ob-brand-soft)]'
  : 'border-[var(--ob-line)] bg-[var(--ob-sheet)] shadow-[0_1px_2px_rgba(16,36,29,0.04)] enabled:hover:border-[color-mix(in_srgb,var(--ob-brand)_55%,var(--ob-line))]'

function PickCheck({ selected }: { selected: boolean }) {
  return selected ? (
    <span className="absolute top-2 right-2 grid size-4.5 place-items-center rounded-full bg-[var(--ob-brand)] text-white" aria-hidden="true">
      <CheckIcon className="size-3 stroke-[3]" />
    </span>
  ) : null
}

const buttonShapeCue: Record<StorefrontButtonShape, string> = {
  PILL: 'rounded-full',
  ROUNDED: 'rounded-[5px]',
  SQUARE: 'rounded-[1px]',
}

const cardStyleCue: Record<StorefrontCardStyle, string> = {
  BORDER: 'border-[1.5px] border-[var(--ob-ink-soft)] bg-[var(--ob-sheet)]',
  SHADOW: 'border border-[var(--ob-line-soft)] bg-[var(--ob-sheet)] shadow-[0_3px_7px_rgba(16,36,29,0.28)] dark:border-white/10 dark:bg-white/20 dark:shadow-[0_4px_0_rgba(0,0,0,0.75)]',
  FLAT: 'bg-[var(--ob-canvas)] dark:bg-white/10',
}

function ColorInput({
  id,
  label,
  value,
  error,
  onChange,
}: {
  id: string
  label: string
  value: string
  error?: string
  onChange: (value: string) => void
}) {
  return (
    <div>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <div className="flex gap-2">
        <input
          type="color"
          aria-label={`${label} color picker`}
          value={/^#[0-9a-fA-F]{6}$/.test(value) ? value : '#000000'}
          onChange={(event) => onChange(event.target.value)}
          className="h-11 w-14 shrink-0 cursor-pointer rounded-lg border border-[var(--ob-line)] bg-[var(--ob-sheet)] p-1 shadow-[0_1px_2px_rgba(16,36,29,0.05)] outline-none transition-[border-color] enabled:hover:border-[color-mix(in_srgb,var(--ob-brand)_38%,var(--ob-line))] focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-[var(--ob-brand)] disabled:cursor-not-allowed disabled:opacity-60 motion-reduce:transition-none"
        />
        <input
          id={id}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          aria-invalid={Boolean(error) || undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          className={cn(stepInputClass, 'min-w-0 flex-1 font-mono uppercase')}
          placeholder="#10B981"
        />
      </div>
      {error ? <p id={`${id}-error`} className="mt-1.5 text-xs font-medium text-destructive">{error}</p> : null}
    </div>
  )
}

function PresetSwatches({
  label,
  presets,
  value,
  onChange,
}: {
  label: string
  presets: Array<{ id: string; label: string; color: string }>
  value: string
  onChange: (value: string) => void
}) {
  return (
    <div>
      <FieldLabel>{label}</FieldLabel>
      <div className="flex flex-wrap gap-2.5">
        {presets.map((preset) => {
          const selected = value.toLowerCase() === preset.color.toLowerCase()
          return (
            <button
              key={preset.id}
              type="button"
              aria-label={`${label}: ${preset.label}`}
              aria-pressed={selected}
              title={preset.label}
              onClick={() => onChange(preset.color)}
              className={cn(
                'grid size-10 cursor-pointer place-items-center rounded-full border-2 border-[var(--ob-sheet)] ring-1 ring-[var(--ob-line)] outline-none transition-[box-shadow] focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-4 focus-visible:outline-[var(--ob-brand)] disabled:cursor-not-allowed disabled:opacity-60 motion-reduce:transition-none',
                selected && 'ring-2 ring-[var(--ob-ink)]',
              )}
              style={{ backgroundColor: preset.color }}
            >
              {/* A white disc, so the mark reads on any swatch and on any ground. */}
              {selected ? (
                <span className="grid size-4.5 place-items-center rounded-full bg-white text-slate-900" aria-hidden="true">
                  <CheckIcon className="size-3 stroke-[3]" />
                </span>
              ) : null}
            </button>
          )
        })}
      </div>
    </div>
  )
}

function Disclosure({
  icon,
  title,
  children,
  open,
}: {
  icon: ReactNode
  title: string
  children: ReactNode
  open?: boolean
}) {
  return (
    <details className="group mt-6 border-t border-[var(--ob-line)]" open={open}>
      <summary className="-mx-1 flex cursor-pointer list-none items-center justify-between gap-3 rounded-lg px-1 py-4 font-display text-[0.9375rem] font-semibold tracking-[-0.01em] text-[var(--ob-ink)] outline-none transition-colors hover:text-[var(--ob-brand-ink)] focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-[var(--ob-brand)] motion-reduce:transition-none [&::-webkit-details-marker]:hidden">
        <span className="flex items-center gap-2.5 [&>svg]:size-4.5 [&>svg]:text-[var(--ob-brand-ink)]">{icon}{title}</span>
        <span aria-hidden="true" className="inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-[var(--ob-canvas)] text-[var(--ob-ink-soft)] transition-colors group-open:bg-[var(--ob-brand-soft)] group-open:text-[var(--ob-brand-ink)] motion-reduce:transition-none">
          <ChevronDownIcon className="size-3.5 transition-transform group-open:rotate-180 motion-reduce:transition-none" strokeWidth={2.6} />
        </span>
      </summary>
      {children}
    </details>
  )
}

export function StorefrontStep({ issues, imageStates, onRetryImage, savesInPlace = false, savesReachStore }: {
  issues: ValidationIssue[]
  imageStates?: Record<VendorImageKind, ResourceStatus>
  onRetryImage?: (kind: VendorImageKind) => void
  savesInPlace?: boolean
  /** Whether saving changes the store itself. Worked out from the draft's catalog source unless the host says. */
  savesReachStore?: boolean
}) {
  const copy = useSetupCopy()
  const draft = useContextOnboardingStore((state) => state.draft)
  const runtime = useContextOnboardingStore((state) => state.runtime)
  const updateDraft = useContextOnboardingStore((state) => state.updateDraft)
  const updateRuntime = useContextOnboardingStore((state) => state.updateRuntime)
  const store = draft.storefront
  const reachesStore = savesReachStore ?? writesReachAccount(draft.catalogSource)

  // So each font choice shows its own face, not the fallback.
  useEffect(() => {
    // The loader needs `CSS.escape`, which some DOMs (jsdom among them) lack.
    if (typeof CSS !== 'undefined') FONT_PRESETS.forEach(ensureFontLoaded)
  }, [])

  const updateStore = (patch: Partial<StorefrontDraft>, customTheme = false) => updateDraft(
    (current) => ({
      ...current,
      storefront: {
        ...current.storefront,
        ...patch,
        ...(customTheme ? { themePreset: null } : {}),
      },
    }),
    9,
  )

  const updateStoreName = (storeName: string) => updateDraft(
    (current) => ({
      ...current,
      business: { ...current.business, businessName: storeName },
      storefront: { ...current.storefront, storeName },
    }),
    9,
  )

  const updateHeroBadge = (index: number, value: string) => {
    const heroBadges = [...store.heroBadges]
    heroBadges[index] = value
    updateStore({ heroBadges })
  }

  return (
    <div>
      <StepSection id="store-basics" title="Store basics">
        <div className="grid gap-4 @min-[32rem]:grid-cols-2">
          <Input className={stepInputClass} id="store-name" label="Store name" value={store.storeName} minLength={5} maxLength={100} error={issues.find((item) => item.field === 'store-name')?.message} onChange={(event) => updateStoreName(event.target.value)} placeholder="Example: Lakshmi Home Foods" />
          {/* Built like the shared Input's label (gap, not margin; one-line leading) so this
              field's box lines up with Store name beside it. */}
          <div className="grid content-start gap-1.5">
            <Label htmlFor="tagline">
              Tagline <span className="-ml-0.5 font-normal text-[var(--ob-ink-soft)]">(optional)</span>
            </Label>
            <div className="flex items-start gap-2">
              <Input className={stepInputClass} id="tagline" value={store.tagline} maxLength={120} error={issues.find((item) => item.field === 'tagline')?.message} onChange={(event) => updateStore({ tagline: event.target.value })} placeholder="Traditional • Natural • Homemade" />
              <TaglineExamplesDialog
                businessTypeName={draft.business.businessType?.name}
                currentTagline={store.tagline}
                onUse={(tagline) => updateStore({ tagline })}
              />
            </div>
          </div>
          <Input className={stepInputClass} id="business-location" label="Business location" value={store.businessLocation} maxLength={100} error={issues.find((item) => item.field === 'business-location')?.message} onChange={(event) => updateStore({ businessLocation: event.target.value })} placeholder="Hyderabad, Telangana" />
          <Input className={cn(stepInputClass, 'ob-numeric')} id="order-whatsapp" label="Order WhatsApp" type="tel" inputMode="numeric" maxLength={10} value={runtime.orderWhatsapp} error={issues.find((item) => item.field === 'order-whatsapp')?.message} onChange={(event) => updateRuntime({ orderWhatsapp: event.target.value.replace(/\D/g, '').slice(0, 10) }, 9)} placeholder="9876543210" autoComplete="tel-national" />
          <Input className={cn(stepInputClass, 'ob-numeric')} id="support-whatsapp" label="Support WhatsApp (optional)" type="tel" inputMode="numeric" maxLength={10} value={runtime.supportWhatsapp} error={issues.find((item) => item.field === 'support-whatsapp')?.message} onChange={(event) => updateRuntime({ supportWhatsapp: event.target.value.replace(/\D/g, '').slice(0, 10) }, 9)} placeholder="9876543210" autoComplete="tel-national" />
          <div className="@min-[32rem]:col-span-2">
            <Input className={stepInputClass} id="instagram" label="Instagram (optional)" value={store.instagram} maxLength={200} error={issues.find((item) => item.field === 'instagram')?.message} onChange={(event) => updateStore({ instagram: event.target.value })} placeholder="@yourstore or https://instagram.com/yourstore" />
          </div>
        </div>
      </StepSection>

      <StepSection
        id="theme-presets"
        title="Theme presets"
        description="Choose a ready-made look."
      >
        <div className="grid gap-2 @min-[32rem]:grid-cols-2">
          {ONBOARDING_THEME_PRESETS.map((preset) => {
            const selected = store.themePreset === preset.id
            return (
              <button
                key={preset.id}
                type="button"
                aria-pressed={selected}
                onClick={() => updateStore(storefrontPatchForPreset(preset))}
                className={cn(pickCard, pickState(selected), 'flex items-center gap-3 p-3 pr-8 text-left')}
              >
                {/* The preset's own ground with its two colours on it. */}
                <span className="flex h-11 w-13 shrink-0 items-center justify-center -space-x-1.5 rounded-lg border border-black/10" style={{ backgroundColor: preset.backgroundColor }} aria-hidden="true">
                  <span className="size-6 rounded-full border-2 border-white" style={{ backgroundColor: preset.primaryColor }} />
                  <span className="size-6 rounded-full border-2 border-white" style={{ backgroundColor: preset.accentColor }} />
                </span>
                <span className="min-w-0"><strong className="block text-sm">{preset.label}</strong><span className="block text-xs leading-4 text-[var(--ob-ink-soft)]">{preset.description}</span></span>
                <PickCheck selected={selected} />
              </button>
            )
          })}
        </div>
      </StepSection>

      <Disclosure title="Colors & typography" icon={<TypeIcon aria-hidden="true" />} open>
        <div className="grid gap-4 pt-1 pb-5 @min-[32rem]:grid-cols-2">
          <ColorInput id="primary-color" label="Primary" value={store.primaryColor} error={issues.find((item) => item.field === 'primary-color')?.message} onChange={(primaryColor) => updateStore({ primaryColor }, true)} />
          <ColorInput id="accent-color" label="Accent" value={store.accentColor} error={issues.find((item) => item.field === 'accent-color')?.message} onChange={(accentColor) => updateStore({ accentColor }, true)} />
          <div className="@min-[32rem]:col-span-2">
            <PresetSwatches label="Primary presets" presets={PRIMARY_PRESETS} value={store.primaryColor} onChange={(primaryColor) => updateStore({ primaryColor }, true)} />
          </div>
          <div className="@min-[32rem]:col-span-2">
            <PresetSwatches label="Accent presets" presets={ACCENT_PRESETS} value={store.accentColor} onChange={(accentColor) => updateStore({ accentColor }, true)} />
          </div>
          <div className="@min-[32rem]:col-span-2">
            <FieldLabel>Font family</FieldLabel>
            <div className="grid grid-cols-2 gap-2 @min-[30rem]:grid-cols-3">
              {FONT_PRESETS.map((font) => {
                const selected = store.fontFamily === font.family
                return (
                  <button
                    key={font.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => updateStore({ fontFamily: font.family }, true)}
                    className={cn(pickCard, pickState(selected), 'p-3 text-left')}
                  >
                    <span className="mb-1.5 block text-2xl leading-7 font-semibold" style={{ fontFamily: font.display }} aria-hidden="true">Aa</span>
                    <strong className="block text-sm">{font.label}</strong><span className="text-xs text-[var(--ob-ink-soft)]">{font.hint}</span>
                    <PickCheck selected={selected} />
                  </button>
                )
              })}
            </div>
          </div>
        </div>
      </Disclosure>

      <Disclosure title="Buttons & cards" icon={<LayoutGridIcon aria-hidden="true" />}>
        <div className="grid gap-4 pt-1 pb-5 @min-[32rem]:grid-cols-2">
          <div>
            <FieldLabel>Button shape</FieldLabel>
            <div className="grid grid-cols-3 gap-2">
              {(['PILL', 'ROUNDED', 'SQUARE'] as StorefrontButtonShape[]).map((value) => {
                const selected = store.buttonShape === value
                return (
                  <button key={value} type="button" aria-pressed={selected} onClick={() => updateStore({ buttonShape: value })} className={cn(pickCard, pickState(selected), 'flex min-h-16 flex-col items-center justify-center gap-2 px-2 py-2.5 text-sm font-medium capitalize', selected && 'text-[var(--ob-brand-ink)]')}>
                    <span className={cn('h-4 w-10', buttonShapeCue[value], selected ? 'bg-[var(--ob-brand)]' : 'bg-[var(--ob-pending)]')} aria-hidden="true" />
                    {value.toLowerCase()}
                  </button>
                )
              })}
            </div>
          </div>
          <div>
            <FieldLabel>Product cards</FieldLabel>
            <div className="grid grid-cols-3 gap-2">
              {(['BORDER', 'SHADOW', 'FLAT'] as StorefrontCardStyle[]).map((value) => {
                const selected = store.cardStyle === value
                return (
                  <button key={value} type="button" aria-pressed={selected} onClick={() => updateStore({ cardStyle: value })} className={cn(pickCard, pickState(selected), 'flex min-h-16 flex-col items-center justify-center gap-2 px-2 py-2.5 text-sm font-medium capitalize', selected && 'text-[var(--ob-brand-ink)]')}>
                    <span className={cn('flex h-6 w-9 flex-col justify-end gap-0.5 rounded-[5px] p-1', cardStyleCue[value])} aria-hidden="true">
                      <span className="h-0.5 w-full rounded-full bg-[var(--ob-pending)]" />
                      <span className="h-0.5 w-2/3 rounded-full bg-[var(--ob-pending)]" />
                    </span>
                    {value.toLowerCase()}
                  </button>
                )
              })}
            </div>
          </div>
        </div>
      </Disclosure>

      <Disclosure title="Messages & badges" icon={<MessageSquareIcon aria-hidden="true" />}>
        <div className="space-y-5 pt-1 pb-5">
          <div className="grid gap-4 @min-[32rem]:grid-cols-2">
            <Input className={stepInputClass} id="welcome-message" label="Welcome message (optional)" value={store.welcomeMessage} error={issues.find((item) => item.field === 'welcome-message')?.message} onChange={(event) => updateStore({ welcomeMessage: event.target.value })} maxLength={160} />
            <Input className={stepInputClass} id="announcement-bar" label="Announcement bar (optional)" value={store.announcementBar} error={issues.find((item) => item.field === 'announcement-bar')?.message} onChange={(event) => updateStore({ announcementBar: event.target.value })} maxLength={100} />
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between gap-3">
              <FieldLabel>Hero badges</FieldLabel>
              <Button type="button" variant="outline" size="sm" className={cn(brandOutline, 'h-10 shrink-0')} onClick={() => updateStore({ heroBadges: [...store.heroBadges, ''] })}><PlusIcon className="size-4" /> Add badge</Button>
            </div>
            <div className="space-y-2">
              {store.heroBadges.length ? store.heroBadges.map((badge, index) => (
                <div key={`hero-badge-${index}`} className="flex gap-2">
                  <input id={`hero-badge-${index}`} value={badge} maxLength={60} onChange={(event) => updateHeroBadge(index, event.target.value)} aria-label={`Hero badge ${index + 1}`} className={cn(stepInputClass, 'min-w-0 flex-1')} />
                  <Button type="button" variant="ghost" size="sm" className="size-11 shrink-0 p-0 text-[var(--ob-ink-soft)] hover:bg-destructive/10 hover:text-destructive dark:hover:bg-destructive/20 dark:hover:text-red-300" aria-label={`Remove hero badge ${index + 1}`} onClick={() => updateStore({ heroBadges: store.heroBadges.filter((_, badgeIndex) => badgeIndex !== index) })}><Trash2Icon className="size-4" /></Button>
                </div>
              )) : <p className="text-xs text-[var(--ob-ink-soft)]">No hero badges added.</p>}
            </div>
          </div>

          <div>
            <FieldLabel>Trust strip</FieldLabel>
            <div className="grid gap-2 @min-[32rem]:grid-cols-2">
              {store.trustStrip.map((badge) => (
                <label key={badge.id} className={cn(
                  'flex cursor-pointer items-start gap-3 rounded-xl border p-3 text-[var(--ob-ink)] transition-[border-color,background-color] duration-150 focus-within:outline-2 focus-within:outline-solid focus-within:outline-offset-2 focus-within:outline-[var(--ob-brand)] has-disabled:cursor-not-allowed has-disabled:opacity-60 motion-reduce:transition-none',
                  badge.enabled
                    ? 'border-[var(--ob-brand)] bg-[var(--ob-brand-soft)]'
                    : 'border-[var(--ob-line)] bg-[var(--ob-sheet)] shadow-[0_1px_2px_rgba(16,36,29,0.04)] hover:border-[color-mix(in_srgb,var(--ob-brand)_55%,var(--ob-line))]',
                )}>
                  <input type="checkbox" checked={badge.enabled} onChange={(event) => updateStore({ trustStrip: store.trustStrip.map((item) => item.id === badge.id ? { ...item, enabled: event.target.checked } : item) })} className="mt-0.5 size-4 shrink-0 accent-[var(--ob-brand)] outline-none" />
                  <span><strong className="block text-sm">{badge.title}</strong><span className="text-xs text-[var(--ob-ink-soft)]">{badge.subtitle}</span></span>
                </label>
              ))}
            </div>
          </div>
        </div>
      </Disclosure>

      <Disclosure open title="Logo & banner" icon={<ImageIcon aria-hidden="true" />}>
        <StoreImageInputs
          issues={issues}
          savesReachStore={reachesStore}
          imageStates={imageStates}
          onRetryImage={onRetryImage}
          note={reachesStore
            ? `Images are optional. ${copy.saveStoreDetails(savesInPlace)} saves your selections. Unsaved selections must be chosen again after reload. Saved images can be replaced, but not deleted here.`
            : 'Images are optional and stay in this tab for preview only. Choose them again after reload.'}
        />
      </Disclosure>
    </div>
  )
}
