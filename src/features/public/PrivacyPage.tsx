import { LegalDraftPage } from './LegalDraftPage'
import type { LegalDraftSection } from './LegalDraftPage'

const SECTIONS: LegalDraftSection[] = [
  { titleKey: 'privacy.sectionWhoTitle' },
  { titleKey: 'privacy.sectionWhatTitle', bodyKey: 'privacy.sectionWhatBody' },
  { titleKey: 'privacy.sectionWhyTitle' },
  { titleKey: 'privacy.sectionWhoElseTitle', bodyKey: 'privacy.sectionWhoElseBody' },
  { titleKey: 'privacy.sectionRetentionTitle' },
  { titleKey: 'privacy.sectionRightsTitle', bodyKey: 'privacy.sectionRightsBody' },
  { titleKey: 'privacy.sectionChildrenTitle' },
  { titleKey: 'privacy.sectionTransfersTitle' },
  { titleKey: 'privacy.sectionChangesTitle' },
  { titleKey: 'privacy.sectionContactTitle', bodyKey: 'privacy.sectionContactBody' },
]

export function PrivacyPage() {
  return (
    <LegalDraftPage
      metaTitleKey="privacy.meta.title"
      metaDescriptionKey="privacy.meta.description"
      titleKey="privacy.title"
      sections={SECTIONS}
    />
  )
}
