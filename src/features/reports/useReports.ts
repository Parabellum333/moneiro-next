import { useQuery } from '@tanstack/react-query'
import type { ReportFilters } from './reportModel'
import { getReportDataset } from './reportService'

export function reportQueryKey(filters: ReportFilters) {
  return [
    'reports',
    filters.householdId,
    filters.dateFrom,
    filters.dateTo,
    filters.accountIds ?? [],
    filters.categoryIds ?? [],
    filters.currencies ?? [],
  ] as const
}

export function useReportDataset(filters: ReportFilters | null) {
  return useQuery({
    queryKey: filters ? reportQueryKey(filters) : ['reports', 'disabled'],
    queryFn: () => getReportDataset(filters!),
    enabled: filters !== null,
    retry: false,
  })
}
