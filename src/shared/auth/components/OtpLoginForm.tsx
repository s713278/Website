import { useEffect, useRef, useState, type FormEvent } from 'react'
import { CircleCheck, MessageCircle } from 'lucide-react'
import { REGEXP_ONLY_DIGITS } from 'input-otp'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { loginPathForRole } from '@/app/router/role-home'
import { resolveLandingPath } from '@/app/router/vendor-landing'
import logoDarkMd from '@/assets/logo_dark_md.png'
import { InputOTP, InputOTPGroup, InputOTPSlot } from '@/components/ui/input-otp'
import { StoreBrandLogo } from '@/modules/storefront/components/StoreBrandLogo'
import {
  authService,
  getErrorMessage,
  isValidMobile,
  OTP_LENGTH,
  OTP_RESEND_SECONDS,
} from '@/shared/api'
import { useAuthStore } from '@/shared/auth/store/auth-store'
import { Button } from '@/shared/components'
import type { SignInScreenRole } from '@/shared/types'

type Step = 'phone' | 'otp'

type OtpLoginFormProps = {
  role: SignInScreenRole
  shopName?: string
  shopLogoUrl?: string
  from?: string
}

export function OtpLoginForm({
  role,
  shopName,
  shopLogoUrl,
  from: fromProp,
}: OtpLoginFormProps) {
  const navigate = useNavigate()
  const location = useLocation()
  const completeOtpLogin = useAuthStore((s) => s.completeOtpLogin)
  const from =
    fromProp || (location.state as { from?: string } | null)?.from
  const isVendor = role === 'vendor'
  const shop = !isVendor && shopName ? { name: shopName, logoUrl: shopLogoUrl } : null

  const [step, setStep] = useState<Step>('phone')
  const [phone, setPhone] = useState('')
  const [otp, setOtp] = useState('')
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)
  const [verifying, setVerifying] = useState(false)
  const [cooldown, setCooldown] = useState(0)
  const requestGen = useRef(0)

  useEffect(() => {
    if (cooldown <= 0) return
    const id = window.setTimeout(() => setCooldown((value) => value - 1), 1000)
    return () => window.clearTimeout(id)
  }, [cooldown])

  useEffect(() => {
    return () => {
      requestGen.current += 1
    }
  }, [])

  async function sendOtp() {
    setError('')
    if (!isValidMobile(phone)) {
      setError('Enter a valid 10-digit WhatsApp number.')
      return
    }

    const gen = ++requestGen.current
    setSending(true)
    try {
      await authService.requestOtp({ phone, role })
      if (gen !== requestGen.current) return
      setStep('otp')
      setOtp('')
      setCooldown(OTP_RESEND_SECONDS)
    } catch (err) {
      if (gen !== requestGen.current) return
      setError(getErrorMessage(err, 'Could not send OTP. Try again.'))
    } finally {
      if (gen === requestGen.current) setSending(false)
    }
  }

  async function onVerify(event: FormEvent) {
    event.preventDefault()
    setError('')
    const code = otp.replace(/\D/g, '')
    if (code.length !== OTP_LENGTH) {
      setError(`Enter the ${OTP_LENGTH}-digit OTP.`)
      return
    }

    const gen = ++requestGen.current
    setVerifying(true)
    try {
      const session = await authService.verifyOtp({ phone, otp: code, role })
      if (gen !== requestGen.current) return
      completeOtpLogin(session)
      // Resolved before navigating: a vendor whose store is already submitted goes
      // straight to their dashboard instead of flashing through the setup wizard.
      const destination = await resolveLandingPath(session.user, from, session.signInVendors)
      if (gen !== requestGen.current) return
      navigate(destination, { replace: true })
    } catch (err) {
      if (gen !== requestGen.current) return
      setError(getErrorMessage(err, 'Invalid or expired OTP. Try again.'))
    } finally {
      if (gen === requestGen.current) setVerifying(false)
    }
  }

  const heading =
    step === 'otp'
      ? 'Enter the OTP'
      : isVendor
        ? 'Sign in to your shop'
        : shop
          ? `Sign in to order from ${shop.name}`
          : 'Sign in to MithraDirect'
  const lead = isVendor
    ? 'New to MithraDirect? The same number sets up your shop.'
    : shop
      ? `${shop.name} uses your WhatsApp number to reach you about your order.`
      : 'Shops use your WhatsApp number to reach you about your orders.'
  const errorId = error ? 'login-error' : undefined
  const phoneComplete = isValidMobile(phone)
  const linkClass =
    'rounded font-semibold text-[var(--md-green-700)] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--md-green-600)]'

  return (
    <div className="md-login h-dvh overflow-hidden bg-white lg:grid lg:grid-cols-2">
      <div className="flex h-full min-h-0 flex-col">
        {/* Phones get the awning instead of the street, which has no room beside the form. */}
        <div className="md-login-awning md-awning mb-1 shrink-0 lg:hidden" aria-hidden />
        <header className="md-login-header flex shrink-0 items-center justify-between gap-4 px-6 py-5 sm:px-10">
          {shop ? (
            <Link to={from || '/stores'} aria-label={shop.name}>
              <StoreBrandLogo storeName={shop.name} logoUrl={shop.logoUrl} />
            </Link>
          ) : (
            <Link to="/" aria-label="Mithra Direct home">
              <img
                src={logoDarkMd}
                alt="Mithra Direct — Shop Local, Support Local, Grow Together"
                className="h-10 w-auto sm:h-11"
              />
            </Link>
          )}
          <Link
            to={shop ? from || '/stores' : '/'}
            className="inline-flex min-h-11 items-center rounded text-sm font-medium text-[var(--md-muted)] hover:text-[var(--md-green-700)] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--md-green-600)]"
          >
            {shop ? 'Back to shop' : 'Back to home'}
          </Link>
        </header>

        <main className="md-login-main flex min-h-0 flex-1 flex-col px-6 pb-12 pt-12 sm:px-10 sm:pt-16 lg:justify-center lg:pb-24 lg:pt-6">
          <div
            key={step}
            className="mx-auto w-full max-w-[24rem] animate-in fade-in-0 slide-in-from-bottom-2 duration-300 motion-reduce:animate-none"
          >
            <h1 className="text-balance text-center font-display text-[1.75rem] font-semibold leading-tight tracking-[-0.02em] text-[var(--md-ink)] sm:text-3xl">
              {heading}
            </h1>

            {step === 'phone' ? (
              <>
                <p className="md-login-lead mt-2 text-balance text-center text-[0.9375rem] leading-relaxed text-[var(--md-muted)]">{lead}</p>
                <form
                  className="mt-8"
                  noValidate
                  onSubmit={(event) => {
                    event.preventDefault()
                    void sendOtp()
                  }}
                >
                  <div
                    className={
                      'md-login-phone-field flex h-16 items-center rounded-2xl border bg-white transition-colors focus-within:ring-4 motion-reduce:transition-none ' +
                      (error
                        ? 'border-[var(--md-danger)] focus-within:ring-[var(--md-danger)]/15'
                        : 'border-slate-300 focus-within:border-[var(--md-green-600)] focus-within:ring-[var(--md-green-600)]/15')
                    }
                  >
                    <MessageCircle className="mx-4 size-5 shrink-0 text-slate-500" aria-hidden />
                    <span className="h-8 w-px shrink-0 bg-slate-200" aria-hidden />
                    <div className="flex min-w-0 flex-1 flex-col justify-center px-3">
                      <label className="text-xs text-[var(--md-muted)]" htmlFor="phone">
                        WhatsApp number
                      </label>
                      <div className="flex items-baseline gap-1.5 text-base font-medium tabular-nums">
                        <span className="text-slate-500">+91</span>
                        <input
                          id="phone"
                          name="phone"
                          type="tel"
                          inputMode="numeric"
                          autoComplete="tel-national"
                          autoFocus
                          maxLength={10}
                          required
                          aria-invalid={error ? true : undefined}
                          aria-describedby={['phone-help', errorId].filter(Boolean).join(' ')}
                          placeholder="10-digit number"
                          value={phone}
                          onChange={(e) => setPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
                          className="min-w-0 flex-1 bg-transparent text-[var(--md-ink)] caret-[var(--md-green-700)] outline-none placeholder:font-normal placeholder:normal-nums placeholder:text-[var(--md-muted)]"
                        />
                      </div>
                    </div>
                    {phoneComplete ? (
                      <CircleCheck className="mr-4 size-5 shrink-0 fill-[var(--md-green-600)] text-white" aria-hidden />
                    ) : null}
                  </div>
                  {error ? (
                    <p id={errorId} role="alert" className="mt-2 text-sm text-[var(--md-danger)]">
                      {error}
                    </p>
                  ) : null}
                  <p id="phone-help" className="mt-2 text-sm text-[var(--md-muted)]">
                    We’ll send a {OTP_LENGTH}-digit OTP to this number on WhatsApp.
                  </p>
                  <Button type="submit" size="lg" fullWidth className="mt-6 h-12 rounded-xl" disabled={sending} pending={sending}>
                    {sending ? 'Sending OTP…' : 'Send OTP'}
                  </Button>
                </form>

                {/* Phone step only: leaving mid-OTP would abandon a code that was already sent. */}
                {isVendor || !shop ? (
                  <p className="md-login-switch mt-8 text-center text-sm text-[var(--md-muted)]">
                    {isVendor ? 'Shopping, not selling?' : 'Selling on MithraDirect?'}{' '}
                    <Link to={loginPathForRole(isVendor ? 'customer' : 'vendor')} className={linkClass}>
                      {isVendor ? 'Sign in as a customer' : 'Sign in to your shop'}
                    </Link>
                  </p>
                ) : null}
              </>
            ) : (
              <>
                <p id="otp-sent-to" className="mt-2 text-balance text-center text-[0.9375rem] leading-relaxed text-[var(--md-muted)]">
                  {/* Number on one line, the link below it: the same structure as the setup wizard. */}
                  <span className="block">
                    <span className="md-login-sent-label">Sent on WhatsApp to </span>
                    <span className="whitespace-nowrap font-medium tabular-nums text-[var(--md-ink)]">
                      +91 {phone.slice(0, 5)} {phone.slice(5)}
                    </span>
                  </span>
                  <button
                    type="button"
                    className={`${linkClass} inline-flex min-h-11 items-center disabled:text-[var(--md-muted)]`}
                    disabled={sending || verifying}
                    onClick={() => {
                      setStep('phone')
                      setOtp('')
                      setError('')
                      setCooldown(0)
                    }}
                  >
                    Change number
                  </button>
                </p>
                <form className="mt-8" noValidate onSubmit={onVerify}>
                  <InputOTP
                    id="otp"
                    name="otp"
                    autoFocus
                    required
                    maxLength={OTP_LENGTH}
                    pattern={REGEXP_ONLY_DIGITS}
                    aria-label={`${OTP_LENGTH}-digit OTP`}
                    aria-invalid={error ? true : undefined}
                    aria-describedby={['otp-sent-to', errorId].filter(Boolean).join(' ')}
                    value={otp}
                    onChange={setOtp}
                    containerClassName="justify-center"
                    // Password managers never store OTPs; their badge probe would only resize the field.
                    pushPasswordManagerStrategy="none"
                  >
                    <InputOTPGroup>
                      {Array.from({ length: OTP_LENGTH }, (_, i) => (
                        <InputOTPSlot
                          key={i}
                          index={i}
                          aria-invalid={error ? true : undefined}
                          className="md-login-otp-cell size-13 text-xl"
                        />
                      ))}
                    </InputOTPGroup>
                  </InputOTP>
                  {error ? (
                    <p id={errorId} role="alert" className="mt-2 text-center text-sm text-[var(--md-danger)]">
                      {error}
                    </p>
                  ) : null}
                  <Button type="submit" size="lg" fullWidth className="mt-6 h-12 rounded-xl" disabled={verifying} pending={verifying}>
                    {verifying ? 'Verifying…' : 'Verify & continue'}
                  </Button>
                  <p className="md-login-resend mt-5 text-center text-sm text-[var(--md-muted)]">
                    Didn’t get it?{' '}
                    <button
                      type="button"
                      className={`${linkClass} inline-flex min-h-11 items-center disabled:font-medium disabled:text-[var(--md-muted)] disabled:no-underline`}
                      disabled={cooldown > 0 || sending || verifying}
                      aria-busy={sending || undefined}
                      onClick={() => void sendOtp()}
                    >
                      {cooldown > 0 ? `Resend OTP in ${cooldown}s` : sending ? 'Sending OTP…' : 'Resend OTP'}
                    </button>
                  </p>
                </form>
              </>
            )}
          </div>
        </main>
      </div>

      <aside className="hidden h-full min-h-0 items-center p-3 lg:flex" aria-hidden>
        <div className="flex aspect-[667/617] max-h-full min-h-0 w-full flex-col overflow-hidden rounded-[2rem] bg-[#ecfdf5]">
          <div className="md-login-art-copy flex-none px-8 pb-4 pt-10 xl:px-12 xl:pt-14">
            <p className="max-w-md text-balance font-display text-[1.75rem] font-semibold leading-snug tracking-[-0.02em] text-[var(--md-green-800)] xl:text-[2rem]">
              {isVendor ? 'Turn your Instagram into a digital store.' : 'Order from the shops around you.'}
            </p>
          </div>
          <div className="flex min-h-0 flex-1 items-end">
            <img
              src="/images/auth/instagram-to-store-phone.png"
              alt=""
              width={1536}
              height={1024}
              fetchPriority="high"
              className="block h-auto max-h-full w-full object-contain object-bottom [mask-image:linear-gradient(to_bottom,transparent,#000_8%)]"
            />
          </div>
        </div>
      </aside>
    </div>
  )
}
