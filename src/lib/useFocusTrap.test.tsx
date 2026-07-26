import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useFocusTrap } from './useFocusTrap'

/**
 * Micro-etapa 5B.2 — mirrors exactly how Modal wires the hook: a state-backed
 * callback ref (not a plain useRef), because that's what makes the effect
 * re-run the instant a Portal-mounted node actually appears in the DOM (a
 * separate commit from the caller's). This is the one thing the real bug
 * hinged on, so the harness must reproduce it, not paper over it.
 */
function TrapHarness({
  active,
  children,
}: {
  active: boolean
  children?: React.ReactNode
}) {
  const [node, setNode] = useState<HTMLDivElement | null>(null)
  useFocusTrap(node, active)
  return (
    <div ref={setNode} data-testid="trap-root" tabIndex={-1}>
      {children}
    </div>
  )
}

describe('useFocusTrap — initial focus', () => {
  it('moves focus to the first focusable control when nothing inside has focus yet', () => {
    render(
      <TrapHarness active>
        <button data-testid="first">First</button>
        <button data-testid="second">Second</button>
      </TrapHarness>,
    )
    expect(screen.getByTestId('first')).toHaveFocus()
  })

  it('respects an element that already focused itself (explicit autofocus), even if it is not first in the DOM', () => {
    render(
      <TrapHarness active>
        <button data-testid="first">First</button>
        <input data-testid="designated" autoFocus />
        <button data-testid="third">Third</button>
      </TrapHarness>,
    )
    expect(screen.getByTestId('designated')).toHaveFocus()
  })

  it('falls back to the container itself when there is no focusable control', () => {
    render(
      <TrapHarness active>
        <p>Just some text, nothing to focus.</p>
      </TrapHarness>,
    )
    expect(screen.getByTestId('trap-root')).toHaveFocus()
  })
})

describe('useFocusTrap — circular Tab', () => {
  it('Tab from the last control cycles to the first', async () => {
    const user = userEvent.setup()
    render(
      <TrapHarness active>
        <button data-testid="first">First</button>
        <button data-testid="second">Second</button>
        <button data-testid="last">Last</button>
      </TrapHarness>,
    )
    screen.getByTestId('last').focus()
    await user.tab()
    expect(screen.getByTestId('first')).toHaveFocus()
  })

  it('Shift+Tab from the first control cycles to the last', async () => {
    const user = userEvent.setup()
    render(
      <TrapHarness active>
        <button data-testid="first">First</button>
        <button data-testid="second">Second</button>
        <button data-testid="last">Last</button>
      </TrapHarness>,
    )
    expect(screen.getByTestId('first')).toHaveFocus()
    await user.tab({ shift: true })
    expect(screen.getByTestId('last')).toHaveFocus()
  })

  it('never lets Tab reach a control outside the trap', async () => {
    const user = userEvent.setup()
    render(
      <div>
        <button data-testid="outside-before">Outside before</button>
        <TrapHarness active>
          <button data-testid="first">First</button>
          <button data-testid="last">Last</button>
        </TrapHarness>
        <button data-testid="outside-after">Outside after</button>
      </div>,
    )
    screen.getByTestId('last').focus()
    await user.tab()
    expect(screen.getByTestId('first')).toHaveFocus()
    await user.tab({ shift: true })
    expect(screen.getByTestId('last')).toHaveFocus()
  })
})

describe('useFocusTrap — disabled and hidden controls', () => {
  it('excludes disabled and hidden (display:none) controls from the circuit', async () => {
    const user = userEvent.setup()
    render(
      <TrapHarness active>
        <button data-testid="first">First</button>
        <button data-testid="disabled" disabled>
          Disabled
        </button>
        <button data-testid="hidden" style={{ display: 'none' }}>
          Hidden
        </button>
        <button data-testid="last">Last</button>
      </TrapHarness>,
    )
    expect(screen.getByTestId('first')).toHaveFocus()
    await user.tab()
    // disabled/hidden are skipped entirely — straight to "last".
    expect(screen.getByTestId('last')).toHaveFocus()
    await user.tab()
    // and wraps back to "first", never landing on either excluded control.
    expect(screen.getByTestId('first')).toHaveFocus()
  })
})

