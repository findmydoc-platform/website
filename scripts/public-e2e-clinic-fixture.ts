import payload, { createLocalReq } from 'payload'
import { withPreparationStorage } from '../src/features/inquiryPreparations/context'

import type { Clinic } from '../src/payload-types'
import { fallbackMedicalSpecialtyIconKey } from '../src/utilities/medicalSpecialties/iconKeys'
import { canonicalizeDescriptionText } from '../src/features/clinicDashboard/profile/richText'
import { resolveServerRuntimeEnvironment } from '../src/features/runtimePolicy'
import { createTinyPngFile } from '../tests/fixtures/mediaFile'
import { cleanupTestEntities } from '../tests/fixtures/cleanupTestEntities'
import { createClinicPair } from '../tests/fixtures/clinicPair'
import { prepareClinicGalleryAndHours } from '../tests/fixtures/createPublicClinicFixture'
import { createClinicFixture } from '../tests/fixtures/createClinicFixture'
import { deriveDatabaseConfig } from './test-database-harness.mjs'

type OverviewFixture = 'complete' | 'sparse' | 'unpublished' | 'shortlist'

function parseArgs(argv: string[]) {
  const [command, ...rest] = argv

  if (command !== 'create' && command !== 'cleanup' && command !== 'read-inquiry') {
    throw new Error('Expected command to be "create", "cleanup", or "read-inquiry".')
  }

  let prefix = ''
  let email = ''
  let overview: OverviewFixture | undefined

  for (let index = 0; index < rest.length; index += 1) {
    const arg = rest[index]

    if (arg === '--prefix') {
      prefix = rest[index + 1] ?? ''
      index += 1
      continue
    }

    if (arg?.startsWith('--prefix=')) {
      prefix = arg.slice('--prefix='.length)
      continue
    }

    if (arg === '--overview') {
      const variant = rest[index + 1]
      if (variant !== 'complete' && variant !== 'sparse' && variant !== 'unpublished' && variant !== 'shortlist') {
        throw new Error('Expected --overview to be complete, sparse, unpublished, or shortlist.')
      }
      overview = variant
      index += 1
      continue
    }

    if (arg === '--email') {
      email = rest[index + 1] ?? ''
      index += 1
      continue
    }

    if (arg?.startsWith('--email=')) {
      email = arg.slice('--email='.length)
      continue
    }

    throw new Error(`Unknown argument: ${arg}`)
  }

  if (
    !/^e2e-clinic-(?:(?:map|listing)-\d{13}|overview-\d{13}(?:-(?:complete|sparse|unpublished|shortlist))?)$/.test(
      prefix,
    )
  ) {
    throw new Error('Expected an isolated clinic E2E fixture prefix.')
  }

  return {
    command,
    email,
    overview,
    prefix,
  }
}

function extractRelationId(value: unknown): number | string | null {
  if (typeof value === 'number' || typeof value === 'string') return value

  if (value && typeof value === 'object' && 'id' in value) {
    return extractRelationId((value as { id?: unknown }).id)
  }

  return null
}

async function ensureCountryId(prefix: string) {
  const countries = await payload.find({
    collection: 'countries',
    limit: 1,
    overrideAccess: true,
    depth: 0,
  })

  const existingCountry = countries.docs[0]
  if (existingCountry) {
    return existingCountry.id
  }

  const country = await payload.create({
    collection: 'countries',
    data: {
      name: `${prefix}-country`,
      isoCode: 'TR',
      language: 'turkish',
      currency: 'TRY',
    },
    overrideAccess: true,
    depth: 0,
  })

  return country.id
}

