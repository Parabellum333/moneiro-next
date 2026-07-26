import { useEffect } from 'react'

const FOCUSABLE =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'

/** Elements hidden (display:none / visibility:hidden, on themselves or an
 *  ancestor up to `root`) never enter the circuit. Computed style, not
 *  layout geometry (`offsetParent` is always 0/null without a real layout
 *  engine, e.g. in jsdom) — this reports the same result in a real browser
 *  and in tests. */
function isInCircuit(el: HTMLElement, root: HTMLElement): boolean {
  if (el === document.activeElement) return true
  let current: HTMLElement | null = el
  while (current) {
    const style = getComputedStyle(current)
    if (style.display === 'none' || style.visibility === 'hidden') return false
    if (current === root) break
    current = current.parentElement
  }
  return true
}

function getFocusables(node: HTMLElement): HTMLElement[] {
  return Array.from(node.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) =>
    isInCircuit(el, node),
  )
}

/**
 * Traps focus within `node` while `active`: moves focus inside on mount,
 * keeps Tab/Shift+Tab cycling within it, and restores focus to whatever was
 * focused before on teardown.
 *
 * `node` (not a RefObject) so the effect re-runs the instant the real element
 * becomes available — critical when the dialog is rendered through a Portal,
 * whose own mount is a separate commit from the caller's. A RefObject's
 * identity never changes, so an effect keyed on it alone cannot observe that
 * second commit and silently traps nothing.
 */
export function useFocusTrap(node: HTMLElement | null, active: boolean): void {
  useEffect(() => {
    if (!active || !node) return

    const previouslyFocused = document.activeElement as HTMLElement | null

    // Respect an element that already focused itself (e.g. a native
    // `autoFocus` input rendered inside the dialog — React applies that
    // during commit, before this effect runs). Only when nothing inside the
    // dialog has focus yet do we pick a target ourselves: the first focusable
    // control, or the dialog container as a last resort (it needs tabIndex
    // -1 to be programmatically focusable).
    if (!node.contains(document.activeElement)) {
      const [first] = getFocusables(node)
      ;(first ?? node).focus()
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return
      const items = getFocusables(node)
      if (items.length === 0) {
        event.preventDefault()
        return
      }
      const first = items[0]!
      const last = items[items.length - 1]!
      const activeEl = document.activeElement

      if (event.shiftKey && activeEl === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && activeEl === last) {
        event.preventDefault()
        first.focus()
      }
    }

    // A safety net beyond the Tab/Shift+Tab edges above: if focus ever lands
    // outside the dialog by some other means (a stray programmatic .focus(),
    // a pointer interaction reaching behind the overlay), pull it back in
    // immediately rather than letting it leak into the background page.
    const onFocusIn = (event: FocusEvent) => {
      if (node.contains(event.target as Node)) return
      const [first] = getFocusables(node)
      ;(first ?? node).focus()
    }

    node.addEventListener('keydown', onKeyDown)
    document.addEventListener('focusin', onFocusIn)
    return () => {
      node.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('focusin', onFocusIn)
      // Never focus an element that was itself removed from the document
      // while the dialog was open (e.g. the row it was editing got archived).
      if (previouslyFocused && document.contains(previouslyFocused)) {
        previouslyFocused.focus()
      }
    }
  }, [node, active])
}
