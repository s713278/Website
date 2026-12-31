import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { ArrowLeft } from 'lucide-react'
import { Link, useLocation } from 'react-router-dom'
import { AdminVendorAddressPicker } from '@/modules/admin/components/AdminVendorAddressPicker'
import { readAdminVendorsListState } from '@/modules/admin/lib/vendor-list'
import type { VendorAddressPlace } from '@/modules/admin/lib/vendor-address-location'
import {
  EMPTY_VENDOR_CREATE,
  VENDOR_FULFILLMENT_OPTIONS,
  VENDOR_REFERRAL_SOURCES,
  validateVendorCreate,
  vendorCreateBody,
  type CreatedVendorProfile,
  type VendorCreateField,
  type VendorCreateFields,
} from '@/modules/admin/lib/vendor-create'
import {
  getErrorMessage,
  isApiError,
  platformCategoriesService,
  platformVendorsService,
  vendorCreateFailureDisplay,
} from '@/shared/api'
import { Button, Input, LoadError } from '@/shared/components'
import { Textarea } from '@/components/ui/textarea'
import { LIST_SELECT_CLASS } from '@/shared/lib/list-paging'
import { cn } from '@/shared/lib/utils'

const FIELD_ORDER: VendorCreateField[] = [
  'businessName',
  'businessType',
  'description',
  'ownerName',
  'contactPerson',
  'contactNumber',
  'email',
  'address1',
  'city',
  'district',
  'state',
  'zipCode',
  'country',
  'referredSource',
  'referredBy',
  'fulfillmentType',
]

const FIELD_CONTROL = 'h-10 rounded-lg'
const SELECT_CONTROL = cn(LIST_SELECT_CLASS, 'h-10 w-full rounded-lg font-normal')

function RequiredMark() {
  return <span aria-hidden="true" className="text-destructive"> *</span>
}

function Field({
  id,
  label,
  required,
  error,
  hint,
  className,
  children,
}: {
  id: string
  label: string
  required?: boolean
  error?: string
  hint?: string
  className?: string
  children: ReactNode
}) {
  const hintId = hint ? `${id}-hint` : undefined
  const errorId = error ? `${id}-error` : undefined
  return (
    <div className={cn('grid content-start gap-1', className)}>
      <label htmlFor={id} className="text-sm font-medium text-foreground">
        {label}
        {required ? <RequiredMark /> : null}
      </label>
      {children}
      {hint ? <p id={hintId} className="text-xs text-[var(--md-muted)]">{hint}</p> : null}
      {error ? <p id={errorId} className="text-xs text-destructive">{error}</p> : null}
    </div>
  )
}

function FormCard({ children }: { children: ReactNode }) {
  return (
    <div className="max-w-3xl rounded-xl border border-[var(--vc-edge)] bg-white p-3 dark:bg-card">
      {children}
    </div>
  )
}