async function createFixture(prefix: string, overview?: OverviewFixture) {
  const countryId = await ensureCountryId(prefix)

  const city = await payload.create({
    collection: 'cities',
    data: {
      name: `${prefix}-${overview === 'sparse' ? 'Schmedeswurtherwesterdeich' : 'city'}`,
      airportcode: 'E2E',
      coordinates: [13.405, 52.52],
      country: countryId,
    },
    overrideAccess: true,
    depth: 0,
  })

  const { clinic, doctor } = await createClinicFixture(payload, city.id, {
    slugPrefix: prefix,
  })

  if (overview !== 'unpublished' && overview !== 'complete') {
    await prepareClinicGalleryAndHours(payload, clinic.id)
    if (overview !== 'shortlist') {
      const specialty = await payload.create({
        collection: 'medical-specialties',
        data: { name: `${prefix}-specialty`, iconKey: fallbackMedicalSpecialtyIconKey },
      })
      const treatment = await payload.create({
        collection: 'treatments',
        data: {
          name: `${prefix}-treatment`,
          description: canonicalizeDescriptionText('Synthetic consultation') as NonNullable<Clinic['description']>,
          medicalSpecialty: specialty.id,
        },
      })
      await createClinicPair(payload, {
        clinicId: clinic.id,
        doctorId: doctor.id,
        treatmentId: treatment.id,
        price: prefix.startsWith('e2e-clinic-listing-') ? 1500 : undefined,
        active: 'both',
      })
    }
  }

  if (overview === 'shortlist') await createShortlistOffers(prefix, clinic.id, doctor.id)

  if (overview === 'complete') {
    const editorialOptions = { overrideAccess: true, context: { disableRevalidate: true } } as const
    const lexical = (text: string) => canonicalizeDescriptionText(text) as NonNullable<Clinic['description']>
    const specialty = await payload.create({
      collection: 'medical-specialties',
      data: { name: `${prefix}-specialty`, iconKey: fallbackMedicalSpecialtyIconKey },
      ...editorialOptions,
    })
    const treatment = await payload.create({
      collection: 'treatments',
      data: {
        name: `${prefix}-treatment`,
        description: lexical('Fixture treatment description'),
        medicalSpecialty: specialty.id,
      },
      ...editorialOptions,
    })
    const primaryOffer = await payload.create({
      collection: 'clinictreatments',
      data: {
        clinic: clinic.id,
        treatment: treatment.id,
        active: false,
        price: 1234.56,
        offerDetails: {
          summary: 'Our two-visit assessment',
          includedServices: [{ text: 'Initial consultation' }, { text: 'Written plan' }],
          processSteps: [{ text: 'Send your reports' }, { text: 'Meet the specialist' }],
          duration: 'Two appointments over three days',
          careCoordination: 'An English-speaking coordinator',
          aftercare: 'Follow-up call after one week',
          exclusions: 'Travel and accommodation',
        },
      },
      ...editorialOptions,
    })
    await payload.create({
      collection: 'doctorspecialties',
      data: { doctor: doctor.id, medicalSpecialty: specialty.id, specializationLevel: 'expert' },
      ...editorialOptions,
    })
    const portrait = await payload.create({
      collection: 'doctorMedia',
      file: createTinyPngFile(`${prefix}-portrait.png`),
      data: { doctor: doctor.id, clinic: clinic.id, alt: 'Fixture original portrait', storagePath: '' },
      ...editorialOptions,
    })
    await payload.update({
      collection: 'doctors',
      id: doctor.id,
      data: {
        firstName: 'Ada',
        lastName: 'Example',
        title: 'dr',
        qualifications: ['E2E Medical Board Certificate'],
        experienceYears: 12,
        languages: ['english', 'german'],
        profileImage: portrait.id,
      },
      ...editorialOptions,
    })
    const image = await payload.create({
      collection: 'clinicMedia',
      file: createTinyPngFile(`${prefix}-gallery.png`),
      data: { clinic: clinic.id, alt: 'Profile test original image', status: 'published', storagePath: '' },
      overrideAccess: true,
      context: { disableRevalidate: true },
    })
    for (const locale of ['de', 'en'] as const) {
      await payload.update({
        collection: 'medical-specialties',
        id: specialty.id,
        locale,
        data: { displayName: locale === 'de' ? 'Testfachgebiet Zahnmedizin' : 'Dental Care Test Specialty' },
        ...editorialOptions,
      })
      await payload.update({
        collection: 'treatments',
        id: treatment.id,
        locale,
        data: { displayName: locale === 'de' ? 'Testbehandlung Zahnaufhellung' : 'Teeth Whitening Test Treatment' },
        ...editorialOptions,
      })
      await payload.update({
        collection: 'doctors',
        id: doctor.id,
        locale,
        data: {
          localizedBiography:
            locale === 'de' ? 'Profiltest Ärztin für Zahnmedizin.' : 'Dental specialist for the profile test.',
        },
        ...editorialOptions,
      })
      await payload.update({
        collection: 'doctorMedia',
        id: portrait.id,
        locale,
        data: { localizedAlt: locale === 'de' ? 'Profiltest Ärztin im Flur' : 'Profile test doctor in the hallway' },
        ...editorialOptions,
      })
      await payload.update({
        collection: 'cities',
        id: city.id,
        locale,
        data: { displayName: locale === 'de' ? 'Profilteststadt' : 'Profile Test City' },
        overrideAccess: true,
        context: { disableRevalidate: true },
      })
      await payload.update({
        collection: 'clinicMedia',
        id: image.id,
        locale,
        data: {
          localizedAlt: locale === 'de' ? 'Eingang zur Profiltestklinik' : 'Entrance to the profile test clinic',
          localizedCaption: lexical(locale === 'de' ? 'Profiltest Bildtitel' : 'Profile test caption'),
        },
        overrideAccess: true,
        context: { disableRevalidate: true },
      })
      await payload.update({
        collection: 'clinics',
        id: clinic.id,
        locale,
        data: {
          supportedLanguages: ['english'],
          visitInformation: {
            arrival: {
              airportTravelMinutes: 35,
              airportTransfer: true,
              directions: 'Use exit B',
              transferConditions: 'Book one day ahead',
            },
            internationalCare: {
              coordinationLanguages: ['arabic'],
              writtenPlanLanguages: ['spanish'],
              interpretationAvailable: true,
              interpretationLanguages: ['french'],
              supportNotes: 'Ask at reception',
            },
            facilities: {
              attributes: ['wifi', 'privateRooms', 'companions'],
              accessibility: ['stepFreeEntrance', 'lift', 'accessibleToilet'],
              inpatientBeds: 36,
            },
          },
          localizedDescription: lexical(
            locale === 'de' ? 'Profiltest Klinikbeschreibung' : 'Profile test clinic description',
          ),
        },
        overrideAccess: true,
        context: { disableRevalidate: true },
      })
    }
    await prepareClinicGalleryAndHours(payload, clinic.id, image.id)
    await createTreatmentAssignmentFixtures(prefix, clinic.id, doctor.id, primaryOffer.id, specialty.id)
  }

  const updatedClinic = await payload.update({
    collection: 'clinics',
    id: clinic.id,
    data: {
      status: overview === 'unpublished' ? 'pending' : 'approved',
      ...(overview ? { description: null } : {}),
      ...(overview !== 'sparse' ? { coordinates: [13.405, 52.52] } : {}),
    },
    overrideAccess: true,
    depth: 0,
  })

  process.stdout.write(
    `${JSON.stringify({ id: updatedClinic.id, slug: updatedClinic.slug, status: updatedClinic.status })}\n`,
  )
}

