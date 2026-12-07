import { describe, expect, it } from 'vitest'

import { rehearseSyntheticEditorialRecovery } from '../../../scripts/media-migration/recovery-rehearsal'

describe('synthetic editorial media recovery', () => {
  it('resumes an incomplete copy and keeps a post-cutover image readable on the legacy route', async () => {
    await expect(rehearseSyntheticEditorialRecovery()).resolves.toEqual({
      environment: 'synthetic-local',
      forward: { copiedBeforeInterruption: 1, copiedOnResume: 3, copiedOnReplay: 0 },
      recovered: { copied: 2, copiedOnReplay: 0 },
      readable: { duringCutoverPause: 4, duringRecoveryPause: 6, afterRecovery: 6 },
      pausedUploadsRejected: 2,
    })
  })
})
