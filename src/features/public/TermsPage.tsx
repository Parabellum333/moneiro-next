import { useTranslation } from 'react-i18next'
import { PRO_PRICE_USD } from '@/features/billing/pricing'
import { formatCurrency } from '@/i18n/format'
import { LegalDraftPage } from './LegalDraftPage'
import type { LegalDraftSection } from './LegalDraftPage'
import { legalVars } from './legalVars'

/**
 * Etapa 8C — pricing here is interpolated from the SAME `PRO_PRICE_USD`
 * constant `PricingPage.tsx`/`PlanSection.tsx` already read, formatted with
 * the current UI locale — never a second, hand-typed "$5.99"/"$49.99" that
 * could drift. `FREE_PLAN_LIMITS` is deliberately NOT referenced here: the
 * Free-plan limit numbers come from `get_household_entitlements()` (the SQL
 * entitlements contract), while the Pro *prices* are a frontend/commercial
 * constant Lemon Squeezy must also be configured to match — the two are
 * different sources of truth and this page never conflates them.
 */
export function TermsPage() {
  const { i18n } = useTranslation('public')
  const priceVars = {
    ...legalVars,
    monthlyPrice: formatCurrency(PRO_PRICE_USD.monthly, i18n.language, 'USD'),
    annualPrice: formatCurrency(PRO_PRICE_USD.annual, i18n.language, 'USD'),
  }

  const SECTIONS: LegalDraftSection[] = [
    { id: 'operator-identity', titleKey: 'terms.sectionOperatorTitle', bodyKey: 'terms.sectionOperatorBody', bodyOptions: legalVars },
    { id: 'acceptance', titleKey: 'terms.sectionAcceptanceTitle', bodyKey: 'terms.sectionAcceptanceBody', bodyOptions: legalVars },
    { id: 'eligibility', titleKey: 'terms.sectionEligibilityTitle', bodyKey: 'terms.sectionEligibilityBody', bodyOptions: legalVars },
    { id: 'account-security', titleKey: 'terms.sectionAccountSecurityTitle', bodyKey: 'terms.sectionAccountSecurityBody', bodyOptions: legalVars },
    { id: 'service-description', titleKey: 'terms.sectionServiceTitle', bodyKey: 'terms.sectionServiceBody', bodyOptions: legalVars },
    { id: 'free-and-pro', titleKey: 'terms.sectionPlansTitle', bodyKey: 'terms.sectionPlansBody', bodyOptions: legalVars },
    { id: 'pricing', titleKey: 'terms.sectionPricingTitle', bodyKey: 'terms.sectionPricingBody', bodyOptions: priceVars },
    { id: 'no-trial', titleKey: 'terms.sectionNoTrialTitle', bodyKey: 'terms.sectionNoTrialBody', bodyOptions: legalVars },
    { id: 'lemon-squeezy-mor', titleKey: 'terms.sectionMorTitle', bodyKey: 'terms.sectionMorBody', bodyOptions: legalVars },
    { id: 'renewal-cancellation', titleKey: 'terms.sectionRenewalTitle', bodyKey: 'terms.sectionRenewalBody', bodyOptions: legalVars },
    { id: 'grace-period', titleKey: 'terms.sectionGraceTitle', bodyKey: 'terms.sectionGraceBody', bodyOptions: legalVars },
    { id: 'refunds', titleKey: 'terms.sectionRefundsTitle', bodyKey: 'terms.sectionRefundsBody', bodyOptions: legalVars },
    { id: 'acceptable-use', titleKey: 'terms.sectionAcceptableUseTitle', bodyKey: 'terms.sectionAcceptableUseBody', bodyOptions: legalVars },
    { id: 'your-data-ownership', titleKey: 'terms.sectionYourDataTitle', bodyKey: 'terms.sectionYourDataBody', bodyOptions: legalVars },
    { id: 'our-ip-and-brand', titleKey: 'terms.sectionIpTitle', bodyKey: 'terms.sectionIpBody', bodyOptions: legalVars },
    { id: 'export-and-deletion', titleKey: 'terms.sectionExportDeletionTitle', bodyKey: 'terms.sectionExportDeletionBody', bodyOptions: legalVars },
    { id: 'no-advice', titleKey: 'terms.sectionNoAdviceTitle', bodyKey: 'terms.sectionNoAdviceBody', bodyOptions: legalVars },
    { id: 'data-accuracy', titleKey: 'terms.sectionAccuracyTitle', bodyKey: 'terms.sectionAccuracyBody', bodyOptions: legalVars },
    { id: 'availability-and-changes', titleKey: 'terms.sectionAvailabilityTitle', bodyKey: 'terms.sectionAvailabilityBody', bodyOptions: legalVars },
    { id: 'suspension-termination', titleKey: 'terms.sectionTerminationTitle', bodyKey: 'terms.sectionTerminationBody', bodyOptions: legalVars },
    { id: 'third-party-services', titleKey: 'terms.sectionThirdPartyTitle', bodyKey: 'terms.sectionThirdPartyBody', bodyOptions: legalVars },
    { id: 'limitation-of-liability', titleKey: 'terms.sectionLiabilityTitle', bodyKey: 'terms.sectionLiabilityBody', bodyOptions: legalVars },
    { id: 'no-warranties', titleKey: 'terms.sectionWarrantiesTitle', bodyKey: 'terms.sectionWarrantiesBody', bodyOptions: legalVars },
    { id: 'governing-law', titleKey: 'terms.sectionLawTitle', bodyKey: 'terms.sectionLawBody', bodyOptions: legalVars },
    { id: 'changes-to-terms', titleKey: 'terms.sectionChangesTitle', bodyKey: 'terms.sectionChangesBody', bodyOptions: legalVars },
    { id: 'contact', titleKey: 'terms.sectionContactTitle', bodyKey: 'terms.sectionContactBody', bodyOptions: legalVars },
    { id: 'language', titleKey: 'terms.sectionLanguageTitle', bodyKey: 'terms.sectionLanguageBody', bodyOptions: legalVars },
  ]

  return (
    <LegalDraftPage
      metaTitleKey="terms.meta.title"
      metaDescriptionKey="terms.meta.description"
      titleKey="terms.title"
      sections={SECTIONS}
    />
  )
}
