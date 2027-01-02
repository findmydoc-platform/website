import type { PayloadRequest } from 'payload'
import type { Clinictreatment } from '@/payload-types'
import { normalizeClinicTreatmentPrice } from '../priceValidation'

const centsPerEuro = 100

function priceInCents(price: number) {
  if (!Number.isFinite(price) || price < 0) return null
  const cents = Math.round(price * centsPerEuro)
  return cents / centsPerEuro === normalizeClinicTreatmentPrice(price) ? cents : null
}

type Offer = Pick<Clinictreatment, 'active' | 'price' | 'treatment'> & { deletedAt?: unknown }

export function priceContribution(offer: Offer) {
  const id = Number(typeof offer.treatment === 'object' ? offer.treatment?.id : offer.treatment)
  if (!Number.isSafeInteger(id) || id <= 0 || !offer.active || offer.deletedAt) return null
  const price = priceInCents(offer.price)
  return price === null ? null : { id, price }
}

function averagePriceOf(offers: Pick<Clinictreatment, 'price'>[]) {
  let total = 0
  let count = 0
  for (const offer of offers) {
    const cents = priceInCents(offer.price)
    if (cents === null) continue
    total += cents
    count++
  }
  return count === 0 ? null : total / (count * centsPerEuro)
}

export async function updateTreatmentAveragePrice(req: PayloadRequest, id: number) {
  const { docs } = await req.payload.find({
    collection: 'clinictreatments',
    where: { and: [{ treatment: { equals: id } }, { active: { equals: true } }] },
    depth: 0,
    pagination: false,
    limit: 0,
    select: { price: true },
    overrideAccess: true,
    req,
  })
  const averagePrice = averagePriceOf(docs)
  const treatment = await req.payload.findByID({
    collection: 'treatments',
    id,
    select: { averagePrice: true },
    depth: 0,
    overrideAccess: true,
    req,
  })
  if ((treatment.averagePrice ?? null) === averagePrice) return

  const parentContext = req.context
  try {
    await req.payload.update({
      collection: 'treatments',
      id,
      data: { averagePrice },
      depth: 0,
      select: { averagePrice: true },
      context: { ...parentContext, skipHooks: true },
      overrideAccess: true,
      req,
    })
  } finally {
    req.context = parentContext
  }
}
