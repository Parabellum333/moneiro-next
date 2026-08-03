import { useTranslation } from 'react-i18next'
import type { Namespace, TFunction } from 'i18next'
import { AlertTriangle } from 'lucide-react'
import { PublicLayout } from './PublicLayout'
import { usePageMeta } from './usePageMeta'
import { legalConfig } from './legalConfig'

/**
 * `tk()` (src/i18n/tk.ts) is typed for the *default*-namespace `t`, so it
 * rejects the single-namespace `t` this page gets from `useTranslation('public')`.
 * Same one-line unsafe-cast trick as `tk()`, scoped to this file's own
 * runtime-key lookups (`titleKey`/`bodyKey` are only known as plain strings
 * passed in as props, not literals `t()` can type-check) — the cast happens
 * at the call site, not via a plain-function parameter type, because passing
 * an overloaded `TFunction` as an argument where a non-overloaded function
 * type is expected crashes this project's TS compiler version.
 */
function tPublic<Ns extends Namespace>(t: TFunction<Ns>, key: string, options?: Record<string, unknown>): string {
  return (t as unknown as (k: string, o?: Record<string, unknown>) => string)(key, options)
}

export interface LegalDraftSection {
  /** Anchor id (e.g. `'who-we-are'`) — becomes both the heading's `id` and the table-of-contents link target. */
  id: string
  /** A full key under the `public` namespace, e.g. `'privacy.sectionWhoTitle'`. */
  titleKey: string
  /** A full key under the `public` namespace. Body text may contain literal `\n\n` — rendered as separate paragraphs. */
  bodyKey: string
  /** Interpolation values for `bodyKey` (e.g. the shared contact email, refund window, or a price read from `pricing.ts`) — keeps every legal fact single-sourced instead of retyped per section. */
  bodyOptions?: Record<string, unknown>
}

interface LegalDraftPageProps {
  metaTitleKey: string
  metaDescriptionKey: string
  titleKey: string
  sections: LegalDraftSection[]
}

function paragraphs(text: string): string[] {
  return text.split('\n\n').filter(Boolean)
}

/**
 * Etapa 8C — shared shell for `/privacy`, `/terms`, `/refund`. Content is
 * now a complete, launch-ready draft (docs/public-site-and-legal.md § 6's
 * human decisions are all resolved) — but it is still explicitly a DRAFT:
 * `legalConfig.docStatus` stays `'draft'` and `effectiveDate` stays `null`
 * until Etapa 12's real public launch, and every page still says so via
 * the banner below. Nothing here claims a legal-compliance certification
 * (GDPR/CCPA/other) or that this text has been reviewed by a qualified
 * legal professional — see the banner's own wording.
 */
export function LegalDraftPage({ metaTitleKey, metaDescriptionKey, titleKey, sections }: LegalDraftPageProps) {
  const { t } = useTranslation('public')
  usePageMeta(tPublic(t, metaTitleKey), tPublic(t, metaDescriptionKey))

  return (
    <PublicLayout>
      <div className="mx-auto w-full max-w-3xl px-4 py-16 sm:px-6">
        {legalConfig.docStatus === 'draft' && (
          <div
            role="status"
            className="mb-8 flex items-start gap-3 rounded-lg border border-warning/25 bg-warning-soft p-4 text-sm text-ink"
          >
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-warning" aria-hidden="true" />
            <span>{t('legalDraft.notFinalBanner')}</span>
          </div>
        )}

        <h1 className="text-3xl font-semibold tracking-tight text-ink sm:text-4xl">
          {tPublic(t, titleKey)}
          {legalConfig.docStatus === 'draft' && (
            <span className="ms-3 align-middle text-sm font-normal text-warning">
              {t('legalDraft.notFinalShort')}
            </span>
          )}
        </h1>

        <p className="mt-2 text-sm text-ink-subtle">
          {legalConfig.effectiveDate
            ? t('legalDraft.effectiveDateKnown', { date: legalConfig.effectiveDate })
            : t('legalDraft.effectiveDateUnset')}
        </p>

        <nav aria-label={t('legalDraft.tocLabel')} className="mt-8 rounded-lg border border-border bg-surface p-4">
          <p className="mb-2 text-sm font-semibold text-ink">{t('legalDraft.tocLabel')}</p>
          <ol className="flex flex-col gap-1">
            {sections.map((section) => (
              <li key={section.id}>
                <a
                  href={`#${section.id}`}
                  className="text-sm text-primary underline underline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                >
                  {tPublic(t, section.titleKey)}
                </a>
              </li>
            ))}
          </ol>
        </nav>

        <div className="mt-8 flex flex-col gap-8">
          {sections.map((section) => (
            <div key={section.id}>
              <h2 id={section.id} className="scroll-mt-24 text-lg font-semibold text-ink">
                {tPublic(t, section.titleKey)}
              </h2>
              <div className="mt-2 flex flex-col gap-3 text-sm text-ink-muted">
                {paragraphs(tPublic(t, section.bodyKey, section.bodyOptions)).map((paragraph, i) => (
                  <p key={`${section.id}-${i}`}>{paragraph}</p>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </PublicLayout>
  )
}
