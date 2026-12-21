import type { Clinictreatment } from '@/payload-types'
import { z } from 'zod'

const note = z.string().trim().min(1).max(1000)
const line = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .regex(/^[^\n\r]+$/u)
const entries = z.array(line).max(15)

export const offerDetailsSchema = z.strictObject({
  summary: note.optional(),
  includedServices: entries.optional(),
  processSteps: entries.optional(),
  duration: line.optional(),
  careCoordination: note.optional(),
  aftercare: note.optional(),
  exclusions: note.optional(),
})

export type ClinicOfferDetails = z.infer<typeof offerDetailsSchema>

type StoredDetails = Clinictreatment['offerDetails']

export function readOfferDetails(details: StoredDetails): ClinicOfferDetails | undefined {
  if (!details) return undefined
  const result: ClinicOfferDetails = {}
  for (const key of ['summary', 'duration', 'careCoordination', 'aftercare', 'exclusions'] as const) {
    const value = details[key]?.trim()
    if (value) result[key] = key === 'duration' ? value.replace(/[\r\n]+/gu, ' ') : value
  }
  for (const key of ['includedServices', 'processSteps'] as const) {
    const rows = details[key]?.map(({ text }) => text.trim()).filter(Boolean)
    if (rows?.length) result[key] = rows
  }
  return Object.keys(result).length ? result : undefined
}

export function writeOfferDetails(details: ClinicOfferDetails): StoredDetails {
  return {
    summary: details.summary ?? null,
    includedServices: details.includedServices?.map((text) => ({ text })) ?? [],
    processSteps: details.processSteps?.map((text) => ({ text })) ?? [],
    duration: details.duration ?? null,
    careCoordination: details.careCoordination ?? null,
    aftercare: details.aftercare ?? null,
    exclusions: details.exclusions ?? null,
  }
}