async function createShortlistOffers(prefix: string, clinic: number, doctor: number) {
  const options = { overrideAccess: true, depth: 0, context: { disableRevalidate: true } } as const
  const specialties = [
    [
      'Orthodontics',
      'Zahnmedizin',
      [
        ['Aligner consultation', 'Alignerberatung'],
        ['Braces adjustment', 'Bisskorrektur'],
      ],
    ],
    ['Prosthodontics', 'Zahnmedizin', [['Crown fitting', 'Computergestützte Kronenanpassung']]],
    ['Eye care', 'Augenheilkunde', [['Eye examination', 'Erweiterte Augenuntersuchung']]],
    ['Dermatology', 'Dermatologie', [['Skin assessment', 'Hautkrebsvorsorge']]],
  ] as const
  for (const [english, german, offers] of specialties) {
    const specialty = await payload.create({
      collection: 'medical-specialties',
      locale: 'en',
      data: { name: `${prefix}-${english}`, displayName: english, iconKey: fallbackMedicalSpecialtyIconKey },
      ...options,
    })
    await payload.update({
      collection: 'medical-specialties',
      id: specialty.id,
      locale: 'de',
      data: { displayName: german },
      ...options,
    })
    for (const [name, translation] of offers) {
      const treatment = await payload.create({
        collection: 'treatments',
        locale: 'en',
        data: {
          name: `${prefix}-${name}`,
          displayName: name,
          description: canonicalizeDescriptionText('Fixture treatment description') as NonNullable<
            Clinic['description']
          >,
          medicalSpecialty: specialty.id,
        },
        ...options,
      })
      await payload.update({
        collection: 'treatments',
        id: treatment.id,
        locale: 'de',
        data: { displayName: translation },
        ...options,
      })
      await createClinicPair(payload, {
        clinicId: clinic,
        doctorId: doctor,
        treatmentId: treatment.id,
        price: 250,
        active: 'both',
      })
    }
  }
}