/** Saves a vendor profile. Catalog import is a separate screen. */
export function AdminVendorCreatePage() {
  const location = useLocation()
  const [vendorsList] = useState(() => readAdminVendorsListState(location.state))
  const backState = vendorsList ? { vendorsList } : undefined
  const formId = useId()

  const [fields, setFields] = useState<VendorCreateFields>(EMPTY_VENDOR_CREATE)
  const [errors, setErrors] = useState<Partial<Record<VendorCreateField, string>>>({})
  const [businessTypes, setBusinessTypes] = useState<Array<{ id: number; name: string }> | null>(null)
  const [typesError, setTypesError] = useState('')
  const [typesToken, setTypesToken] = useState(0)
  const [saving, setSaving] = useState(false)
  const [failure, setFailure] = useState<{ reason: string; message: string } | null>(null)
  const [created, setCreated] = useState<(CreatedVendorProfile & { mobile: string; name: string }) | null>(null)

  const mountedRef = useRef(true)
  const controllerRef = useRef<AbortController | null>(null)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      controllerRef.current?.abort()
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    const controller = new AbortController()
    setTypesError('')
    void platformCategoriesService
      .listBusinessTypes({ signal: controller.signal })
      .then((types) => {
        if (!cancelled) setBusinessTypes(types)
      })
      .catch((err: unknown) => {
        if (!cancelled) setTypesError(getErrorMessage(err, 'Could not load business types'))
      })
    return () => {
      cancelled = true
      controller.abort()
    }
  }, [typesToken])

  const setField = (key: VendorCreateField, value: string) => {
    setFields((current) => ({ ...current, [key]: value }))
    setErrors((current) => (current[key] ? { ...current, [key]: undefined } : current))
  }

  const applyPlace = (place: VendorAddressPlace) => {
    setFields((current) => ({
      ...current,
      address1: place.address1 || current.address1,
      city: place.city || current.city,
      district: place.district || current.district,
      state: place.state || current.state,
      zipCode: place.zipCode || current.zipCode,
      country: place.country || current.country,
    }))
    setErrors((current) => ({
      ...current,
      address1: undefined,
      city: undefined,
      district: undefined,
      state: undefined,
      zipCode: undefined,
      country: undefined,
    }))
  }

  const describedBy = (key: VendorCreateField, hint?: boolean) => {
    const ids = [hint ? `${formId}-${key}-hint` : '', errors[key] ? `${formId}-${key}-error` : ''].filter(Boolean)
    return ids.join(' ') || undefined
  }

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (saving || created) return
    const nextErrors = validateVendorCreate(fields)
    setErrors(nextErrors)
    setFailure(null)
    const first = FIELD_ORDER.find((key) => nextErrors[key])
    if (first) {
      requestAnimationFrame(() => document.getElementById(`${formId}-${first}`)?.focus())
      return
    }

    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    setSaving(true)
    const mobile = fields.contactNumber.trim()
    const name = fields.businessName.trim()
    void platformVendorsService
      .create(vendorCreateBody(fields), { signal: controller.signal })
      .then((result) => {
        if (!mountedRef.current || controller.signal.aborted) return
        setCreated({ ...result, mobile, name })
      })
      .catch((err: unknown) => {
        if (!mountedRef.current || controller.signal.aborted) return
        const lines = isApiError(err) ? vendorCreateFailureDisplay(err.body) : { reason: '', message: '' }
        if (lines.contactNumber) {
          setErrors((current) => ({ ...current, contactNumber: lines.contactNumber }))
          setFailure(null)
          requestAnimationFrame(() => document.getElementById(`${formId}-contactNumber`)?.focus())
          return
        }
        setFailure({
          reason: lines.reason,
          message: lines.message || getErrorMessage(err, 'Could not create the vendor profile'),
        })
      })
      .finally(() => {
        if (!mountedRef.current || controller.signal.aborted) return
        controllerRef.current = null
        setSaving(false)
      })
  }

  return (
    <div className="max-w-3xl space-y-3">
      <Link
        to="/admin/vendors"
        state={backState}
        className="inline-flex min-h-10 items-center gap-1.5 text-sm font-medium text-[var(--md-muted)] transition hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        All vendors
      </Link>

      {created ? (
        <FormCard>
          <div role="status" className="space-y-3">
            {created.message ? (
              <p className="text-sm font-medium text-foreground">{created.message}</p>
            ) : null}
            <p className="text-sm text-[var(--md-muted)]">
              {created.name} · id {created.id} · mobile {created.mobile}
            </p>
            <p className="text-sm text-[var(--md-muted)]">
              Import catalog needs vendor id {created.id} and mobile {created.mobile}.
            </p>
            <div className="flex flex-wrap gap-2.5">
              <Button asChild variant="outline" className="bg-white">
                <Link to="/admin/vendors" state={backState}>Back to vendors</Link>
              </Button>
              <Button asChild>
                <Link
                  to={`/admin/vendors/catalog/${created.id}`}
                  state={{
                    ...(vendorsList ? { vendorsList } : {}),
                    catalogVendor: { id: created.id, name: created.name, mobile: created.mobile },
                  }}
                >
                  Import catalog
                </Link>
              </Button>
            </div>
          </div>
        </FormCard>
      ) : (
        <FormCard>
          <div className="space-y-3">
            {typesError ? (
              <LoadError message={typesError} onRetry={() => setTypesToken((token) => token + 1)} />
            ) : null}

            {failure ? (
              <div role="alert" className="rounded-[var(--vc-radius)] border border-destructive/30 bg-destructive/5 p-3 text-sm">
                {failure.reason ? <p className="font-medium text-destructive">{failure.reason}</p> : null}
                <p className={failure.reason ? 'mt-1 text-destructive' : 'font-medium text-destructive'}>{failure.message}</p>
              </div>
            ) : null}

            <form className="grid gap-2.5 sm:grid-cols-2" noValidate onSubmit={handleSubmit}>
              <Field id={`${formId}-businessName`} label="Business name" required error={errors.businessName}>
                <Input
                  id={`${formId}-businessName`}
                  className={FIELD_CONTROL}
                  value={fields.businessName}
                  autoComplete="organization"
                  aria-invalid={Boolean(errors.businessName) || undefined}
                  aria-describedby={describedBy('businessName')}
                  onChange={(event) => setField('businessName', event.target.value)}
                />
              </Field>
              <Field id={`${formId}-businessType`} label="Business type" required error={errors.businessType}>
                <select
                  id={`${formId}-businessType`}
                  className={SELECT_CONTROL}
                  value={fields.businessType}
                  aria-invalid={Boolean(errors.businessType) || undefined}
                  aria-describedby={describedBy('businessType')}
                  onChange={(event) => setField('businessType', event.target.value)}
                >
                  <option value="">Choose a type</option>
                  {(businessTypes ?? []).map((type) => (
                    <option key={type.id} value={type.name}>{type.name}</option>
                  ))}
                </select>
              </Field>
              <Field id={`${formId}-description`} label="Description" className="sm:col-span-2">
                <Textarea
                  id={`${formId}-description`}
                  className="min-h-12 rounded-lg"
                  value={fields.description}
                  onChange={(event) => setField('description', event.target.value)}
                />
              </Field>
              <Field id={`${formId}-ownerName`} label="Owner name" required error={errors.ownerName}>
                <Input
                  id={`${formId}-ownerName`}
                  className={FIELD_CONTROL}
                  value={fields.ownerName}
                  autoComplete="name"
                  aria-invalid={Boolean(errors.ownerName) || undefined}
                  aria-describedby={describedBy('ownerName')}
                  onChange={(event) => setField('ownerName', event.target.value)}
                />
              </Field>
              <Field id={`${formId}-contactPerson`} label="Contact person" required error={errors.contactPerson}>
                <Input
                  id={`${formId}-contactPerson`}
                  className={FIELD_CONTROL}
                  value={fields.contactPerson}
                  autoComplete="name"
                  aria-invalid={Boolean(errors.contactPerson) || undefined}
                  aria-describedby={describedBy('contactPerson')}
                  onChange={(event) => setField('contactPerson', event.target.value)}
                />
              </Field>
              <Field
                id={`${formId}-contactNumber`}
                label="Contact number"
                required
                error={errors.contactNumber}
                hint="10-digit mobile number, starting with 6, 7, 8, or 9."
              >
                <Input
                  id={`${formId}-contactNumber`}
                  className={FIELD_CONTROL}
                  value={fields.contactNumber}
                  inputMode="numeric"
                  maxLength={10}
                  autoComplete="tel"
                  aria-invalid={Boolean(errors.contactNumber) || undefined}
                  aria-describedby={describedBy('contactNumber', true)}
                  onChange={(event) => setField('contactNumber', event.target.value)}
                />
              </Field>
              <Field id={`${formId}-email`} label="Email" error={errors.email}>
                <Input
                  id={`${formId}-email`}
                  className={FIELD_CONTROL}
                  type="email"
                  value={fields.email}
                  autoComplete="email"
                  aria-invalid={Boolean(errors.email) || undefined}
                  aria-describedby={describedBy('email')}
                  onChange={(event) => setField('email', event.target.value)}
                />
              </Field>

              <Field id={`${formId}-address1`} label="Address line" className="sm:col-span-2">
                <AdminVendorAddressPicker
                  addressId={`${formId}-address1`}
                  address1={fields.address1}
                  describedBy={describedBy('address1')}
                  onAddress1={(value) => setField('address1', value)}
                  onPlace={applyPlace}
                />
              </Field>
              <div className="grid gap-2.5 sm:col-span-2 sm:grid-cols-3">
                <Field id={`${formId}-city`} label="City">
                  <Input id={`${formId}-city`} className={FIELD_CONTROL} value={fields.city} autoComplete="address-level2" onChange={(event) => setField('city', event.target.value)} />
                </Field>
                <Field id={`${formId}-district`} label="District">
                  <Input id={`${formId}-district`} className={FIELD_CONTROL} value={fields.district} onChange={(event) => setField('district', event.target.value)} />
                </Field>
                <Field id={`${formId}-state`} label="State">
                  <Input id={`${formId}-state`} className={FIELD_CONTROL} value={fields.state} autoComplete="address-level1" onChange={(event) => setField('state', event.target.value)} />
                </Field>
              </div>
              <Field id={`${formId}-zipCode`} label="PIN code" error={errors.zipCode} hint="6-digit PIN code.">
                <Input
                  id={`${formId}-zipCode`}
                  className={FIELD_CONTROL}
                  value={fields.zipCode}
                  inputMode="numeric"
                  maxLength={6}
                  autoComplete="postal-code"
                  aria-invalid={Boolean(errors.zipCode) || undefined}
                  aria-describedby={describedBy('zipCode', true)}
                  onChange={(event) => setField('zipCode', event.target.value)}
                />
              </Field>
              <Field id={`${formId}-country`} label="Country">
                <Input id={`${formId}-country`} className={FIELD_CONTROL} value={fields.country} autoComplete="country-name" onChange={(event) => setField('country', event.target.value)} />
              </Field>

              <div className="grid gap-2.5 sm:col-span-2 sm:grid-cols-3">
                <Field id={`${formId}-referredSource`} label="Referred source">
                  <select
                    id={`${formId}-referredSource`}
                    className={SELECT_CONTROL}
                    value={fields.referredSource}
                    onChange={(event) => setField('referredSource', event.target.value)}
                  >
                    <option value="">Choose a source</option>
                    {VENDOR_REFERRAL_SOURCES.map((option) => (
                      <option key={option.value} value={option.value}>{option.label}</option>
                    ))}
                  </select>
                </Field>
                <Field id={`${formId}-referredBy`} label="Referred by" error={errors.referredBy} hint="Referrer id, for example 1001.">
                  <Input
                    id={`${formId}-referredBy`}
                    className={FIELD_CONTROL}
                    value={fields.referredBy}
                    inputMode="numeric"
                    aria-invalid={Boolean(errors.referredBy) || undefined}
                    aria-describedby={describedBy('referredBy', true)}
                    onChange={(event) => setField('referredBy', event.target.value)}
                  />
                </Field>
                <Field id={`${formId}-fulfillmentType`} label="Fulfilment" required error={errors.fulfillmentType}>
                  <select
                    id={`${formId}-fulfillmentType`}
                    className={SELECT_CONTROL}
                    value={fields.fulfillmentType}
                    aria-invalid={Boolean(errors.fulfillmentType) || undefined}
                    aria-describedby={describedBy('fulfillmentType')}
                    onChange={(event) => setField('fulfillmentType', event.target.value)}
                  >
                    <option value="">Choose fulfilment</option>
                    {VENDOR_FULFILLMENT_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>{option.label}</option>
                    ))}
                  </select>
                </Field>
              </div>

              <div className="flex flex-wrap gap-2.5 sm:col-span-2">
                <Button asChild variant="outline" className="bg-white">
                  <Link to="/admin/vendors" state={backState}>Cancel</Link>
                </Button>
                <Button type="submit" pending={saving} disabled={businessTypes === null && !typesError}>
                  Create vendor
                </Button>
              </div>
            </form>
          </div>
        </FormCard>
      )}
    </div>
  )
}
