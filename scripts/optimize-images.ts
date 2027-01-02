import { createUsageText, runOptimizeImagesCli } from './optimize-images-lib'

async function main() {
  if (process.argv.includes('--help')) {
    console.log(createUsageText())
    return
  }

  await runOptimizeImagesCli(process.argv.slice(2))
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : 'Unknown error'
  console.error(message)
  console.error('')
  console.error(createUsageText())
  process.exit(1)
})
