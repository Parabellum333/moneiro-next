import type { ReactNode } from 'react'
import { AlertTriangle, CheckCircle2, Info, XCircle } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { cn } from '@/lib/cn'

export type AlertTone = 'info' | 'positive' | 'warning' | 'danger'

interface AlertProps {
  tone?: AlertTone
  title?: ReactNode
  children?: ReactNode
  className?: string
}

const config: Record<AlertTone, { icon: LucideIcon; wrap: string; icon_: string }> = {
  info: {
    icon: Info,
    wrap: 'bg-primary-soft border-primary/20',
    icon_: 'text-primary',
  },
  positive: {
    icon: CheckCircle2,
    wrap: 'bg-positive-soft border-positive/20',
    icon_: 'text-positive',
  },
  warning: {
    icon: AlertTriangle,
    wrap: 'bg-warning-soft border-warning/25',
    icon_: 'text-warning',
  },
  danger: {
    icon: XCircle,
    wrap: 'bg-danger-soft border-danger/20',
    icon_: 'text-danger',
  },
}

export function Alert({ tone = 'info', title, children, className }: AlertProps) {
  const { icon: Icon, wrap, icon_ } = config[tone]
  return (
    <div
      role={tone === 'danger' ? 'alert' : 'status'}
      className={cn(
        'flex gap-3 rounded-lg border p-4 text-ink',
        wrap,
        className,
      )}
    >
      <Icon className={cn('mt-0.5 h-5 w-5 shrink-0', icon_)} aria-hidden="true" />
      <div className="flex flex-col gap-1">
        {title && <p className="text-sm font-semibold text-ink">{title}</p>}
        {children && <div className="text-sm text-ink-muted">{children}</div>}
      </div>
    </div>
  )
}
