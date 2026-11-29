import { getPayload } from 'payload'
import config from '../src/payload.config'
import { deriveDatabaseConfig } from './test-database-harness.mjs'

async function withdrawEnglishHome() {
  if (
    process.env.E2E_FULL_HOME_SCENARIO !== 'german-only' ||
    process.env.DEPLOYMENT_ENVIRONMENT !== 'test' ||
    !process.env.DATABASE_URI
  ) {
    throw new Error('The Full home withdrawal fixture requires an isolated local test database.')
  }
  deriveDatabaseConfig(process.env.DATABASE_URI)
  const payload = await getPayload({ config })

  try {
    const { docs } = await payload.find({
      collection: 'pages',
      locale: 'en',
      fallbackLocale: false,
      depth: 0,
      limit: 1,
      where: { slug: { equals: 'home' }, _status: { equals: 'published' } },
    })
    const page = docs[0]
    if (!page) throw new Error('Expected the baseline to publish the English Full home')

    await payload.update({
      collection: 'pages',
      id: page.id,
      locale: 'en',
      fallbackLocale: false,
      data: { _status: 'draft' },
      context: { disableRevalidate: true },
    })
  } finally {
    await payload.destroy()
  }
}

void withdrawEnglishHome().then(
  () => process.exit(0),
  (error: unknown) => {
    console.error(error)
    process.exit(1)
  },
)