async function createTreatmentAssignmentFixtures(
  prefix: string,
  clinicId: number,
  doctorId: number,
  offerId: number,
  specialtyId: number,
) {
  const options = { overrideAccess: true, depth: 0, context: { disableRevalidate: true } } as const
  const createDoctor = (firstName: string) =>
    payload.create({
      collection: 'doctors',
      data: {
        firstName,
        lastName: 'Example',
        fullName: `${firstName} Example`,
        gender: 'female',
        clinic: clinicId,
        slug: `${prefix}-doctor-${firstName.toLowerCase()}`,
        active: false,
        languages: ['english'],
        qualifications: ['E2E Medical Board Certificate'],
      },
      ...options,
    })
  const robin = await createDoctor('Robin')
  const morgan = await createDoctor('Morgan')
  const jamie = await createDoctor('Jamie')

  const createTreatment = async (label: string) => {
    const treatment = await payload.create({
      collection: 'treatments',
      data: {
        name: `${prefix}-${label.toLowerCase()}`,
        description: canonicalizeDescriptionText('Fixture treatment description') as NonNullable<Clinic['description']>,
        medicalSpecialty: specialtyId,
      },
      ...options,
    })
    for (const locale of ['de', 'en'] as const) {
      await payload.update({
        collection: 'treatments',
        id: treatment.id,
        locale,
        data: { displayName: label },
        ...options,
      })
    }
    return treatment.id
  }
  await createClinicPair(payload, { clinicId, doctorId, offerId, active: 'both' })
  await createClinicPair(payload, { clinicId, doctorId: robin.id, offerId, active: 'doctor' })
  await createClinicPair(payload, {
    clinicId,
    doctorId: robin.id,
    treatmentId: await createTreatment('Fixture checkup'),
    price: 0,
    active: 'offer',
  })
  await createClinicPair(payload, {
    clinicId,
    doctorId: jamie.id,
    treatmentId: await createTreatment('Fixture consultation'),
    active: 'offer',
  })
  const inactive = await createClinicPair(payload, {
    clinicId,
    doctorId: morgan.id,
    treatmentId: await createTreatment('Fixture inactive treatment'),
    active: 'doctor',
  })
  await createClinicPair(payload, { clinicId, doctorId: jamie.id, offerId })
  await createClinicPair(payload, { clinicId, doctorId, offerId: inactive.offer.id })
}

