import { useTranslation } from 'react-i18next'
import type { LucideIcon } from 'lucide-react'
import { EmptyState } from '@/components/ui'

interface PagePlaceholderProps {
  title: string
  icon: LucideIcon
}

/**
 * Honest placeholder for a section whose logic ships in a later stage. States
 * plainly that the section is being built — no fake data, no "coming soon".
 */
export function PagePlaceholder({ title, icon }: PagePlaceholderProps) {
  const { t } = useTranslation()
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold text-ink">{title}</h1>
      <EmptyState
        icon={icon}
        title={title}
        description={t('placeholders.sectionBody')}
      />
    </div>
  )
}
