import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Inbox } from 'lucide-react'
import { Button } from '@/components/ui'
import type { CategoryView } from '../model'
import { useHouseholdRole } from '../useFinance'
import { useReviewActions, useReviewInbox } from '../useReviewInbox'
import { errorKeyFor } from '../writeErrors'
import { ReviewInboxModal } from './ReviewInboxModal'

/**
 * Track C, CI-C5 — the entry to the "To review" inbox. Shown only while
 * something waits for review, so an up-to-date household sees nothing extra.
 */
export function ReviewInboxButton({
  categories,
  language,
}: {
  categories: CategoryView[]
  language: string
}) {
  const { t } = useTranslation(['money'])
  const inbox = useReviewInbox()
  const { markDone, setCategory } = useReviewActions()
  const role = useHouseholdRole()
  const canWrite = role.data == null || role.data !== 'viewer'
  const [open, setOpen] = useState(false)
  const [errorKey, setErrorKey] = useState<string | null>(null)

  if (!open && inbox.items.length === 0) return null

  const run = async (write: () => Promise<unknown>) => {
    setErrorKey(null)
    try {
      await write()
    } catch (e) {
      setErrorKey(errorKeyFor(e))
      throw e
    }
  }

  return (
    <>
      <Button
        variant="secondary"
        leadingIcon={<Inbox className="h-5 w-5" aria-hidden="true" />}
        onClick={() => setOpen(true)}
        data-testid="money-review-inbox"
      >
        {t('money:review.entry', { count: inbox.items.length })}
      </Button>
      {open && (
        <ReviewInboxModal
          open
          onClose={() => {
            setOpen(false)
            setErrorKey(null)
          }}
          items={inbox.items}
          categories={categories}
          language={language}
          canWrite={canWrite}
          errorKey={errorKey}
          busy={markDone.isPending || setCategory.isPending}
          onMarkReviewed={(ids) => run(() => markDone.mutateAsync(ids))}
          onSetCategory={(ids, categoryId) =>
            run(async () => {
              await setCategory.mutateAsync({ ids, categoryId })
              await markDone.mutateAsync(ids)
            })
          }
        />
      )}
    </>
  )
}
