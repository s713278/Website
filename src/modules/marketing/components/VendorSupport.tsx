import { useCallback, useEffect, useRef, useState, type MutableRefObject, type ReactNode, type RefObject } from 'react'
import { Link } from 'react-router-dom'
import {
  ChevronLeft,
  ChevronRight,
  Info,
  MessageCircleQuestion,
  Phone,
  Play,
  SlidersHorizontal,
  Users,
  X,
  type LucideIcon,
} from 'lucide-react'
import {
  VENDOR_SUPPORT_DISPLAY,
  VENDOR_SUPPORT_TOPICS,
  vendorSupportMessage,
  vendorSupportWhatsAppHref,
  type VendorSupportTopic,
} from '@/modules/marketing/lib/vendor-support'
import { Button } from '@/shared/components'
import { cn } from '@/shared/lib/utils'
import { WhatsAppLogo } from './ChannelLogos'

const TOPIC_ICONS: Record<VendorSupportTopic['id'], LucideIcon> = {
  onboarding: Users,
  demo: Play,
  others: MessageCircleQuestion,
  custom: SlidersHorizontal,
}

const focusRing =
  'outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600'

type VendorSupportProps = {
  /** Footer Support calls this with the button that opened the panel, so close can return focus there. */
  openSupport: MutableRefObject<(opener: HTMLElement) => void>
}

export function VendorSupport({ openSupport }: VendorSupportProps) {
  const dockRef = useRef<HTMLDivElement>(null)
  const fabRef = useRef<HTMLButtonElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  const openerRef = useRef<HTMLElement | null>(null)
  const openRef = useRef(false)
  const wasOpen = useRef(false)
  const returnFocusId = useRef<string | null>(null)
  const topicButtons = useRef(new Map<string, HTMLButtonElement>())
  const [open, setOpen] = useState(false)
  const [topicId, setTopicId] = useState<VendorSupportTopic['id'] | null>(null)

  const topic = VENDOR_SUPPORT_TOPICS.find((item) => item.id === topicId) ?? null

  const close = useCallback(() => {
    openRef.current = false
    setOpen(false)
  }, [])

  const reveal = useCallback((opener: HTMLElement) => {
    openerRef.current = opener
    if (openRef.current) {
      closeRef.current?.focus()
      return
    }
    openRef.current = true
    returnFocusId.current = null
    setTopicId(null)
    setOpen(true)
  }, [])

  useEffect(() => {
    openSupport.current = reveal
  }, [openSupport, reveal])

  function showList(focusId?: VendorSupportTopic['id']) {
    returnFocusId.current = focusId ?? null
    setTopicId(null)
  }

  useEffect(() => {
    if (topicId || !returnFocusId.current) return
    const id = returnFocusId.current
    returnFocusId.current = null
    topicButtons.current.get(id)?.focus()
  }, [topicId])

  useEffect(() => {
    if (!open) {
      if (wasOpen.current) openerRef.current?.focus()
      wasOpen.current = false
      return
    }
    wasOpen.current = true

    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') close()
    }
    function onFocusIn(event: FocusEvent) {
      if (dockRef.current?.contains(event.target as Node)) return
      closeRef.current?.focus()
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('focusin', onFocusIn)
    closeRef.current?.focus()
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('focusin', onFocusIn)
    }
  }, [open, close])

  return (
    <>
      {open ? <div className="fixed inset-0 z-[44]" onClick={close} /> : null}
      <div
        ref={dockRef}
        className="pointer-events-none fixed z-[45] flex w-[min(22.5rem,calc(100%-2rem))] flex-col items-end gap-2.5"
        style={{
          right: 'max(1rem, env(safe-area-inset-right, 0px))',
          bottom: 'max(1rem, env(safe-area-inset-bottom, 0px))',
        }}
      >
        {open ? (
          <section
            id="vendor-support-panel"
            role="dialog"
            aria-labelledby="vendor-support-title"
            aria-modal="false"
            className="vendor-support-panel pointer-events-auto flex w-full min-h-0 flex-col overflow-hidden rounded-[1.75rem] border border-slate-200 bg-white shadow-[0_18px_50px_rgba(6,78,59,0.2)] motion-safe:animate-[vendor-support-in_0.18s_ease]"
          >
            <SupportHeader closeRef={closeRef} onClose={close} />
            <div className="min-h-0 flex-1 overflow-auto overscroll-contain px-3.5 pt-3 pb-2">
              {topic ? <TopicDetail topic={topic} onBack={() => showList(topic.id)} /> : <TopicList topicButtons={topicButtons} onSelect={setTopicId} />}
            </div>
            {topic ? <TopicActions topic={topic} /> : <HelpNote />}
          </section>
        ) : null}
        <button
          ref={fabRef}
          type="button"
          className={cn(
            'pointer-events-auto flex min-h-11 items-center gap-2 self-end rounded-full border border-slate-200 bg-white py-1 pr-3.5 pl-1 text-left text-slate-950 shadow-[0_14px_36px_rgba(6,78,59,0.16)] hover:border-emerald-400',
            focusRing,
            open && 'ring-2 ring-emerald-500/40',
          )}
          aria-expanded={open}
          aria-controls="vendor-support-panel"
          onClick={() => (openRef.current ? close() : fabRef.current && reveal(fabRef.current))}
        >
          <span className="grid size-9 place-items-center rounded-full bg-emerald-600 text-white" aria-hidden>
            <WhatsAppLogo tone="current" className="size-5" />
          </span>
          <span className="grid gap-px">
            <span className="font-display text-sm font-bold tracking-wide whitespace-nowrap">{VENDOR_SUPPORT_DISPLAY}</span>
            <span className="text-[11px] font-semibold text-slate-500">Vendor support</span>
          </span>
        </button>
      </div>
    </>
  )
}

