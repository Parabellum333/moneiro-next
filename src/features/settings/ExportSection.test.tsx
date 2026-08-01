import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ToastProvider } from '@/components/ui'
import { ExportSection } from './ExportSection'
import i18n from '@/i18n'
import type { ExportOutcome } from '@/features/dataExport/exportService'

/**
 * Etapa 7C.1 — component tests for the Settings "Export your data" section.
 * Same mocking shape as PlanSection.test.tsx: role comes from
 * useHouseholdRole, the network call is a mocked service function, never a
 * real fetch/Edge Function.
 */

const mockUseHouseholdRole = vi.fn()
vi.mock('@/features/finance/useFinance', () => ({
  useHouseholdRole: () => mockUseHouseholdRole(),
}))

const mockExportHousehold = vi.fn<() => Promise<ExportOutcome>>()
const mockDownloadBlob = vi.fn()
vi.mock('@/features/dataExport/exportService', () => ({
  exportHousehold: () => mockExportHousehold(),
  downloadBlob: (blob: Blob, filename: string) => mockDownloadBlob(blob, filename),
}))

function renderExport() {
  return render(
    <ToastProvider dismissLabel="Dismiss">
      <ExportSection />
    </ToastProvider>,
  )
}

beforeEach(async () => {
  mockUseHouseholdRole.mockReset()
  mockExportHousehold.mockReset()
  mockDownloadBlob.mockReset()
  await i18n.changeLanguage('en')
})

afterEach(() => {
  vi.clearAllMocks()
  vi.restoreAllMocks()
})

describe('ExportSection — owner-only visibility', () => {
  it('renders nothing for a non-owner (member/admin/viewer)', () => {
    for (const role of ['member', 'admin', 'viewer'] as const) {
      mockUseHouseholdRole.mockReturnValue({ data: role })
      const { container, unmount } = renderExport()
      expect(container.querySelector('#export')).not.toBeInTheDocument()
      unmount()
    }
  })

  it('renders the section for the owner', () => {
    mockUseHouseholdRole.mockReturnValue({ data: 'owner' })
    renderExport()
    expect(document.getElementById('export')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Export your data' })).toBeInTheDocument()
  })

  it('does not render while role is still loading (data undefined)', () => {
    mockUseHouseholdRole.mockReturnValue({ data: undefined })
    renderExport()
    expect(document.getElementById('export')).not.toBeInTheDocument()
  })
})

describe('ExportSection — happy path', () => {
  it('shows the description explaining the export changes/deletes nothing', () => {
    mockUseHouseholdRole.mockReturnValue({ data: 'owner' })
    renderExport()
    expect(screen.getByText(/does not delete or change anything/i)).toBeInTheDocument()
  })

  it('clicking the button calls exportHousehold(), then downloadBlob() with the returned blob/filename, then shows success', async () => {
    const user = userEvent.setup()
    mockUseHouseholdRole.mockReturnValue({ data: 'owner' })
    const blob = new Blob(['fake zip bytes'])
    mockExportHousehold.mockResolvedValue({ status: 'ok', blob, filename: 'moneiro-export-test-2026-08-01.zip' })

    renderExport()
    await user.click(screen.getByRole('button', { name: 'Export your data' }))

    expect(mockExportHousehold).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(mockDownloadBlob).toHaveBeenCalledWith(blob, 'moneiro-export-test-2026-08-01.zip'))
    // Both the inline Alert and the toast announce success (role="status"
    // each) — a deliberate double-announcement for accessibility (a
    // transient toast alone can be missed), so this asserts the inline
    // section message specifically.
    await waitFor(() =>
      expect(document.getElementById('export')!.textContent).toMatch(/your export has been downloaded/i),
    )
  })

  it('shows a success toast in addition to the inline message', async () => {
    const user = userEvent.setup()
    mockUseHouseholdRole.mockReturnValue({ data: 'owner' })
    mockExportHousehold.mockResolvedValue({ status: 'ok', blob: new Blob(['x']), filename: 'x.zip' })

    renderExport()
    await user.click(screen.getByRole('button', { name: 'Export your data' }))

    // Two role="status" regions exist once successful (inline Alert + toast)
    // — both announcing the exact same message is the point of this test.
    await waitFor(() => {
      const statuses = screen.getAllByRole('status')
      expect(statuses.length).toBeGreaterThanOrEqual(2)
      for (const s of statuses) expect(s).toHaveTextContent(/your export has been downloaded/i)
    })
  })
})

