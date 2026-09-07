import type { HTMLAttributes, ReactNode } from 'react'
import { cn } from '@/lib/utils'

export function Card({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn('bg-card rounded-lg border border-border overflow-hidden', className)}
      {...props}
    />
  )
}

export function CardHeader({
  children,
  action,
  className,
}: {
  children: ReactNode
  action?: ReactNode
  className?: string
}) {
  return (
    <div
      className={cn(
        'px-4 py-3 border-b border-border flex items-center justify-between gap-3',
        className,
      )}
    >
      <div className="font-medium text-card-foreground">{children}</div>
      {action && <div className="text-xs text-muted-foreground flex-shrink-0">{action}</div>}
    </div>
  )
}

export function CardBody({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('p-4', className)} {...props} />
}
