import { type ReactNode } from 'react'
import {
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
import { FieldLabel, StepSection } from './StepPrimitives'
import { TaglineExamplesDialog } from './TaglineExamplesDialog'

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
          className="h-11 w-14 cursor-pointer rounded-lg border border-[var(--ob-line)] bg-[var(--ob-sheet)] p-1"
        />
        <input
          id={id}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          aria-invalid={Boolean(error) || undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          className="h-11 min-w-0 flex-1 rounded-lg border border-[var(--ob-line)] bg-[var(--ob-sheet)] px-3 font-mono text-sm uppercase outline-none focus:border-[var(--ob-brand)] focus:ring-3 focus:ring-[var(--ob-brand-soft)]"
          placeholder="#10B981"
        />
      </div>
      {error ? <p id={`${id}-error`} className="mt-1.5 text-xs text-destructive">{error}</p> : null}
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
      <div className="flex flex-wrap gap-2">
        {presets.map((preset) => (
          <button
            key={preset.id}
            type="button"
            aria-label={`${label}: ${preset.label}`}
            aria-pressed={value.toLowerCase() === preset.color.toLowerCase()}
            title={preset.label}
            onClick={() => onChange(preset.color)}
            className={cn(
              'size-9 rounded-full border-2 border-background shadow-sm outline outline-1 outline-border transition focus-visible:ring-3 focus-visible:ring-primary/30',
              value.toLowerCase() === preset.color.toLowerCase() && 'ring-3 ring-primary/35 outline-primary',
            )}
            style={{ backgroundColor: preset.color }}
          />
        ))}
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
      <summary className="-mx-1 flex cursor-pointer list-none items-center justify-between gap-3 rounded-lg px-1 py-4 font-display text-[0.9375rem] font-semibold tracking-[-0.01em] text-[var(--ob-ink)] outline-none transition-colors hover:text-[var(--ob-brand)] focus-visible:ring-3 focus-visible:ring-[var(--ob-brand-soft)]">
        <span className="flex items-center gap-2.5">{icon}{title}</span>
        <ChevronDownIcon className="size-4 shrink-0 text-[var(--ob-ink-soft)] transition-transform group-open:rotate-180 motion-reduce:transition-none" />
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
          <Input id="store-name" label="Store name" value={store.storeName} minLength={5} maxLength={100} error={issues.find((item) => item.field === 'store-name')?.message} onChange={(event) => updateStoreName(event.target.value)} placeholder="Example: Lakshmi Home Foods" />
          {/* Built like the shared Input's label (gap, not margin; one-line leading) so this
              field's box lines up with Store name beside it. */}
          <div className="grid gap-1.5">
            <Label htmlFor="tagline">
              Tagline <span className="-ml-0.5 font-normal text-[var(--ob-ink-soft)]">(optional)</span>
            </Label>
            <div className="flex items-start gap-2">
              <Input id="tagline" value={store.tagline} maxLength={120} error={issues.find((item) => item.field === 'tagline')?.message} onChange={(event) => updateStore({ tagline: event.target.value })} placeholder="Traditional • Natural • Homemade" />
              <TaglineExamplesDialog
                businessTypeName={draft.business.businessType?.name}
                currentTagline={store.tagline}
                onUse={(tagline) => updateStore({ tagline })}
              />
            </div>
          </div>
          <Input id="business-location" label="Business location" value={store.businessLocation} maxLength={100} error={issues.find((item) => item.field === 'business-location')?.message} onChange={(event) => updateStore({ businessLocation: event.target.value })} placeholder="Hyderabad, Telangana" />
          <Input id="order-whatsapp" label="Order WhatsApp" type="tel" inputMode="numeric" maxLength={10} value={runtime.orderWhatsapp} error={issues.find((item) => item.field === 'order-whatsapp')?.message} onChange={(event) => updateRuntime({ orderWhatsapp: event.target.value.replace(/\D/g, '').slice(0, 10) }, 9)} placeholder="9876543210" autoComplete="tel-national" />
          <Input id="support-whatsapp" label="Support WhatsApp (optional)" type="tel" inputMode="numeric" maxLength={10} value={runtime.supportWhatsapp} error={issues.find((item) => item.field === 'support-whatsapp')?.message} onChange={(event) => updateRuntime({ supportWhatsapp: event.target.value.replace(/\D/g, '').slice(0, 10) }, 9)} placeholder="9876543210" autoComplete="tel-national" />
          <div className="@min-[32rem]:col-span-2">
            <Input id="instagram" label="Instagram (optional)" value={store.instagram} maxLength={200} error={issues.find((item) => item.field === 'instagram')?.message} onChange={(event) => updateStore({ instagram: event.target.value })} placeholder="@yourstore or https://instagram.com/yourstore" />
          </div>
        </div>
      </StepSection>

      <StepSection
        id="theme-presets"
        title="Theme presets"
        description="Choose a ready-made look."
      >
        <div className="grid gap-2 @min-[32rem]:grid-cols-2">
          {ONBOARDING_THEME_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              aria-pressed={store.themePreset === preset.id}
              onClick={() => updateStore(storefrontPatchForPreset(preset))}
              className={cn(
                'flex items-center gap-3 rounded-xl bg-[var(--ob-sheet)] p-3 text-left outline-none ring-1 ring-[var(--ob-line)] transition-[background-color,box-shadow,transform] focus-visible:ring-3 focus-visible:ring-[var(--ob-brand-soft)] active:scale-[0.99] motion-reduce:transform-none',
                store.themePreset === preset.id && 'bg-primary/[0.08] ring-[var(--ob-brand)]/40',
              )}
            >
              <span className="flex shrink-0 -space-x-1" aria-hidden="true">
                <span className="size-7 rounded-full border-2 border-[var(--ob-sheet)]" style={{ backgroundColor: preset.primaryColor }} />
                <span className="size-7 rounded-full border-2 border-[var(--ob-sheet)]" style={{ backgroundColor: preset.accentColor }} />
              </span>
              <span className="min-w-0"><strong className="block text-sm">{preset.label}</strong><span className="block truncate text-xs text-[var(--ob-ink-soft)]">{preset.description}</span></span>
            </button>
          ))}
        </div>
      </StepSection>

      <Disclosure title="Colors & typography" icon={<TypeIcon className="size-4.5 text-[var(--ob-brand)]" aria-hidden="true" />} open>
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
            <div className="grid gap-2 @min-[32rem]:grid-cols-3">
              {FONT_PRESETS.map((font) => (
                <button
                  key={font.id}
                  type="button"
                  aria-pressed={store.fontFamily === font.family}
                  onClick={() => updateStore({ fontFamily: font.family }, true)}
                  className={cn(
                    'rounded-xl bg-[var(--ob-sheet)] p-3 text-left outline-none ring-1 ring-[var(--ob-line)] transition-[background-color,box-shadow,transform] focus-visible:ring-3 focus-visible:ring-[var(--ob-brand-soft)] active:scale-[0.99] motion-reduce:transform-none',
                    store.fontFamily === font.family && 'bg-[var(--ob-brand-soft)] text-[var(--ob-ink)] ring-[var(--ob-brand)]/40',
                  )}
                >
                  <strong className="block text-sm">{font.label}</strong><span className="text-xs text-[var(--ob-ink-soft)]">{font.hint}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </Disclosure>

      <Disclosure title="Buttons & cards" icon={<LayoutGridIcon className="size-4.5 text-[var(--ob-brand)]" aria-hidden="true" />}>
        <div className="grid gap-4 pt-1 pb-5 @min-[32rem]:grid-cols-2">
          <div>
            <FieldLabel>Button shape</FieldLabel>
            <div className="flex flex-wrap gap-2">
              {(['PILL', 'ROUNDED', 'SQUARE'] as StorefrontButtonShape[]).map((value) => (
                <button key={value} type="button" aria-pressed={store.buttonShape === value} onClick={() => updateStore({ buttonShape: value })} className={cn('rounded-lg bg-[var(--ob-sheet)] px-3 py-2 text-sm capitalize outline-none ring-1 ring-[var(--ob-line)] transition-colors focus-visible:ring-3 focus-visible:ring-[var(--ob-brand-soft)]', store.buttonShape === value && 'bg-[var(--ob-brand-soft)] text-[var(--ob-brand)] ring-[var(--ob-brand)]/40')}>{value.toLowerCase()}</button>
              ))}
            </div>
          </div>
          <div>
            <FieldLabel>Product cards</FieldLabel>
            <div className="flex flex-wrap gap-2">
              {(['BORDER', 'SHADOW', 'FLAT'] as StorefrontCardStyle[]).map((value) => (
                <button key={value} type="button" aria-pressed={store.cardStyle === value} onClick={() => updateStore({ cardStyle: value })} className={cn('rounded-lg bg-[var(--ob-sheet)] px-3 py-2 text-sm capitalize outline-none ring-1 ring-[var(--ob-line)] transition-colors focus-visible:ring-3 focus-visible:ring-[var(--ob-brand-soft)]', store.cardStyle === value && 'bg-[var(--ob-brand-soft)] text-[var(--ob-brand)] ring-[var(--ob-brand)]/40')}>{value.toLowerCase()}</button>
              ))}
            </div>
          </div>
        </div>
      </Disclosure>

      <Disclosure title="Messages & badges" icon={<MessageSquareIcon className="size-4.5 text-[var(--ob-brand)]" aria-hidden="true" />}>
        <div className="space-y-5 pt-1 pb-5">
          <div className="grid gap-4 @min-[32rem]:grid-cols-2">
            <Input id="welcome-message" label="Welcome message (optional)" value={store.welcomeMessage} error={issues.find((item) => item.field === 'welcome-message')?.message} onChange={(event) => updateStore({ welcomeMessage: event.target.value })} maxLength={160} />
            <Input id="announcement-bar" label="Announcement bar (optional)" value={store.announcementBar} error={issues.find((item) => item.field === 'announcement-bar')?.message} onChange={(event) => updateStore({ announcementBar: event.target.value })} maxLength={100} />
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between gap-3">
              <FieldLabel>Hero badges</FieldLabel>
              <Button type="button" variant="ghost" size="sm" onClick={() => updateStore({ heroBadges: [...store.heroBadges, ''] })}><PlusIcon /> Add badge</Button>
            </div>
            <div className="space-y-2">
              {store.heroBadges.length ? store.heroBadges.map((badge, index) => (
                <div key={`hero-badge-${index}`} className="flex gap-2">
                  <input id={`hero-badge-${index}`} value={badge} maxLength={60} onChange={(event) => updateHeroBadge(index, event.target.value)} aria-label={`Hero badge ${index + 1}`} className="h-10 min-w-0 flex-1 rounded-lg border border-[var(--ob-line)] bg-[var(--ob-sheet)] px-3 text-sm outline-none focus:border-[var(--ob-brand)] focus:ring-3 focus:ring-[var(--ob-brand-soft)]" />
                  <Button type="button" variant="ghost" size="sm" aria-label={`Remove hero badge ${index + 1}`} onClick={() => updateStore({ heroBadges: store.heroBadges.filter((_, badgeIndex) => badgeIndex !== index) })}><Trash2Icon /></Button>
                </div>
              )) : <p className="text-xs text-[var(--ob-ink-soft)]">No hero badges added.</p>}
            </div>
          </div>

          <div>
            <FieldLabel>Trust strip</FieldLabel>
            <div className="grid gap-2 @min-[32rem]:grid-cols-2">
              {store.trustStrip.map((badge) => (
                <label key={badge.id} className="flex items-start gap-3 rounded-lg bg-[var(--ob-sheet)] p-3 ring-1 ring-[var(--ob-line)] transition-colors hover:bg-[var(--ob-canvas)]">
                  <input type="checkbox" checked={badge.enabled} onChange={(event) => updateStore({ trustStrip: store.trustStrip.map((item) => item.id === badge.id ? { ...item, enabled: event.target.checked } : item) })} className="mt-1" />
                  <span><strong className="block text-sm">{badge.title}</strong><span className="text-xs text-[var(--ob-ink-soft)]">{badge.subtitle}</span></span>
                </label>
              ))}
            </div>
          </div>
        </div>
      </Disclosure>

      <Disclosure open title="Logo & banner" icon={<ImageIcon className="size-4.5 text-[var(--ob-brand)]" aria-hidden="true" />}>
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