describe('ExportSection — duplicate-click prevention', () => {
  it('double-clicking while the first request is in flight only calls exportHousehold once', async () => {
    const user = userEvent.setup()
    mockUseHouseholdRole.mockReturnValue({ data: 'owner' })
    let resolveExport: (v: ExportOutcome) => void = () => {}
    mockExportHousehold.mockImplementation(() => new Promise((resolve) => { resolveExport = resolve }))

    renderExport()
    const button = screen.getByRole('button', { name: /export your data/i })
    await user.click(button)
    await user.click(button)

    expect(mockExportHousehold).toHaveBeenCalledTimes(1)
    expect(button).toBeDisabled()

    resolveExport({ status: 'ok', blob: new Blob(['x']), filename: 'x.zip' })
    await waitFor(() => expect(button).not.toBeDisabled())
  })

  it('the button is disabled during the generating state', async () => {
    const user = userEvent.setup()
    mockUseHouseholdRole.mockReturnValue({ data: 'owner' })
    mockExportHousehold.mockImplementation(() => new Promise(() => {})) // never resolves

    renderExport()
    const button = screen.getByRole('button', { name: /export your data/i })
    await user.click(button)

    await waitFor(() => expect(button).toBeDisabled())
    expect(screen.getByText(/preparing your export/i)).toBeInTheDocument()
  })
})

describe('ExportSection — error states', () => {
  it.each([
    ['not_owner', /only the household owner can export data/i],
    ['unauthorized', /session has expired/i],
    ['export_too_large', /too large to export/i],
    ['generic', /could not generate your export/i],
  ] as const)('a %s error shows the matching message and re-enables the button', async (reason, expectedText) => {
    const user = userEvent.setup()
    mockUseHouseholdRole.mockReturnValue({ data: 'owner' })
    mockExportHousehold.mockResolvedValue({ status: 'error', reason })

    renderExport()
    const button = screen.getByRole('button', { name: /export your data/i })
    await user.click(button)

    await waitFor(() => expect(screen.getByText(expectedText)).toBeInTheDocument())
    expect(button).not.toBeDisabled()
    expect(mockDownloadBlob).not.toHaveBeenCalled()
  })

  it('a retry after an error calls exportHousehold again', async () => {
    const user = userEvent.setup()
    mockUseHouseholdRole.mockReturnValue({ data: 'owner' })
    mockExportHousehold.mockResolvedValueOnce({ status: 'error', reason: 'generic' })
    mockExportHousehold.mockResolvedValueOnce({ status: 'ok', blob: new Blob(['x']), filename: 'x.zip' })

    renderExport()
    const button = screen.getByRole('button', { name: /export your data/i })
    await user.click(button)
    await waitFor(() => expect(screen.getByText(/could not generate your export/i)).toBeInTheDocument())

    await user.click(button)
    await waitFor(() => expect(mockDownloadBlob).toHaveBeenCalled())
    expect(mockExportHousehold).toHaveBeenCalledTimes(2)
  })
})

describe('ExportSection — i18n EN/RO parity', () => {
  it('renders Romanian strings when the active language is ro', async () => {
    mockUseHouseholdRole.mockReturnValue({ data: 'owner' })
    await i18n.changeLanguage('ro')
    renderExport()
    // "Exportă datele" is both the section title and the button label —
    // scope to the heading specifically to avoid an ambiguous match.
    expect(screen.getByRole('heading', { name: 'Exportă datele' })).toBeInTheDocument()
    expect(screen.getByText(/nu șterge și nu modifică nimic/i)).toBeInTheDocument()
  })

  it('a ro error message renders in Romanian', async () => {
    const user = userEvent.setup()
    mockUseHouseholdRole.mockReturnValue({ data: 'owner' })
    mockExportHousehold.mockResolvedValue({ status: 'error', reason: 'not_owner' })
    await i18n.changeLanguage('ro')

    renderExport()
    await user.click(screen.getByRole('button', { name: /exportă datele/i }))

    await waitFor(() => expect(screen.getByText(/numai proprietarul gospodăriei poate exporta datele/i)).toBeInTheDocument())
  })
})
