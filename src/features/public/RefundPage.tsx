import { LegalDraftPage } from './LegalDraftPage'
import type { LegalDraftSection } from './LegalDraftPage'

const SECTIONS: LegalDraftSection[] = [
  { titleKey: 'refund.sectionWhatTitle', bodyKey: 'refund.sectionWhatBody' },
  { titleKey: 'refund.sectionWindowTitle' },
  { titleKey: 'refund.sectionHowTitle', bodyKey: 'refund.sectionHowBody' },
  { titleKey: 'refund.sectionAfterTitle', bodyKey: 'refund.sectionAfterBody' },
  { titleKey: 'refund.sectionContactTitle', bodyKey: 'refund.sectionContactBody' },
]

export function RefundPage() {
  return (
    <LegalDraftPage
      metaTitleKey="refund.meta.title"
      metaDescriptionKey="refund.meta.description"
      titleKey="refund.title"
      sections={SECTIONS}
    />
  )
}
