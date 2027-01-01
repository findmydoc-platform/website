import type {
  CollectionAfterChangeHook,
  CollectionAfterDeleteHook,
  CollectionAfterOperationHook,
  CollectionBeforeOperationHook,
  PayloadRequest,
} from 'payload'
import type { Clinictreatment } from '@/payload-types'
import { normalizeNativeFinalWriteOperation } from '@/access/nativeFinalOperation'
import { lockCatalogueTreatments } from '@/features/clinicPairs/catalogue'
import { priceContribution, updateTreatmentAveragePrice } from './averagePriceUtils'

type PriceChanges = { ids: Set<number>; deletions: Map<number, number> }
const pending = new WeakMap<PayloadRequest, PriceChanges>()

export const prepareAveragePrices: CollectionBeforeOperationHook = async ({ args, operation, req }) => {
  if (!normalizeNativeFinalWriteOperation(operation)) return
  pending.delete(req)
  if (req.context.skipHooks) return
  const deletions = new Map<number, number>()
  pending.set(req, { ids: new Set(), deletions })
  if (operation !== 'delete' || !args.select) return

  const { docs } = await req.payload.find({
    collection: 'clinictreatments',
    where: 'id' in args && args.id != null ? { id: { equals: args.id } } : args.where,
    depth: 0,
    pagination: false,
    limit: 0,
    select: { active: true, price: true, treatment: true },
    overrideAccess: true,
    req,
  })
  for (const doc of docs) {
    const previous = priceContribution(doc)
    if (previous) deletions.set(doc.id, previous.id)
  }
}

export const collectPriceChange: CollectionAfterChangeHook<Clinictreatment> = ({ data, doc, previousDoc, req }) => {
  const ids = pending.get(req)?.ids
  if (!ids) return doc
  const previous = priceContribution(previousDoc)
  const current = priceContribution({ ...previousDoc, ...data, ...doc })
  if (previous?.id === current?.id && previous?.price === current?.price) return doc
  if (previous) ids.add(previous.id)
  if (current) ids.add(current.id)
  return doc
}

export const collectPriceDeletion: CollectionAfterDeleteHook<Clinictreatment> = ({ doc, id, req }) => {
  const changes = pending.get(req)
  if (!changes) return doc
  const treatment = changes.deletions.get(Number(id)) ?? priceContribution(doc)?.id
  if (treatment) changes.ids.add(treatment)
  return doc
}

export const updateAveragePrices: CollectionAfterOperationHook = async ({ req, operation, result }) => {
  if (!normalizeNativeFinalWriteOperation(operation)) return result
  const ids = pending.get(req)?.ids
  pending.delete(req)
  if (!ids?.size) return result
  await lockCatalogueTreatments(req, [...ids])
  for (const id of ids) await updateTreatmentAveragePrice(req, id)
  return result
}