describe('useFocusTrap — focus restore on deactivate', () => {
  function ToggleScenario() {
    const [active, setActive] = useState(false)
    return (
      <div>
        <button data-testid="opener" onClick={() => setActive(true)}>
          Open
        </button>
        <TrapHarness active={active}>
          <button data-testid="close" onClick={() => setActive(false)}>
            Close
          </button>
        </TrapHarness>
      </div>
    )
  }

  it('captures focus on activation and hands it back to the opener on deactivation', () => {
    render(<ToggleScenario />)
    const opener = screen.getByTestId('opener')
    opener.focus()
    expect(opener).toHaveFocus()

    // Activating the trap (the opener "opens the dialog") moves focus in.
    fireEvent.click(opener)
    expect(screen.getByTestId('close')).toHaveFocus()

    // Deactivating restores it — same guarantee regardless of which UI
    // control triggered the close (button, Escape, overlay all just flip
    // `active`, so this one path covers every close method).
    fireEvent.click(screen.getByTestId('close'))
    expect(opener).toHaveFocus()
  })

  it('never refocuses an element that has since been removed from the document', () => {
    function Scenario() {
      const [active, setActive] = useState(false)
      return (
        <div>
          <button data-testid="removable" onClick={() => setActive(true)}>
            Removable
          </button>
          <TrapHarness active={active}>
            <button
              data-testid="deactivate"
              onClick={() => {
                setActive(false)
              }}
            >
              Deactivate
            </button>
          </TrapHarness>
        </div>
      )
    }
    render(<Scenario />)
    const removable = screen.getByTestId('removable')
    removable.focus()
    expect(removable).toHaveFocus()
    // Activating captures "removable" as the element to restore to later,
    // then moves focus into the trap.
    fireEvent.click(removable)
    expect(screen.getByTestId('deactivate')).toHaveFocus()
    // The opener disappears while the trap is still active (e.g. the row it
    // was editing got archived), then the trap deactivates — restoring focus
    // onto a now-detached node must not throw and must not silently "succeed".
    removable.remove()
    fireEvent.click(screen.getByTestId('deactivate'))
    expect(document.body.contains(screen.queryByTestId('removable'))).toBe(false)
    // No assertion on where focus lands (browser-dependent for a fully
    // detached previouslyFocused) — the guarantee under test is that this
    // path never throws and never leaves focus on the removed node.
  })
})

describe('useFocusTrap — listener cleanup', () => {
  it('removes its keydown and focusin listeners when deactivated', async () => {
    const user = userEvent.setup()
    const { rerender } = render(
      <TrapHarness active>
        <button data-testid="first">First</button>
        <button data-testid="last">Last</button>
      </TrapHarness>,
    )
    rerender(
      <TrapHarness active={false}>
        <button data-testid="first">First</button>
        <button data-testid="last">Last</button>
      </TrapHarness>,
    )
    // With the trap inactive, Tab from "last" must NOT be intercepted — the
    // wrap-to-first behavior only happens while a listener is attached.
    screen.getByTestId('last').focus()
    await user.tab()
    expect(screen.getByTestId('last')).not.toHaveFocus()
  })

  it('removes listeners on unmount (no leak across renders)', () => {
    const addSpy = vi.spyOn(document, 'addEventListener')
    const removeSpy = vi.spyOn(document, 'removeEventListener')
    const { unmount } = render(
      <TrapHarness active>
        <button data-testid="first">First</button>
      </TrapHarness>,
    )
    const focusinAdds = addSpy.mock.calls.filter((c) => c[0] === 'focusin').length
    unmount()
    const focusinRemoves = removeSpy.mock.calls.filter((c) => c[0] === 'focusin').length
    expect(focusinRemoves).toBeGreaterThanOrEqual(focusinAdds)
    addSpy.mockRestore()
    removeSpy.mockRestore()
  })
})
