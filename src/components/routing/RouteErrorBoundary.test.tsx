import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { ReactElement } from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import i18n from '@/i18n'

const authState = vi.hoisted(() => ({
  status: 'unauthenticated' as 'unauthenticated' | 'authenticated',
}))
vi.mock('@/features/auth/AuthProvider', () => ({ useAuth: () => authState }))

// jsdom + React Router v7's Data Mode internally builds a `Request` for every
// navigate() call (even with no loaders anywhere), which throws
// "RequestInit: Expected signal to be an instance of AbortSignal" in this
// Vitest/jsdom environment (jsdom's AbortSignal and Node/undici's are
// different classes) — a jsdom/Node-undici interop limitation, not a real
// app bug (confirmed absent in the real-browser E2E proof,
// e2e/route-error.spec.ts). `navigate` is mocked here so these tests can
// verify RouteErrorBoundary's own decision logic (which destination, which
// delta, when to reload instead) without exercising that broken internal
// machinery; the E2E suite proves the full real navigation actually lands.
const navigateSpy = vi.hoisted(() => vi.fn())
vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-router-dom')>()
  return { ...actual, useNavigate: () => navigateSpy }
})

// Import after mocks are registered.
import { RouteErrorBoundary } from './RouteErrorBoundary'

// A live, test-controlled flag: the route component throws while `true`, and
// renders real content once flipped to `false`.
let shouldThrow = true
const RAW_ERROR_MESSAGE =
  'boom — synthetic test failure (balance=$999,999.99, acct=IBAN-FAKE-1234)'
function MaybeThrow(): ReactElement {
  if (shouldThrow) throw new Error(RAW_ERROR_MESSAGE)
  return <div>RECOVERED CONTENT</div>
}

function buildRouter(initialPath = '/protected') {
  return createMemoryRouter(
    [
      {
        path: '/protected',
        element: <MaybeThrow />,
        errorElement: <RouteErrorBoundary />,
      },
    ],
    { initialEntries: [initialPath] },
  )
}

beforeEach(async () => {
  shouldThrow = true
  authState.status = 'unauthenticated'
  navigateSpy.mockClear()
  await i18n.changeLanguage('en')
})

describe('RouteErrorBoundary (5S.6a)', () => {
  it('required test 1: a render error reaches Moneiro’s own UI, not React Router’s default screen', () => {
    render(<RouterProvider router={buildRouter()} />)
    expect(
      screen.queryByText('Unexpected Application Error!'),
    ).not.toBeInTheDocument()
    expect(screen.getByRole('alert')).toBeInTheDocument()
    expect(screen.getByText('Something went wrong')).toBeInTheDocument()
  })

  it('required test 2: the raw error message/stack is never visible', () => {
    render(<RouterProvider router={buildRouter()} />)
    expect(document.body.textContent).not.toContain('boom')
    expect(document.body.textContent).not.toContain('999,999.99')
    expect(document.body.textContent).not.toContain('IBAN-FAKE')
  })

  it('required test 3: retry calls navigate(0) exactly once — the mechanism that re-attempts the route (real end-to-end proof in e2e/route-error.spec.ts)', async () => {
    render(<RouterProvider router={buildRouter()} />)
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(navigateSpy).toHaveBeenCalledTimes(1)
    expect(navigateSpy).toHaveBeenCalledWith(0)
  })

  it('required test 4: safe navigation targets sign-in for an unauthenticated visitor (real end-to-end proof in e2e/route-error.spec.ts)', async () => {
    authState.status = 'unauthenticated'
    render(<RouterProvider router={buildRouter()} />)
    await userEvent.click(screen.getByRole('button', { name: 'Go to sign in' }))
    expect(navigateSpy).toHaveBeenCalledWith('/auth/sign-in', { replace: true })
  })

  it('required test 4: safe navigation targets Today for an authenticated user (real end-to-end proof in e2e/route-error.spec.ts)', async () => {
    authState.status = 'authenticated'
    render(<RouterProvider router={buildRouter()} />)
    await userEvent.click(screen.getByRole('button', { name: 'Go to Today' }))
    expect(navigateSpy).toHaveBeenCalledWith('/app/today', { replace: true })
  })

  it('required test 12: renders in Romanian when the active language is Romanian', async () => {
    await i18n.changeLanguage('ro')
    render(<RouterProvider router={buildRouter()} />)
    expect(screen.getByText('Ceva nu a mers bine')).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Încearcă din nou' }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Mergi la autentificare' }),
    ).toBeInTheDocument()
  })

  it('required test 13: the container has role="alert" and the heading receives focus on mount', async () => {
    render(<RouterProvider router={buildRouter()} />)
    const heading = screen.getByRole('heading', { name: 'Something went wrong' })
    await waitFor(() => expect(heading).toHaveFocus())
  })

  it('never uses dangerouslySetInnerHTML (static source check)', () => {
    const source = readFileSync(
      resolve(process.cwd(), 'src/components/routing/RouteErrorBoundary.tsx'),
      'utf8',
    )
    expect(source).not.toMatch(/dangerouslySetInnerHTML/)
  })

  describe('chunk load failures', () => {
    let reloadSpy: ReturnType<typeof vi.fn>

    beforeEach(() => {
      reloadSpy = vi.fn()
      Object.defineProperty(window, 'location', {
        value: { ...window.location, reload: reloadSpy },
        writable: true,
        configurable: true,
      })
    })

    afterEach(() => {
      vi.restoreAllMocks()
    })

    it('a chunk-load-style error triggers a real page reload instead of an in-app retry', async () => {
      function ThrowChunkError(): ReactElement {
        if (shouldThrow) {
          throw new Error(
            'Failed to fetch dynamically imported module: /assets/Foo-abc123.js',
          )
        }
        return <div>RECOVERED CONTENT</div>
      }
      const router = createMemoryRouter(
        [
          {
            path: '/protected',
            element: <ThrowChunkError />,
            errorElement: <RouteErrorBoundary />,
          },
        ],
        { initialEntries: ['/protected'] },
      )
      render(<RouterProvider router={router} />)

      await userEvent.click(screen.getByRole('button', { name: 'Try again' }))

      expect(reloadSpy).toHaveBeenCalledTimes(1)
      expect(navigateSpy).not.toHaveBeenCalled()
    })
  })
})