function SupportHeader({ closeRef, onClose }: { closeRef: RefObject<HTMLButtonElement | null>; onClose: () => void }) {
  return (
    <header className="vendor-support-head relative shrink-0 overflow-hidden bg-gradient-to-br from-emerald-600 to-emerald-800 px-4 pt-3 pb-7 text-white">
      <div className="pointer-events-none absolute -top-8 -right-6 size-32 rounded-full bg-white/10" aria-hidden />
      <SupportHeadset />
      <div className="relative z-10 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="vendor-support-title" className="font-display text-xl leading-none font-bold">Support</h2>
          <a
            href={vendorSupportWhatsAppHref()}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`WhatsApp ${VENDOR_SUPPORT_DISPLAY}`}
            className={`mt-1.5 inline-flex max-w-full items-center gap-1.5 font-display text-sm font-bold tracking-wide ${focusRing}`}
          >
            <Phone className="size-3.5 shrink-0" aria-hidden />
            <span className="truncate">{VENDOR_SUPPORT_DISPLAY}</span>
          </a>
          <p className="vendor-support-subtitle mt-0.5 text-xs text-white/80">Onboarding, demo, Others, customization</p>
        </div>
        <button
          ref={closeRef}
          id="vendor-support-close"
          type="button"
          aria-label="Close support"
          className={`grid size-9 shrink-0 place-items-center rounded-full bg-white/20 text-white hover:bg-white/30 ${focusRing}`}
          onClick={onClose}
        >
          <X className="size-4" />
        </button>
      </div>
      <svg viewBox="0 0 400 32" preserveAspectRatio="none" className="vendor-support-wave absolute inset-x-0 bottom-0 h-6 w-full text-white" aria-hidden>
        <path fill="currentColor" d="M0 32V16c48 14 88 16 132 4s88-22 132-10 88 16 136 8v14H0z" />
      </svg>
    </header>
  )
}

function SupportHeadset() {
  return (
    <svg viewBox="0 0 128 108" className="vendor-support-art pointer-events-none absolute top-1.5 right-12 h-16 w-20" aria-hidden>
      <path d="M36 62c0-22 14-38 36-38s36 16 36 38" fill="none" stroke="#d1fae5" strokeWidth="7" strokeLinecap="round" />
      <rect x="22" y="54" width="18" height="28" rx="8" fill="#ecfdf5" />
      <rect x="90" y="50" width="18" height="28" rx="8" fill="#a7f3d0" />
      <path d="M40 80c10 12 22 16 34 12" fill="none" stroke="#d1fae5" strokeWidth="4" strokeLinecap="round" />
      <rect x="62" y="16" width="38" height="28" rx="12" fill="#ecfdf5" />
      <circle cx="74" cy="30" r="2.3" fill="#059669" />
      <circle cx="82" cy="30" r="2.3" fill="#059669" />
      <circle cx="90" cy="30" r="2.3" fill="#059669" />
      <path d="M104 14l5-8M112 20l8-2" stroke="#d1fae5" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  )
}

