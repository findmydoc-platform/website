import type { FocusEvent } from 'react'

export function revealConsentControl({ target }: FocusEvent<HTMLElement>) {
  if (target.tabIndex >= 0 && target.matches(':focus-visible')) {
    target.scrollIntoView?.({ block: 'nearest', inline: 'nearest', behavior: 'instant' })
  }
}
