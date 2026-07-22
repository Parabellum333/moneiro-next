import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
} from 'react'
import type { ReactNode } from 'react'
import { CheckCircle2, Info, X, XCircle } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { Portal } from './Portal'
import { cn } from '@/lib/cn'

export type ToastTone = 'info' | 'positive' | 'danger'

interface ToastOptions {
  message: string
  tone?: ToastTone
  duration?: number
}

interface ToastEntry extends Required<Omit<ToastOptions, 'duration'>> {
  id: string
}

interface ToastContextValue {
  toast: (options: ToastOptions) => void
}

const ToastContext = createContext<ToastContextValue | null>(null)

const icons: Record<ToastTone, LucideIcon> = {
  info: Info,
  positive: CheckCircle2,
  danger: XCircle,
}

const toneStyles: Record<ToastTone, string> = {
  info: 'text-primary',
  positive: 'text-positive',
  danger: 'text-danger',
}

export function ToastProvider({
  children,
  dismissLabel,
}: {
  children: ReactNode
  dismissLabel: string
}) {
  const [toasts, setToasts] = useState<ToastEntry[]>([])
  const counter = useRef(0)

  const remove = useCallback((id: string) => {
    setToasts((current) => current.filter((t) => t.id !== id))
  }, [])

  const toast = useCallback(
    ({ message, tone = 'info', duration = 4000 }: ToastOptions) => {
      counter.current += 1
      const id = `toast-${counter.current}`
      setToasts((current) => [...current, { id, message, tone }])
      window.setTimeout(() => remove(id), duration)
    },
    [remove],
  )

  const value = useMemo(() => ({ toast }), [toast])

  return (
    <ToastContext.Provider value={value}>
      {children}
      <Portal>
        <div
          className="pointer-events-none fixed inset-x-0 bottom-0 z-[60] flex flex-col items-center gap-2 p-4 sm:inset-x-auto sm:end-0 sm:items-end"
          aria-live="polite"
          aria-atomic="false"
        >
          {toasts.map((t) => {
            const Icon = icons[t.tone]
            return (
              <div
                key={t.id}
                role="status"
                className="pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-lg border border-border bg-surface p-4 shadow-pop"
              >
                <Icon
                  className={cn('mt-0.5 h-5 w-5 shrink-0', toneStyles[t.tone])}
                  aria-hidden="true"
                />
                <p className="flex-1 text-sm text-ink">{t.message}</p>
                <button
                  type="button"
                  onClick={() => remove(t.id)}
                  aria-label={dismissLabel}
                  className="text-ink-subtle hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            )
          })}
        </div>
      </Portal>
    </ToastContext.Provider>
  )
}

// eslint-disable-next-line react-refresh/only-export-components
export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext)
  if (!ctx) throw new Error('useToast must be used within a ToastProvider')
  return ctx
}
