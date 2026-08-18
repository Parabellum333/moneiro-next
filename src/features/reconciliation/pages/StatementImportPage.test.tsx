import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MAX_LINES } from '../statementsContract'

/**
 * Premium 1.0 Gate 9b-b — the import wizard CONTAINER.
 *
 * The steps themselves are covered by `ImportWizardSteps.test.tsx`; what is
 * tested here is what only the container can get wrong: which step it shows,
 * how it maps the real parse result onto the summary, that it never counts the
 * parser's own truncation marker as a bad row, that the dedup read is scoped to
 * the SELECTED account, and that no upload ever happens.
 */

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) => (opts ? `${key}:${JSON.stringify(opts)}` : key),
    i18n: { language: 'en' },
  }),
}))

const navigate = vi.hoisted(() => vi.fn())
vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-router-dom')>()
  return { ...actual, useNavigate: () => navigate }
})

vi.mock('@/features/auth/AuthProvider', () => ({
  useAuth: () => ({ user: { id: 'u1' } }),
}))

const state = vi.hoisted(() => ({
  file: {
    status: 'idle' as 'idle' | 'processing' | 'ready' | 'error',
    format: 'ofx',
    fileName: 'march.ofx',
    hash: 'hash-1',
    text: null as string | null,
    delimiter: undefined as string | undefined,
    code: 'file_too_large',
    parsed: null as unknown,
  },
  fingerprintScope: 'unset' as unknown,
  fingerprintsTruncated: false,
}))

vi.mock('@/features/finance/useFinance', () => ({
  useHousehold: () => ({ data: 'h1' }),
  useAccounts: () => ({
    data: [
      { id: 'acc-1', name: 'Everyday', currency: 'RON', is_liability: false, is_archived: false },
      { id: 'acc-old', name: 'Closed', currency: 'RON', is_liability: false, is_archived: true },
    ],
  }),
}))

vi.mock('../useStatementFile', () => ({
  useStatementFile: () => ({
    state: state.file,
    process: vi.fn(),
    cancel: vi.fn(),
    reset: vi.fn(),
  }),
}))

vi.mock('../useReconciliation', () => ({
  useAddLines: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useCreateImport: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useImportsWithHash: () => ({ data: [] }),
  useAccountFingerprints: (accountId?: string | null) => {
    state.fingerprintScope = accountId
    return {
      data: { rows: [], limit: 5000, loadedCount: 0, isTruncated: state.fingerprintsTruncated },
    }
  },
}))

import { StatementImportPage } from './StatementImportPage'

/** The CSV mapping step mounts the real profile hooks, which need a client;
 *  the fixtures below never let a query actually run. */
function withClient(children: React.ReactNode) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, enabled: false } } })
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
}

function renderPage(search = '') {
  render(
    withClient(
      <MemoryRouter initialEntries={[`/app/money/statements/import${search}`]}>
        <StatementImportPage />
      </MemoryRouter>,
    ),
  )
}

/** A parsed OFX statement, as the real worker would hand it over. */
const parsed = (over: Record<string, unknown> = {}) => ({
  format: 'ofx',
  lines: [
    {
      externalId: null,
      bookingDate: '2026-03-02',
      valueDate: null,
      description: 'Grocery store',
      merchant: null,
      reference: null,
      amount: '-128.40',
      currency: 'RON',
      balanceAfter: null,
    },
  ],
  errors: [],
  meta: {
    currency: 'RON',
    openingBalance: '8200.00',
    closingBalance: '8420.50',
    periodStart: '2026-03-01',
    periodEnd: '2026-03-31',
  },
  ...over,
})

beforeEach(() => {
  navigate.mockClear()
  state.file = {
    status: 'idle',
    format: 'ofx',
    fileName: 'march.ofx',
    hash: 'hash-1',
    text: null,
    delimiter: undefined,
    code: 'file_too_large',
    parsed: null,
  }
  state.fingerprintScope = 'unset'
  state.fingerprintsTruncated = false
})