function TopicList({
  topicButtons,
  onSelect,
}: {
  topicButtons: MutableRefObject<Map<string, HTMLButtonElement>>
  onSelect: (id: VendorSupportTopic['id']) => void
}) {
  return (
    <>
      <h3 className="mb-2.5 flex items-center gap-2 px-1 text-sm font-bold text-slate-950">
        <span className="h-5 w-1 rounded-full bg-emerald-600" aria-hidden />
        How can we help you?
      </h3>
      <ul className="grid gap-2">
        {VENDOR_SUPPORT_TOPICS.map((item) => {
          const Icon = TOPIC_ICONS[item.id]
          return (
            <li key={item.id}>
              <button
                type="button"
                ref={(node) => {
                  if (node) topicButtons.current.set(item.id, node)
                  else topicButtons.current.delete(item.id)
                }}
                className={`flex w-full items-center gap-3 rounded-2xl border border-slate-200 bg-white px-2.5 py-2 text-left hover:border-emerald-300 hover:bg-emerald-50/70 ${focusRing}`}
                onClick={() => onSelect(item.id)}
              >
                <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-emerald-50 text-emerald-700" aria-hidden>
                  <Icon className="size-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-bold text-slate-950">{item.label}</span>
                  <span className="mt-0.5 block text-xs text-slate-500">{item.summary}</span>
                </span>
                <ChevronRight className="size-4 shrink-0 text-slate-400" aria-hidden />
              </button>
            </li>
          )
        })}
      </ul>
    </>
  )
}

function HelpNote() {
  return (
    <p className="vendor-support-banner mx-3.5 mb-3 flex shrink-0 items-center gap-2 rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700">
      <span className="grid size-6 place-items-center rounded-full bg-emerald-600 text-white" aria-hidden>
        <Info className="size-3.5" />
      </span>
      <span className="h-4 w-px bg-emerald-200" aria-hidden />
      We are here to help you!
    </p>
  )
}

function TopicDetail({ topic, onBack }: { topic: VendorSupportTopic; onBack: () => void }) {
  return (
    <>
      <button type="button" className={`vendor-support-back inline-flex min-h-9 items-center gap-1 text-xs font-semibold text-emerald-700 ${focusRing}`} onClick={onBack}>
        <ChevronLeft className="size-3.5" aria-hidden />
        All topics
      </button>
      <h3 className="mt-0.5 font-display text-lg font-bold text-slate-950">{topic.label}</h3>
      <p className="mt-2.5 text-[11px] font-bold tracking-[0.08em] text-slate-500 uppercase">WhatsApp message</p>
      <p className="mt-1 rounded-xl bg-emerald-50 px-3 py-2 text-xs leading-relaxed whitespace-pre-line text-emerald-900">
        {vendorSupportMessage(topic.reason)}
      </p>
      <p className="vendor-support-answer mt-2.5 text-xs leading-relaxed text-slate-700">{topic.answer}</p>
      {topic.link?.external ? (
        <p className="mt-2.5 rounded-lg bg-slate-50 px-2.5 py-1.5 text-[11px] break-all text-slate-600">{topic.link.href}</p>
      ) : null}
    </>
  )
}

function TopicActions({ topic }: { topic: VendorSupportTopic }) {
  const chatHref = vendorSupportWhatsAppHref(topic.reason)
  const paired = Boolean(topic.link)
  return (
    <div className="vendor-support-actions flex shrink-0 flex-col gap-2.5 border-t border-slate-200 px-3.5 py-3">
      <div className={cn('flex w-full gap-2.5', paired && 'flex-row')}>
        {topic.link ? (
          <SupportAction primary half={paired} href={topic.link.href} external={topic.link.external}>
            {topic.link.label}
          </SupportAction>
        ) : null}
        <SupportAction primary={!topic.link} half={paired} href={chatHref} external>
          Continue on WhatsApp
        </SupportAction>
      </div>
      <p className="vendor-support-note text-center text-[11px] text-slate-500">Opens a chat with {VENDOR_SUPPORT_DISPLAY}.</p>
    </div>
  )
}

function SupportAction({
  href,
  external,
  primary = false,
  half = false,
  children,
}: {
  href: string
  external?: boolean
  primary?: boolean
  /** Share the row equally with the other action. */
  half?: boolean
  children: ReactNode
}) {
  const className = cn(
    'rounded-full font-semibold',
    half ? 'h-auto min-h-10 min-w-0 flex-1 basis-0 whitespace-normal px-2.5 text-center text-xs leading-tight' : 'text-xs',
    !primary && 'border-emerald-600 text-emerald-700 hover:bg-emerald-50 hover:text-emerald-800',
  )
  return (
    <Button asChild fullWidth={!half} size="sm" variant={primary ? 'primary' : 'outline'} className={className}>
      {external ? (
        <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>
      ) : (
        <Link to={href}>{children}</Link>
      )}
    </Button>
  )
}
