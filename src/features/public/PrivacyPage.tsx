import { LegalDraftPage } from './LegalDraftPage'
import type { LegalDraftSection } from './LegalDraftPage'
import { legalVars } from './legalVars'

const SECTIONS: LegalDraftSection[] = [
  { id: 'who-we-are', titleKey: 'privacy.sectionWhoTitle', bodyKey: 'privacy.sectionWhoBody', bodyOptions: legalVars },
  { id: 'scope', titleKey: 'privacy.sectionScopeTitle', bodyKey: 'privacy.sectionScopeBody', bodyOptions: legalVars },
  { id: 'data-we-collect', titleKey: 'privacy.sectionDataTitle', bodyKey: 'privacy.sectionDataBody', bodyOptions: legalVars },
  { id: 'what-we-dont-collect', titleKey: 'privacy.sectionNotCollectedTitle', bodyKey: 'privacy.sectionNotCollectedBody', bodyOptions: legalVars },
  { id: 'purposes', titleKey: 'privacy.sectionPurposesTitle', bodyKey: 'privacy.sectionPurposesBody', bodyOptions: legalVars },
  { id: 'legal-bases', titleKey: 'privacy.sectionLegalBasesTitle', bodyKey: 'privacy.sectionLegalBasesBody', bodyOptions: legalVars },
  { id: 'who-else-processes', titleKey: 'privacy.sectionProcessorsTitle', bodyKey: 'privacy.sectionProcessorsBody', bodyOptions: legalVars },
  { id: 'international-transfers', titleKey: 'privacy.sectionTransfersTitle', bodyKey: 'privacy.sectionTransfersBody', bodyOptions: legalVars },
  { id: 'retention', titleKey: 'privacy.sectionRetentionTitle', bodyKey: 'privacy.sectionRetentionBody', bodyOptions: legalVars },
  { id: 'security', titleKey: 'privacy.sectionSecurityTitle', bodyKey: 'privacy.sectionSecurityBody', bodyOptions: legalVars },
  { id: 'your-rights', titleKey: 'privacy.sectionRightsTitle', bodyKey: 'privacy.sectionRightsBody', bodyOptions: legalVars },
  { id: 'children', titleKey: 'privacy.sectionChildrenTitle', bodyKey: 'privacy.sectionChildrenBody', bodyOptions: legalVars },
  { id: 'cookies-and-storage', titleKey: 'privacy.sectionCookiesTitle', bodyKey: 'privacy.sectionCookiesBody', bodyOptions: legalVars },
  { id: 'changes', titleKey: 'privacy.sectionChangesTitle', bodyKey: 'privacy.sectionChangesBody', bodyOptions: legalVars },
  { id: 'contact', titleKey: 'privacy.sectionContactTitle', bodyKey: 'privacy.sectionContactBody', bodyOptions: legalVars },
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
