import NextLink from 'next/link'
import type { ComponentProps } from 'react'

import { prefetchApprovals } from './prefetchApprovals'

export type NavigationLinkProps = Omit<ComponentProps<typeof NextLink>, 'prefetch'> & {
  prefetchApproval?: keyof typeof prefetchApprovals
}

export default function NavigationLink({ prefetchApproval, ...props }: NavigationLinkProps) {
  const isApproved =
    prefetchApproval !== undefined &&
    typeof props.href === 'string' &&
    Object.hasOwn(prefetchApprovals, prefetchApproval) &&
    props.href === prefetchApprovals[prefetchApproval]

  return <NextLink {...props} prefetch={isApproved ? 'auto' : false} />
}
