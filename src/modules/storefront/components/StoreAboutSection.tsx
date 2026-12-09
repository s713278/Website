import { useEffect, useRef, useState } from 'react'
import { cn } from '@/lib/utils'

type StoreAboutSectionProps = {
  storeName: string
  description: string
  className?: string
}

/** Longest word prefix that still satisfies `fits`. */
function longestPrefix(words: string[], fits: (candidate: string) => boolean) {
  let best = ''
  let low = 1
  let high = words.length
  while (low <= high) {
    const mid = Math.floor((low + high) / 2)
    const candidate = words.slice(0, mid).join(' ')
    if (fits(candidate)) {
      best = candidate
      low = mid + 1
    } else {
      high = mid - 1
    }
  }
  return best
}

/** Full-width about copy. Phone and tablet keep the story to two lines: a line and a half, then More. Desktop keeps three. */
export function StoreAboutSection({ storeName, description, className }: StoreAboutSectionProps) {
  const textRef = useRef<HTMLDivElement>(null)
  const [expanded, setExpanded] = useState(false)
  const [needsToggle, setNeedsToggle] = useState(false)
  const [preview, setPreview] = useState<string | null>(null)

  useEffect(() => {
    setExpanded(false)
    setPreview(null)
  }, [description])

  useEffect(() => {
    const el = textRef.current
    if (!el) return

    function measure() {
      if (!el || expanded) return
      const desktop =
        typeof window.matchMedia === 'function' && window.matchMedia('(min-width: 1024px)').matches
      // jsdom has no layout width, so the phone fit falls back to the clamped box.
      if (desktop || el.clientWidth === 0) {
        setPreview(null)
        setNeedsToggle(el.scrollHeight > el.clientHeight + 1)
        return
      }

      const style = getComputedStyle(el)
      const lineHeight = Number.parseFloat(style.lineHeight) || 24
      const probe = document.createElement('div')
      probe.style.position = 'absolute'
      probe.style.visibility = 'hidden'
      probe.style.pointerEvents = 'none'
      probe.style.left = '0'
      probe.style.width = `${el.clientWidth}px`
      probe.style.font = style.font
      probe.style.lineHeight = style.lineHeight
      probe.style.whiteSpace = 'normal'
      document.body.appendChild(probe)

      const heightOf = (text: string, withMore: boolean) => {
        probe.replaceChildren(document.createTextNode(withMore ? `${text} ` : text))
        if (withMore) {
          const more = document.createElement('span')
          more.textContent = 'More'
          more.style.fontWeight = '600'
          probe.append(more)
        }
        return probe.scrollHeight
      }

      const words = description.trim().split(/\s+/).filter(Boolean)
      if (heightOf(description, false) <= lineHeight * 2 + 1) {
        probe.remove()
        setPreview(null)
        setNeedsToggle(false)
        return
      }

      // A wrapped line is a full line box, so 1.5 lines is the first line plus half the next.
      const oneLine = longestPrefix(words, (candidate) => heightOf(candidate, false) <= lineHeight + 1)
      const oneCount = oneLine ? oneLine.split(/\s+/).length : 0
      const rest = words.slice(oneCount)
      probe.style.width = `${Math.max(1, Math.floor(el.clientWidth / 2))}px`
      const halfLine = longestPrefix(rest, (candidate) => heightOf(candidate, false) <= lineHeight + 1)
      probe.style.width = `${el.clientWidth}px`

      let count = oneCount + (halfLine ? halfLine.split(/\s+/).length : rest.length > 0 ? 1 : 0)
      let chosen = words.slice(0, Math.max(count, 1)).join(' ')
      while (count > 1 && heightOf(chosen, true) > lineHeight * 2 + 1) {
        count -= 1
        chosen = words.slice(0, count).join(' ')
      }

      probe.remove()
      setPreview(chosen)
      setNeedsToggle(chosen !== description)
    }

    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [description, expanded])

  return (
    <section className={cn(className)}>
      <h2 className="text-xs font-bold uppercase tracking-[0.14em] text-[var(--store-accent,#ea580c)] sm:text-[13px]">
        About {storeName}
      </h2>
      <div
        ref={textRef}
        className={cn(
          'mt-2 w-full text-sm leading-6 text-slate-600 sm:text-[15px]',
          !expanded && 'lg:line-clamp-3',
          !expanded && !preview && 'max-lg:max-h-12 max-lg:overflow-hidden',
        )}
      >
        {!expanded && preview ? (
          <>
            {preview}{' '}
            <button
              type="button"
              aria-expanded={false}
              onClick={() => setExpanded(true)}
              className="font-semibold text-[var(--store-theme,var(--md-green-700))] underline lg:hidden"
            >
              More
            </button>
          </>
        ) : (
          description
        )}
      </div>
      {needsToggle || expanded ? (
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((open) => !open)}
          className={cn(
            'mt-1.5 text-sm font-semibold text-[var(--store-theme,var(--md-green-700))] underline',
            !expanded && 'max-lg:hidden',
          )}
        >
          {expanded ? 'Less' : 'More'}
        </button>
      ) : null}
    </section>
  )
}
