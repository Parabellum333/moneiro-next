/** One visible Planning-history page; the RPC returns one sentinel beyond it. */
export const PLANNING_HISTORY_PAGE_LIMIT = 20

/** Cache contract marker: old household-wide arrays must never satisfy it. */
export const PLANNING_HISTORY_PAGE_CONTRACT = 'keyset-v1'

export interface DateCursor {
  date: string
  id: string
}

export interface EventCursor extends DateCursor {
  createdAt: string
}
