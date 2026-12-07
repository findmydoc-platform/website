import { constants } from 'node:fs'
import { copyFile, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'

import { editorialFileDigest } from '../media-editorial-reconciliation'

type Storage = 'legacy' | 'candidate'
type Artifact = { name: string; sha256: string }
type Route = { storage: Storage; writesPaused: boolean; artifacts: Artifact[] }
const simulatedInterruption = Symbol('synthetic-interruption')

function objectPath(workspace: string, storage: Storage, artifact: Artifact) {
  return join(workspace, storage, artifact.name)
}

function missing(error: unknown) {
  return (error as NodeJS.ErrnoException).code === 'ENOENT'
}

async function readRoute(workspace: string): Promise<Route> {
  return JSON.parse(await readFile(join(workspace, 'route.json'), 'utf8')) as Route
}

async function saveRoute(workspace: string, route: Route) {
  const pending = join(workspace, 'route.next.json')
  await writeFile(pending, JSON.stringify(route), { flag: 'wx', mode: 0o600 })
  await rename(pending, join(workspace, 'route.json'))
}

async function upload(workspace: string, name: string, background: string) {
  const route = await readRoute(workspace)
  if (route.writesPaused) return false

  const artifacts: Artifact[] = []
  for (const [variant, width] of [
    ['original', 128],
    ['thumbnail', 32],
  ] as const) {
    const bytes = await sharp({ create: { width, height: width, channels: 3, background } })
      .png()
      .toBuffer()
    const artifact = { name: `${name}-${variant}.png`, sha256: editorialFileDigest(bytes) }
    await writeFile(objectPath(workspace, route.storage, artifact), bytes, { flag: 'wx', mode: 0o600 })
    artifacts.push(artifact)
  }

  await saveRoute(workspace, { ...route, artifacts: [...route.artifacts, ...artifacts] })
  return true
}

async function matchesObject(path: string, artifact: Artifact) {
  const bytes = await readFile(path).catch((error: unknown) => {
    if (missing(error)) return undefined
    throw error
  })
  if (!bytes) return false
  if (editorialFileDigest(bytes) !== artifact.sha256) throw new Error('rehearsal-artifact-bytes-changed')
  return true
}

// Resume from durable objects, including a copy that succeeded before its result was recorded.
async function reconcile(workspace: string, destination: Storage, maxCopies: number, interruptAfterCopy = false) {
  const route = await readRoute(workspace)
  let copied = 0

  for (const artifact of route.artifacts) {
    const sourcePath = objectPath(workspace, route.storage, artifact)
    const destinationPath = objectPath(workspace, destination, artifact)
    if (!(await matchesObject(sourcePath, artifact))) throw new Error('rehearsal-source-object-missing')
    if (await matchesObject(destinationPath, artifact)) continue
    if (copied === maxCopies) break

    await copyFile(sourcePath, destinationPath, constants.COPYFILE_EXCL)
    if (interruptAfterCopy) throw simulatedInterruption
    if (!(await matchesObject(destinationPath, artifact))) throw new Error('rehearsal-destination-object-missing')
    copied++
  }
  return copied
}

async function verifyReads(workspace: string, storage?: Storage) {
  const route = await readRoute(workspace)
  for (const artifact of route.artifacts) {
    if (!(await matchesObject(objectPath(workspace, storage ?? route.storage, artifact), artifact))) {
      throw new Error('rehearsal-published-object-missing')
    }
  }
  return route.artifacts.length
}

async function pauseAndCheck(workspace: string) {
  const route = await readRoute(workspace)
  await saveRoute(workspace, { ...route, writesPaused: true })
  if (await upload(workspace, 'rejected-while-paused', '#a01515')) {
    throw new Error('rehearsal-pause-accepted-upload')
  }
}

async function switchStorage(workspace: string, storage: Storage) {
  await verifyReads(workspace, storage)
  const route = await readRoute(workspace)
  if (!route.writesPaused) throw new Error('rehearsal-switch-with-active-writes')
  await saveRoute(workspace, { ...route, storage, writesPaused: false })
}

/** An isolated, filesystem-backed rehearsal. It accepts no environment credentials, paths, or real media. */
export async function rehearseSyntheticEditorialRecovery() {
  const workspace = await mkdtemp(join(tmpdir(), 'findmydoc-synthetic-media-recovery-'))
  try {
    await Promise.all(['legacy', 'candidate'].map((storage) => mkdir(join(workspace, storage), { mode: 0o700 })))
    await saveRoute(workspace, { storage: 'legacy', writesPaused: false, artifacts: [] })
    await upload(workspace, 'previously-published', '#742ba0')
    await upload(workspace, 'accepted-before-cutover', '#2343c0')

    await pauseAndCheck(workspace)
    const copiedBeforeInterruption = await reconcile(workspace, 'candidate', 1, true).then(
      () => {
        throw new Error('rehearsal-interruption-not-reached')
      },
      (error: unknown) => {
        if (error !== simulatedInterruption) throw error
        return 1
      },
    )
    const duringCutoverPause = await verifyReads(workspace)
    const copiedOnResume = await reconcile(workspace, 'candidate', 4)
    const forwardReplay = await reconcile(workspace, 'candidate', 4)
    await switchStorage(workspace, 'candidate')
    await verifyReads(workspace)

    if (!(await upload(workspace, 'accepted-after-cutover', '#22863a'))) {
      throw new Error('rehearsal-post-cutover-upload-rejected')
    }
    await pauseAndCheck(workspace)
    const duringRecoveryPause = await verifyReads(workspace)
    const copied = await reconcile(workspace, 'legacy', 2)
    const recoveryReplay = await reconcile(workspace, 'legacy', 2)
    await switchStorage(workspace, 'legacy')
    const afterRecovery = await verifyReads(workspace)

    return {
      environment: 'synthetic-local',
      forward: { copiedBeforeInterruption, copiedOnResume, copiedOnReplay: forwardReplay },
      recovered: { copied, copiedOnReplay: recoveryReplay },
      readable: { duringCutoverPause, duringRecoveryPause, afterRecovery },
      pausedUploadsRejected: 2,
    } as const
  } finally {
    await rm(workspace, { recursive: true, force: true })
  }
}

if (import.meta.main) {
  try {
    process.stdout.write(`${JSON.stringify(await rehearseSyntheticEditorialRecovery(), null, 2)}\n`)
  } catch {
    process.stderr.write('Synthetic editorial recovery rehearsal failed.\n')
    process.exitCode = 1
  }
}
