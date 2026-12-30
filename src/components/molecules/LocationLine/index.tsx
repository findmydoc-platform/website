import * as React from 'react'
import { MapPin } from 'lucide-react'

import { cn } from '@/utilities/ui'

export function LocationLine({
  value,
  href,
  newTabDescription,
  className,
}: {
  value: string
  href?: string
  newTabDescription?: string
  className?: string
}) {
  const content = (
    <React.Fragment>
      <MapPin className="size-4 text-muted-foreground" aria-hidden="true" />
      <span>{value}</span>
    </React.Fragment>
  )

  if (href) {
    return (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={[`${value} · Google Maps`, newTabDescription?.trim()].filter(Boolean).join(' ')}
        className={cn(
          'inline-flex items-center gap-2 text-sm text-foreground transition-colors hover:text-primary',
          className,
        )}
      >
        {content}
      </a>
    )
  }

  return <div className={cn('inline-flex items-center gap-2 text-sm', className)}>{content}</div>
}
