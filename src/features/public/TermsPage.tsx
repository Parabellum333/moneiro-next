import { LegalDraftPage } from './LegalDraftPage'
import type { LegalDraftSection } from './LegalDraftPage'

const SECTIONS: LegalDraftSection[] = [
  { titleKey: 'terms.sectionAcceptanceTitle' },
  { titleKey: 'terms.sectionEligibilityTitle' },
  { titleKey: 'terms.sectionServiceTitle', bodyKey: 'terms.sectionServiceBody' },
  { titleKey: 'terms.sectionResponsibilitiesTitle', bodyKey: 'terms.sectionResponsibilitiesBody' },
  { titleKey: 'terms.sectionPaymentTitle', bodyKey: 'terms.sectionPaymentBody' },
  { titleKey: 'terms.sectionTerminationTitle', bodyKey: 'terms.sectionTerminationBody' },
  { titleKey: 'terms.sectionLiabilityTitle' },
  { titleKey: 'terms.sectionLawTitle' },
  { titleKey: 'terms.sectionChangesTitle' },
  { titleKey: 'terms.sectionContactTitle', bodyKey: 'terms.sectionContactBody' },
]

export function TermsPage() {
  return (
    <LegalDraftPage
      metaTitleKey="terms.meta.title"
      metaDescriptionKey="terms.meta.description"
      titleKey="terms.title"
      sections={SECTIONS}
    />
  )
}
