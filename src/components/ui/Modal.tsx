import { useEffect, useId, useState } from 'react'
import type { ReactNode } from 'react'
import { X } from 'lucide-react'
import { Portal } from './Portal'
import { IconButton } from './IconButton'
import { useFocusTrap } from '@/lib/useFocusTrap'
import { useScrollLock } from '@/lib/useScrollLock'
import { useIsMobile } from '@/lib/useMediaQuery'
import { cn } from '@/lib/cn'

export type ModalPresentation = 'auto' | 'center' | 'sheet'

export interface ModalProps {
  open: boolean
  onClose: () => void
  title: ReactNode
  /** Accessible label for the close control (localized by the caller). */
  closeLabel: string
  children?: ReactNode
  footer?: ReactNode
  /** `auto` = centered dialog on desktop, bottom sheet on mobile. */
  presentation?: ModalPresentation
}

export function Modal({
  open,
  onClose,
  title,
  closeLabel,
  children,
  footer,
  presentation = 'auto',
}: ModalProps) {
  const isMobile = useIsMobile()
  // A state-backed callback ref, not a plain useRef: the panel mounts inside
  // a Portal, whose own real DOM insertion is a separate commit from this
  // one. useFocusTrap needs to re-run exactly when that happens, which only
  // a value that actually changes (state) can trigger — a RefObject's
  // identity never does.
  const [panelNode, setPanelNode] = useState<HTMLDivElement | null>(null)
  const titleId = useId()

  const asSheet =
    presentation === 'sheet' || (presentation === 'auto' && isMobile)

  useScrollLock(open)
  useFocusTrap(panelNode, open)

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null

  return (
    <Portal>
      <div
        className={cn(
          'fixed inset-0 z-50 flex',
          asSheet ? 'items-end justify-center' : 'items-center justify-center p-4',
        )}
      >
        <div
          className="absolute inset-0 bg-ink/40"
          onClick={onClose}
          aria-hidden="true"
        />
        <div
          ref={setPanelNode}
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          // A programmatic focus target of last resort (no focusable control
          // inside), never a Tab stop of its own.
          tabIndex={-1}
          className={cn(
            // A bounded flex column: header + footer stay put, only the body
            // scrolls. `dvh` tracks the visible viewport (mobile URL bar and
            // on-screen keyboard), so the last field is always reachable.
            'relative z-10 flex w-full flex-col overflow-hidden bg-surface shadow-pop',
            asSheet
              ? 'max-h-[90dvh] rounded-t-2xl'
              : 'max-h-[calc(100dvh-2rem)] max-w-lg rounded-xl',
          )}
        >
          {asSheet && (
            <div className="flex shrink-0 justify-center pt-3" aria-hidden="true">
              <span className="h-1.5 w-10 rounded-full bg-border" />
            </div>
          )}
          <div className="flex shrink-0 items-start justify-between gap-4 p-6 pb-4">
            <h2 id={titleId} className="text-base font-semibold text-ink">
              {title}
            </h2>
            <IconButton
              label={closeLabel}
              icon={<X className="h-5 w-5" />}
              onClick={onClose}
            />
          </div>
          <div
            className={cn(
              // The only scrollable region. `min-h-0` lets it shrink inside the
              // bounded column; `overscroll-contain` stops scroll chaining to
              // the locked page behind.
              'min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 text-base text-ink-muted',
              footer ? 'pb-6' : 'pb-[calc(1.5rem+env(safe-area-inset-bottom))]',
            )}
          >
            {children}
          </div>
          {footer && (
            <div className="flex shrink-0 flex-col-reverse gap-3 border-t border-border p-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] sm:flex-row sm:justify-end">
              {footer}
            </div>
          )}
        </div>
      </div>
    </Portal>
  )
}

/** Alias — some call sites prefer the "Dialog" name. */
export const Dialog = Modal
