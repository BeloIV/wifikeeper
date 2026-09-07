import type { ReactNode } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import { X } from 'lucide-react'

export function Modal({
  onClose,
  title,
  children,
  maxWidth = 'max-w-md',
}: {
  onClose: () => void
  title: string
  children: ReactNode
  maxWidth?: string
}) {
  return (
    <Dialog.Root open onOpenChange={(next) => !next && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay
          className="fixed inset-0 z-50 bg-black/30"
          style={{ padding: '16px 16px calc(16px + env(safe-area-inset-bottom))' }}
        >
          <div className="flex h-full items-center justify-center">
            <Dialog.Content
              className={`bg-card rounded-2xl w-full ${maxWidth} shadow-xl flex flex-col outline-none`}
              style={{ maxHeight: 'min(90vh, calc(100dvh - 80px))' }}
              onOpenAutoFocus={(e) => {
                if (window.matchMedia('(max-width: 640px)').matches) e.preventDefault()
              }}
            >
              <Dialog.Description className="sr-only">{title}</Dialog.Description>
              <div className="flex items-center justify-between px-5 py-4 border-b border-border flex-shrink-0">
                <Dialog.Title className="font-semibold text-card-foreground">{title}</Dialog.Title>
                <Dialog.Close asChild>
                  <button className="btn-icon" aria-label="Zavrieť">
                    <X className="w-4 h-4" />
                  </button>
                </Dialog.Close>
              </div>
              <div className="p-5 overflow-y-auto">{children}</div>
            </Dialog.Content>
          </div>
        </Dialog.Overlay>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
