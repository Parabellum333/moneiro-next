import { useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { useOnClickOutside } from '@/lib/useOnClickOutside'
import { cn } from '@/lib/cn'

export interface DropdownItem {
  key: string
  label: string
  icon?: ReactNode
  onSelect: () => void
  tone?: 'default' | 'danger'
}

interface DropdownProps {
  /** Render prop for the trigger. Receives props to spread onto a button. */
  trigger: (props: {
    onClick: () => void
    'aria-expanded': boolean
    'aria-haspopup': 'menu'
  }) => ReactNode
  items: DropdownItem[]
  align?: 'start' | 'end'
}

export function Dropdown({ trigger, items, align = 'start' }: DropdownProps) {
  const [open, setOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)

  useOnClickOutside([containerRef], () => setOpen(false), open)

  return (
    <div ref={containerRef} className="relative inline-block">
      {trigger({
        onClick: () => setOpen((v) => !v),
        'aria-expanded': open,
        'aria-haspopup': 'menu',
      })}
      {open && (
        <div
          role="menu"
          onKeyDown={(e) => {
            if (e.key === 'Escape') setOpen(false)
          }}
          className={cn(
            'absolute z-40 mt-2 min-w-[12rem] rounded-lg border border-border ' +
              'bg-surface p-1 shadow-pop',
            align === 'end' ? 'end-0' : 'start-0',
          )}
        >
          {items.map((item) => (
            <button
              key={item.key}
              role="menuitem"
              type="button"
              onClick={() => {
                item.onSelect()
                setOpen(false)
              }}
              className={cn(
                'flex min-h-touch w-full items-center gap-3 rounded-md px-3 text-start ' +
                  'text-sm transition-colors hover:bg-surface-muted ' +
                  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 ' +
                  'focus-visible:outline-focus',
                item.tone === 'danger' ? 'text-danger' : 'text-ink',
              )}
            >
              {item.icon && (
                <span aria-hidden="true" className="text-ink-subtle">
                  {item.icon}
                </span>
              )}
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
