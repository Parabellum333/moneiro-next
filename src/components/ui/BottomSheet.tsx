import type { ReactNode } from 'react'
import { Modal } from './Modal'

interface BottomSheetProps {
  open: boolean
  onClose: () => void
  title: ReactNode
  closeLabel: string
  children?: ReactNode
  footer?: ReactNode
}

/**
 * A dialog that always presents as a bottom sheet, on every viewport. For the
 * responsive "modal on desktop → sheet on mobile" behavior use `Modal` with the
 * default `auto` presentation.
 */
export function BottomSheet(props: BottomSheetProps) {
  return <Modal {...props} presentation="sheet" />
}
