import type { LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'

export function EmptyState({
  icon: Icon,
  message,
  className,
}: {
  icon: LucideIcon
  message: string
  className?: string
}) {
  return (
    <div className={cn('flex flex-col items-center justify-center gap-2 text-muted-foreground', className)}>
      <Icon className="h-5 w-5 opacity-60" strokeWidth={1.6} />
      <p className="text-xs">{message}</p>
    </div>
  )
}
