import { useEffect } from 'react'
import Lenis from 'lenis'
import 'lenis/dist/lenis.css'

/**
 * Smooths wheel scrolling on the page that mounts it, and glides same-page anchor links (they still
 * honour each target's `scroll-margin-top`). A hash already in the address scrolls to that section.
 * Lenis drives the real window scroll, so sticky
 * positioning and scroll-driven CSS keep working. Touch stays native, a reduced-motion preference
 * skips it entirely, and wheel input passes through untouched where the page must not move: over
 * a nested scroller (`allowNestedScroll`) and while a dialog or menu holds the scroll lock, which
 * Radix marks with `data-scroll-locked` on the body.
 */
export function useSmoothScroll(): void {
  useEffect(() => {
    const id = decodeURIComponent(window.location.hash.replace(/^#/, ''))
    const scrollToSection = () => {
      if (!id) return
      document.getElementById(id)?.scrollIntoView({ block: 'start' })
    }
    const reduced =
      typeof window.matchMedia !== 'function' ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (reduced) {
      scrollToSection()
      return
    }
    const lenis = new Lenis({
      autoRaf: true,
      anchors: true,
      allowNestedScroll: true,
      prevent: () => document.body.hasAttribute('data-scroll-locked'),
    })
    scrollToSection()
    return () => lenis.destroy()
  }, [])
}
