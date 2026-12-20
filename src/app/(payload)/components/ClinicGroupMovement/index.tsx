'use client'

import { useMemo, useState, useSyncExternalStore } from 'react'
import { useAuth, useConfig, useDocumentInfo, useForm, useFormModified, useFormProcessing } from '@payloadcms/ui'
import { isObject } from '@/utilities/deepMerge'
import { firstPayloadErrorMessage } from '../firstPayloadErrorMessage'
import { ClinicGroupMovementPanel, type MovementGroup } from './Panel'

export function ClinicGroupMovement() {
  const { id, initialData, data, apiURL } = useDocumentInfo()
  const { user } = useAuth()
  const { config } = useConfig()
  const { setProcessing } = useForm()
  const dirty = useFormModified()
  const processing = useFormProcessing()
  const savedGroup: unknown = (data ?? initialData)?.group
  const sourceGroupId =
    typeof savedGroup === 'number'
      ? savedGroup
      : savedGroup && typeof savedGroup === 'object' && 'id' in savedGroup
        ? Number(savedGroup.id)
        : null
  const allowed = user?.collection === 'platformStaff' && (user.role === 'admin' || user.role === 'support')
  const [moving, setMoving] = useState(false)
  const [error, setError] = useState<string>()
  const api = config.routes.api
  const choices = useMemo(
    () => createGroupChoicesStore(allowed && id && sourceGroupId && apiURL ? api : null),
    [allowed, api, apiURL, id, sourceGroupId],
  )
  const {
    groups,
    loading,
    error: loadError,
  } = useSyncExternalStore(choices.subscribe, choices.getSnapshot, getInitialGroupChoices)

  if (!allowed || !id || !sourceGroupId || !apiURL) return null
  const move = async (toGroupId: number | null) => {
    if (dirty || processing || moving || loading) return
    setMoving(true)
    setProcessing(true)
    setError(undefined)
    try {
      const response = await fetch(`${apiURL}/group-membership`, {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fromGroupId: sourceGroupId, toGroupId }),
      })
      if (!response.ok) {
        const result: unknown = await response.json().catch(() => undefined)
        throw new Error(
          firstPayloadErrorMessage(result) ?? 'The clinic could not be moved. Reload and check its current group.',
        )
      }
      window.location.reload()
    } catch (error) {
      setError(error instanceof Error ? error.message : 'The clinic could not be moved.')
    } finally {
      setMoving(false)
      setProcessing(false)
    }
  }
  return (
    <ClinicGroupMovementPanel
      sourceGroupId={sourceGroupId}
      groups={groups}
      dirty={dirty}
      busy={loading || moving || processing}
      error={error ?? loadError}
      onMove={move}
    />
  )
}

type GroupChoices = { groups: MovementGroup[]; loading: boolean; error?: string }

const initialGroupChoices: GroupChoices = { groups: [], loading: true }
const getInitialGroupChoices = () => initialGroupChoices
const unavailableGroups = 'Group choices are unavailable. Reload this clinic.'

function readMovementGroup(value: unknown): MovementGroup {
  if (!isObject(value)) throw new Error(unavailableGroups)
  const { id, name } = value
  if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0) throw new Error(unavailableGroups)
  if (typeof name !== 'string' || name.length === 0 || name.length > 200) throw new Error(unavailableGroups)
  return { id, name: name.trim() ? name : `Unnamed group (ID ${id})` }
}

async function loadGroupChoices(api: string, signal: AbortSignal) {
  const groups: MovementGroup[] = []
  for (let page = 1; ; page += 1) {
    const response = await fetch(`${api}/clinicGroups?depth=0&limit=100&sort=name,id&page=${page}`, {
      credentials: 'same-origin',
      cache: 'no-store',
      signal,
    })
    if (!response.ok) throw new Error(unavailableGroups)
    const result: unknown = await response.json()
    if (!isObject(result) || !Array.isArray(result.docs) || typeof result.hasNextPage !== 'boolean') {
      throw new Error(unavailableGroups)
    }
    groups.push(...result.docs.map(readMovementGroup))
    if (!result.hasNextPage) return groups
  }
}

function createGroupChoicesStore(api: string | null) {
  let snapshot = initialGroupChoices
  return {
    getSnapshot: () => snapshot,
    subscribe(onChange: () => void) {
      if (!api || !snapshot.loading) return () => {}

      const request = new AbortController()
      const publish = (next: GroupChoices) => {
        if (request.signal.aborted) return
        snapshot = next
        onChange()
      }
      void loadGroupChoices(api, request.signal).then(
        (groups) => publish({ groups, loading: false }),
        () => publish({ groups: [], loading: false, error: unavailableGroups }),
      )

      return () => request.abort()
    },
  }
}
