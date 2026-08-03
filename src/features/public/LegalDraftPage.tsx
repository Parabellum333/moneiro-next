import { useTranslation } from 'react-i18next'
import type { Namespace, TFunction } from 'i18next'
import { AlertTriangle } from 'lucide-react'
import { PublicLayout } from './PublicLayout'
import { usePageMeta } from './usePageMeta'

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
function tPublic<Ns extends Namespace>(t: TFunction<Ns>, key: string): string {
  return (t as unknown as (k: string) => string)(key)
}

export interface LegalDraftSection {
  /** A full key under the `public` namespace, e.g. `'privacy.sectionWhoTitle'`. */
  titleKey: string
  /** Optional body key. Omitted entirely for sections still pending a human decision (§ 6) — `legalDraft.pendingSection` renders instead, never a blank section or a user-visible "TODO". */
  bodyKey?: string
}

interface LegalDraftPageProps {
  metaTitleKey: string
  metaDescriptionKey: string
  titleKey: string
  sections: LegalDraftSection[]
}

/**
 * Etapa 8B — shared shell for `/privacy`, `/terms`, `/refund`: a structural
 * draft, never a final legal document. Every render carries a visible,
 * honest "not final" banner (never a user-facing "TODO"/"FIXME") and every
 * section either has real (non-legal, structural) copy or an explicit
 * "pending a decision" statement — docs/public-site-and-legal.md § 6 lists
 * exactly which decisions each pending section is waiting on. All three
 * pages' content lives under the single `public` i18n namespace's own
 * `privacy`/`terms`/`refund` sub-keys — `tk()` (this codebase's own
 * runtime-key helper) resolves them since the exact key is only known here,
 * at the call site, not as a literal.
 */
export function LegalDraftPage({ metaTitleKey, metaDescriptionKey, titleKey, sections }: LegalDraftPageProps) {
  const { t } = useTranslation('public')
  usePageMeta(tPublic(t, metaTitleKey), tPublic(t, metaDescriptionKey))

  return (
    <PublicLayout>
      <div className="mx-auto w-full max-w-3xl px-4 py-16 sm:px-6">
        <div
          role="status"
          className="mb-8 flex items-start gap-3 rounded-lg border border-warning/25 bg-warning-soft p-4 text-sm text-ink"
        >
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-warning" aria-hidden="true" />
          <span>{t('legalDraft.notFinalBanner')}</span>
        </div>

        <h1 className="text-3xl font-semibold tracking-tight text-ink sm:text-4xl">
          {tPublic(t, titleKey)}
          <span className="ms-3 align-middle text-sm font-normal text-warning">
            {t('legalDraft.notFinalShort')}
          </span>
        </h1>

        <div className="mt-8 flex flex-col gap-8">
          {sections.map((section) => (
            <div key={section.titleKey}>
              <h2 className="text-lg font-semibold text-ink">{tPublic(t, section.titleKey)}</h2>
              <p className="mt-1 text-sm text-ink-muted">
                {section.bodyKey ? tPublic(t, section.bodyKey) : t('legalDraft.pendingSection')}
              </p>
            </div>
          ))}
        </div>
      </div>
    </PublicLayout>
  )
}
