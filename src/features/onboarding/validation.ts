import { z } from 'zod'

/** Onboarding schemas. Messages are i18n keys resolved by the wizard. */
export const displayNameSchema = z
  .string()
  .trim()
  .max(80, 'onboarding.validation.displayNameMax')

export const profileStepSchema = z.object({
  displayName: displayNameSchema.optional().or(z.literal('')),
})

const countryCode = z
  .string()
  .regex(/^[A-Z]{2}$/, 'onboarding.validation.countryRequired')

const currency = z
  .string()
  .regex(/^[A-Z]{3}$/, 'onboarding.validation.currencyRequired')

export const regionStepSchema = z.object({
  countryCode,
  fiscalResidenceCountryCode: countryCode,
  locale: z.string().min(2, 'onboarding.validation.localeRequired'),
  baseCurrency: currency,
  timezone: z.string().min(1, 'onboarding.validation.timezoneRequired'),
})

export type ProfileStepValues = z.infer<typeof profileStepSchema>
export type RegionStepValues = z.infer<typeof regionStepSchema>