async function cleanupFixture(prefix: string) {
  const fixtures = await payload.find({
    collection: 'clinics',
    where: { slug: { equals: `${prefix}-clinic` } },
    select: { slug: true },
    depth: 0,
    limit: 1,
    overrideAccess: true,
  })
  const fixture = fixtures.docs[0]
  if (fixture) {
    const req = await createLocalReq({}, payload)
    await withPreparationStorage(req, async () => {
      const removed = await payload.delete({
        collection: 'inquiryPreparations',
        where: { clinic: { equals: fixture.id } },
        req,
        overrideAccess: true,
        depth: 0,
      })
      if (removed.errors.length) throw new Error('Could not remove the clinic fixture preparations.')
    })
  }
  await cleanupTestEntities(payload, 'patientClinicInquiries', prefix)
  await cleanupTestEntities(payload, 'clinictreatments', prefix)
  const doctors = await payload.find({
    collection: 'doctors',
    depth: 0,
    overrideAccess: true,
    where: { slug: { like: `${prefix}%` } },
    pagination: false,
  })
  for (const doctor of doctors.docs) {
    await payload.delete({
      collection: 'doctorspecialties',
      where: { doctor: { equals: doctor.id } },
      overrideAccess: true,
    })
    if (!doctor.profileImage) continue
    const imageId = extractRelationId(doctor.profileImage)
    await payload.update({
      collection: 'doctors',
      id: doctor.id,
      data: { profileImage: null },
      overrideAccess: true,
    })
    if (imageId !== null) await payload.delete({ collection: 'doctorMedia', id: imageId, overrideAccess: true })
  }
  await cleanupTestEntities(payload, 'doctors', prefix)
  await cleanupTestEntities(payload, 'treatments', prefix)
  await payload.delete({
    collection: 'medical-specialties',
    where: { name: { like: `${prefix}%` } },
    overrideAccess: true,
  })
  await cleanupTestEntities(payload, 'clinics', prefix)
  await cleanupTestEntities(payload, 'cities', prefix)
  await cleanupTestEntities(payload, 'countries', prefix)
}

async function readInquiry(prefix: string, email: string) {
  if (!email) {
    throw new Error('Missing required --email argument for read-inquiry.')
  }

  const clinics = await payload.find({
    collection: 'clinics',
    where: { slug: { like: `${prefix}%` } },
    limit: 100,
    overrideAccess: true,
    depth: 0,
  })

  const clinicIds = clinics.docs.map((doc) => doc.id)
  if (!clinicIds.length) {
    process.stdout.write(`${JSON.stringify({ found: false })}\n`)
    return
  }

  const inquiries = await payload.find({
    collection: 'patientClinicInquiries',
    where: {
      and: [{ clinic: { in: clinicIds } }, { email: { equals: email.toLowerCase() } }],
    },
    sort: '-createdAt',
    limit: 100,
    overrideAccess: true,
    depth: 0,
  })

  const allClinicInquiries = await payload.find({
    collection: 'patientClinicInquiries',
    where: { clinic: { in: clinicIds } },
    limit: 100,
    overrideAccess: true,
    depth: 0,
  })

  const inquiry = inquiries.docs[0]
  process.stdout.write(
    `${JSON.stringify({
      found: Boolean(inquiry),
      id: inquiry?.id,
      clinic: extractRelationId(inquiry?.clinic),
      doctor: extractRelationId(inquiry?.doctor),
      treatment: extractRelationId(inquiry?.treatment),
      status: inquiry?.status,
      email: inquiry?.email,
      createdAt: inquiry?.createdAt,
      count: inquiries.docs.length,
      totalClinicCount: allClinicInquiries.docs.length,
    })}\n`,
  )
}

async function main() {
  const { command, email, overview, prefix } = parseArgs(process.argv.slice(2))
  const { DATABASE_URI, DEPLOYMENT_ENVIRONMENT, TEST_DB_ALLOW_REMOTE } = process.env
  if (DEPLOYMENT_ENVIRONMENT !== 'test' || resolveServerRuntimeEnvironment() !== 'test' || !DATABASE_URI) {
    throw new Error('Clinic fixtures require a test environment and an explicit test database.')
  }
  const { connectionString } = deriveDatabaseConfig(DATABASE_URI, { allowRemote: TEST_DB_ALLOW_REMOTE === '1' })
  const { searchParams } = new URL(connectionString)
  for (const key of ['database', 'dbname', 'host', 'hostaddr', 'port', 'service']) {
    if (searchParams.has(key)) {
      throw new Error('Clinic fixtures require the database target in the connection URL, without overrides.')
    }
  }

  const { default: config } = await import('../src/payload.config')
  await payload.init({ config })

  if (command === 'create') {
    await createFixture(prefix, overview)
    return
  }

  if (command === 'read-inquiry') {
    await readInquiry(prefix, email)
    return
  }

  await cleanupFixture(prefix)
}

void (async () => {
  try {
    await main()
    await payload.destroy().catch(() => undefined)
    process.exit(0)
  } catch (error) {
    console.error(error)
    await payload.destroy().catch(() => undefined)
    process.exit(1)
  }
})()
