import { readFile } from 'node:fs/promises'
import { buildReadOnlyInventorySql, inventoryCatalogSql, parseMediaInventory } from './inventory'
import { planMediaVerification } from './verification'

async function json(path: string): Promise<unknown> {
  return JSON.parse(await readFile(path, 'utf8'))
}

async function main(args: string[]) {
  const [command, first, second] = args
  if (command === 'catalog' && args.length === 1) {
    process.stdout.write(`${inventoryCatalogSql}\n`)
  } else if (command === 'inventory-sql' && first && args.length === 2) {
    process.stdout.write(`${buildReadOnlyInventorySql(process.env.MEDIA_INVENTORY_BUCKET ?? '', await json(first))}\n`)
  } else if (command === 'dry-run' && first && second && args.length === 3) {
    const inventory = parseMediaInventory(await json(first))
    const evidence = await json(second)
    if (!evidence || typeof evidence !== 'object' || Array.isArray(evidence))
      throw new Error('invalid-preview-evidence')
    process.stdout.write(`${JSON.stringify(planMediaVerification(inventory, evidence), null, 2)}\n`)
  } else {
    throw new Error('invalid-media-migration-command')
  }
}

main(process.argv.slice(2)).catch(() => {
  process.stderr.write(
    'Media migration command failed. Expected catalog, inventory-sql <catalog.json>, or dry-run <inventory.json> <preview-evidence.json>.\n',
  )
  process.exitCode = 1
})
