import { it, expect } from 'vitest'
import { reconcileRatings } from '@/collections/reviews/reconcileRatings'
import { Reviews } from '@/collections/Reviews'
import { makePermissionSuite } from './generatePermissionSuite'

makePermissionSuite('reviews', Reviews)

it('exposes rating reconciliation only through the guarded POST handler', () => {
  const endpoints = Reviews.endpoints || []
  expect(
    endpoints.filter(({ path, handler }) => path === '/reconcile-ratings' || handler === reconcileRatings),
  ).toEqual([expect.objectContaining({ path: '/reconcile-ratings', method: 'post', handler: reconcileRatings })])
})
