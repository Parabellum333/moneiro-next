import type { Page } from '@playwright/test'

/**
 * Premium 1.0 Gate 9a.1, Finding C — a geometric guard against the desktop
 * FAB covering any real control.
 *
 * The FAB is `fixed` to the viewport, so before this gate it floated over the
 * right edge of `main`: an audit found 24 FAB/control intersections across
 * Today and Money at 1024x600, 1366x768 and 1440x900 — transaction Archive
 * buttons, Today's shortcut links, account rows. `main` now reserves a gutter
 * for it (`--fab-gutter`), and this measures the result rather than trusting
 * it.
 *
 * Deliberately geometric, not selector-based: it takes the FAB's real rect
 * and every visible interactive element's real rect, and reports any overlap.
 * A future layout change that reintroduces the collision fails here even if
 * no test asserts anything about that page.
 */

export interface FabIntersection {
  tag: string
  testid: string | null
  label: string
  rect: { left: number; top: number; right: number; bottom: number }
}

export interface FabGeometry {
  /** Null when no FAB is rendered (every viewport below `lg`). */
  fabRect: { left: number; top: number; right: number; bottom: number } | null
  /** Visible interactive elements whose box overlaps the FAB's box. */
  intersections: FabIntersection[]
  /** How many controls were measured — proves the scan was not vacuous. */
  measuredControls: number
}

/**
 * Measures the FAB against every visible interactive element currently on
 * screen. Elements inside an open dialog are excluded: the FAB opens that
 * dialog, and an overlay legitimately sits above the page.
 */
export async function measureFabCollisions(page: Page): Promise<FabGeometry> {
  return page.evaluate(() => {
    const isFab = (el: Element): boolean => {
      const style = getComputedStyle(el)
      return (
        style.position === 'fixed' &&
        (el as HTMLElement).offsetWidth >= 48 &&
        (el as HTMLElement).offsetHeight >= 48
      )
    }
    const fab = Array.from(document.querySelectorAll('button')).find(isFab) ?? null
    const fabBox = fab?.getBoundingClientRect() ?? null
    if (!fab || !fabBox || fabBox.width === 0 || fabBox.height === 0) {
      return { fabRect: null, intersections: [], measuredControls: 0 }
    }

    const SELECTOR = 'a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"])'
    const dialog = document.querySelector('[role="dialog"]')
    const controls = Array.from(document.querySelectorAll(SELECTOR)).filter((el) => {
      if (el === fab || fab.contains(el)) return false
      if (dialog && dialog.contains(el)) return false
      const style = getComputedStyle(el)
      if (style.visibility === 'hidden' || style.display === 'none' || Number(style.opacity) === 0) {
        return false
      }
      const rect = el.getBoundingClientRect()
      if (rect.width === 0 || rect.height === 0) return false
      // Only what is actually on screen right now can be covered.
      return (
        rect.bottom > 0 &&
        rect.top < window.innerHeight &&
        rect.right > 0 &&
        rect.left < window.innerWidth
      )
    })

    const overlaps = (rect: DOMRect): boolean =>
      !(
        rect.right <= fabBox.left ||
        rect.left >= fabBox.right ||
        rect.bottom <= fabBox.top ||
        rect.top >= fabBox.bottom
      )

    return {
      fabRect: {
        left: Math.round(fabBox.left),
        top: Math.round(fabBox.top),
        right: Math.round(fabBox.right),
        bottom: Math.round(fabBox.bottom),
      },
      measuredControls: controls.length,
      intersections: controls
        .filter((el) => overlaps(el.getBoundingClientRect()))
        .map((el) => {
          const rect = el.getBoundingClientRect()
          return {
            tag: el.tagName.toLowerCase(),
            testid: el.getAttribute('data-testid'),
            label: (el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 60),
            rect: {
              left: Math.round(rect.left),
              top: Math.round(rect.top),
              right: Math.round(rect.right),
              bottom: Math.round(rect.bottom),
            },
          }
        }),
    }
  })
}

/** A readable failure message naming exactly which controls were covered. */
export function describeIntersections(geometry: FabGeometry): string {
  return geometry.intersections
    .map((i) => `${i.testid ?? i.tag}("${i.label}") at ${i.rect.left}..${i.rect.right}`)
    .join(', ')
}
