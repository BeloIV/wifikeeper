import type { ReactNode } from 'react'

export function Field({
  label,
  children,
  hint,
  error,
}: {
  label: ReactNode
  children: ReactNode
  hint?: string
  error?: string
}) {
  return (
    <div>
      <label className="text-xs font-medium text-muted-foreground block mb-1">{label}</label>
      {children}
      {hint && !error && <p className="text-xs text-muted-foreground mt-0.5">{hint}</p>}
      {error && <p className="text-xs text-destructive mt-0.5">{error}</p>}
    </div>
  )
}