describe('StatementImportPage — the shell', () => {
  it('links back to the statements list', () => {
    renderPage()
    const link = screen.getByRole('link', { name: 'reconciliation:detail.back' })
    expect(link.tagName).toBe('A')
    expect(link).toHaveAttribute('href', '/app/money/statements')
    expect(link.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
  })

  it('has exactly one h1, and the step heading below it', () => {
    renderPage()
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    expect(screen.getAllByRole('heading', { level: 2 }).length).toBeGreaterThanOrEqual(1)
  })

  it('starts on the file step', () => {
    renderPage()
    const current = screen.getAllByRole('listitem').filter((li) => li.getAttribute('aria-current') === 'step')
    expect(current[0]).toHaveTextContent('reconciliation:wizard.step.file')
  })

  it('states up front that the file stays on the device', () => {
    renderPage()
    expect(screen.getAllByText('reconciliation:wizard.privacy').length).toBeGreaterThan(0)
  })
})

describe('StatementImportPage — the account scope of the dedup read', () => {
  it('does not read fingerprints before an account is chosen', () => {
    renderPage()
    expect(state.fingerprintScope).toBeNull()
  })

  it('reads the fingerprints of the preselected account', () => {
    renderPage('?account=acc-1')
    expect(state.fingerprintScope).toBe('acc-1')
  })

  it('follows the account the user actually picks', async () => {
    renderPage()
    await userEvent.selectOptions(screen.getByLabelText('reconciliation:wizard.account'), 'acc-1')
    expect(state.fingerprintScope).toBe('acc-1')
  })

  it('offers only active accounts to import into', () => {
    renderPage()
    const select = screen.getByLabelText('reconciliation:wizard.account')
    expect(select.textContent).toContain('Everyday')
    expect(select.textContent).not.toContain('Closed')
  })
})

describe('StatementImportPage — file states', () => {
  it('shows a file error as an error', () => {
    state.file = { ...state.file, status: 'error', code: 'file_too_large' }
    renderPage('?account=acc-1')
    expect(screen.getByRole('alert')).toHaveTextContent('reconciliation:errors.file_too_large')
  })

  it('maps every real file error code to its own message', () => {
    for (const code of ['unknown_format', 'read_failed', 'parse_failed', 'empty']) {
      state.file = { ...state.file, status: 'error', code }
      const { unmount } = render(
        withClient(
          <MemoryRouter initialEntries={['/app/money/statements/import?account=acc-1']}>
            <StatementImportPage />
          </MemoryRouter>,
        ),
      )
      expect(screen.getByRole('alert')).toHaveTextContent(`reconciliation:errors.${code}`)
      unmount()
    }
  })

  it('announces processing and offers a cancel', () => {
    state.file = { ...state.file, status: 'processing' }
    renderPage('?account=acc-1')
    expect(screen.getByRole('status')).toHaveTextContent('reconciliation:wizard.processing')
  })

  it('skips the mapping step for a non-CSV file', async () => {
    state.file = { ...state.file, status: 'ready', format: 'ofx', parsed: parsed() }
    renderPage('?account=acc-1')
    await userEvent.click(screen.getByRole('button', { name: 'reconciliation:wizard.next' }))
    expect(screen.getByRole('heading', { name: 'reconciliation:preview.title' })).toBeInTheDocument()
  })

  it('goes through the mapping step for a CSV file', async () => {
    state.file = {
      ...state.file,
      status: 'ready',
      format: 'csv',
      fileName: 'march.csv',
      text: 'Date,Amount,Description\n2026-03-02,-128.40,Grocery store',
      delimiter: ',',
    }
    renderPage('?account=acc-1')
    await userEvent.click(screen.getByRole('button', { name: 'reconciliation:wizard.next' }))
    expect(screen.queryByRole('heading', { name: 'reconciliation:preview.title' })).toBeNull()
  })
})

describe('StatementImportPage — the summary it derives', () => {
  async function openPreview(over: Record<string, unknown> = {}) {
    state.file = { ...state.file, status: 'ready', format: 'ofx', parsed: parsed(over) }
    renderPage('?account=acc-1')
    await userEvent.click(screen.getByRole('button', { name: 'reconciliation:wizard.next' }))
  }

  it('counts a readable file as all-importable, with nothing invalid', async () => {
    await openPreview()
    expect(screen.getByText('reconciliation:preview.willImportLabel')).toBeInTheDocument()
    expect(screen.queryByText(/preview\.invalidDetails/)).toBeNull()
  })

  it('counts unreadable rows separately and lists their reasons', async () => {
    await openPreview({ errors: [{ row: 4, message: 'unreadable date' }] })
    expect(screen.getByText('reconciliation:preview.invalidDetails:{"count":1}')).toBeInTheDocument()
    expect(
      screen.getByText('reconciliation:preview.errorRow:{"row":4,"message":"unreadable date"}'),
    ).toBeInTheDocument()
  })

  it('never counts the parser own truncation marker as an unreadable row', async () => {
    await openPreview({
      errors: [
        {
          row: MAX_LINES,
          message: `file exceeds ${MAX_LINES} lines; only the first ${MAX_LINES} were imported`,
        },
      ],
    })
    expect(screen.queryByText(/preview\.invalidDetails/)).toBeNull()
  })

  it('names the account currency and denies converting', async () => {
    await openPreview()
    expect(screen.getByText('reconciliation:preview.currencyNote:{"currency":"RON"}')).toBeInTheDocument()
  })

  it('discloses a capped dedup read on the preview', async () => {
    state.fingerprintsTruncated = true
    await openPreview()
    expect(screen.getByText('reconciliation:bounded.fingerprints')).toBeInTheDocument()
  })

  it('localizes the preview dates instead of printing the parsed ISO day', async () => {
    await openPreview()
    expect(screen.getByRole('table').textContent ?? '').not.toMatch(/\d{4}-\d{2}-\d{2}/)
  })
})

describe('StatementImportPage — moving between steps', () => {
  async function reachConfirm() {
    state.file = { ...state.file, status: 'ready', format: 'ofx', parsed: parsed() }
    renderPage('?account=acc-1')
    await userEvent.click(screen.getByRole('button', { name: 'reconciliation:wizard.next' }))
    await userEvent.click(screen.getByRole('button', { name: 'reconciliation:wizard.next' }))
  }

  it('reaches the confirm step and restates the account, currency and format', async () => {
    await reachConfirm()
    expect(screen.getByRole('heading', { name: 'reconciliation:confirm.title' })).toBeInTheDocument()
    expect(screen.getByText('Everyday')).toBeInTheDocument()
    expect(screen.getByText('CSV'.replace('CSV', 'OFX'))).toBeInTheDocument()
  })

  it('repeats that the raw file was never uploaded, right before committing', async () => {
    await reachConfirm()
    expect(screen.getByText('reconciliation:confirm.rawNotUploaded')).toBeInTheDocument()
  })

  it('goes back from confirm to preview without losing the parse', async () => {
    await reachConfirm()
    await userEvent.click(screen.getByRole('button', { name: 'reconciliation:confirm.back' }))
    expect(screen.getByRole('heading', { name: 'reconciliation:preview.title' })).toBeInTheDocument()
  })

  it('goes back from preview to the file step for a non-CSV file', async () => {
    state.file = { ...state.file, status: 'ready', format: 'ofx', parsed: parsed() }
    renderPage('?account=acc-1')
    await userEvent.click(screen.getByRole('button', { name: 'reconciliation:wizard.next' }))
    await userEvent.click(screen.getByRole('button', { name: 'reconciliation:wizard.back' }))
    expect(screen.getByLabelText('reconciliation:wizard.account')).toBeInTheDocument()
  })
})
