import { LegalDraftPage } from './LegalDraftPage'
import type { LegalDraftSection } from './LegalDraftPage'
import { legalVars } from './legalVars'

const SECTIONS: LegalDraftSection[] = [
  { id: 'scope', titleKey: 'refund.sectionScopeTitle', bodyKey: 'refund.sectionScopeBody', bodyOptions: legalVars },
  { id: 'refund-window', titleKey: 'refund.sectionWindowTitle', bodyKey: 'refund.sectionWindowBody', bodyOptions: legalVars },
  { id: 'how-to-request', titleKey: 'refund.sectionHowTitle', bodyKey: 'refund.sectionHowBody', bodyOptions: legalVars },
  { id: 'who-processes', titleKey: 'refund.sectionProcessorTitle', bodyKey: 'refund.sectionProcessorBody', bodyOptions: legalVars },
  { id: 'processing-time', titleKey: 'refund.sectionTimingTitle', bodyKey: 'refund.sectionTimingBody', bodyOptions: legalVars },
  { id: 'outside-window', titleKey: 'refund.sectionOutsideTitle', bodyKey: 'refund.sectionOutsideBody', bodyOptions: legalVars },
  { id: 'cancellation-vs-refund', titleKey: 'refund.sectionCancelVsRefundTitle', bodyKey: 'refund.sectionCancelVsRefundBody', bodyOptions: legalVars },
  { id: 'downgrade-data', titleKey: 'refund.sectionDowngradeTitle', bodyKey: 'refund.sectionDowngradeBody', bodyOptions: legalVars },
  { id: 'chargebacks', titleKey: 'refund.sectionChargebackTitle', bodyKey: 'refund.sectionChargebackBody', bodyOptions: legalVars },
  { id: 'abuse-fraud', titleKey: 'refund.sectionAbuseTitle', bodyKey: 'refund.sectionAbuseBody', bodyOptions: legalVars },
  { id: 'contact', titleKey: 'refund.sectionContactTitle', bodyKey: 'refund.sectionContactBody', bodyOptions: legalVars },
  { id: 'mandatory-rights', titleKey: 'refund.sectionMandatoryRightsTitle', bodyKey: 'refund.sectionMandatoryRightsBody', bodyOptions: legalVars },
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
