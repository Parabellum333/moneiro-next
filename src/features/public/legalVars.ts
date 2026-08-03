import { legalConfig } from './legalConfig'

/**
 * The interpolation values every legal-document section body may reference
 * (`{{operatorName}}`, `{{contactEmail}}`, and so on) — sourced from the
 * single `legalConfig`, never retyped per section. Passing the full object
 * to every section is harmless: i18next only substitutes the placeholders
 * a given string actually contains.
 */
export const legalVars = {
  operatorName: legalConfig.operatorName,
  operatorCountry: legalConfig.operatorCountry,
  contactEmail: legalConfig.contactEmail,
  minAge: legalConfig.minimumAge,
  governingLaw: legalConfig.governingLaw,
  domain: legalConfig.domain,
  availability: legalConfig.availability,
  refundWindowDays: legalConfig.refund.windowDays,
  responseDays: legalConfig.supportResponseTarget.businessDays,
  tombstoneDays: legalConfig.deletionTombstoneMaxDays,
} as const
