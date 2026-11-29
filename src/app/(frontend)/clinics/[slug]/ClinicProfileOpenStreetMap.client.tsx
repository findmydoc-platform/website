'use client'

import { useState } from 'react'

import { ClinicLocationMap, type ClinicLocationMapPlacementProps } from '@/components/molecules/ClinicLocationMap'
import { getClinicLocationMapCopy } from '@/features/clinicDetail/profileCopy'
import { useClinicProfileCopy } from '@/components/organisms/ClinicProfile/clinicProfileCopy'
import { buildOpenStreetMapEmbedHref } from '@/utilities/openStreetMap'

const INITIAL_ZOOM = 15
const MIN_ZOOM = 6
const MAX_ZOOM = 17

export function ClinicProfileOpenStreetMap({ coordinates, ...placement }: ClinicLocationMapPlacementProps) {
  const { locale, location } = useClinicProfileCopy()
  const [zoom, setZoom] = useState(INITIAL_ZOOM)
  const [failedSrc, setFailedSrc] = useState<string>()
  const [attempt, setAttempt] = useState(0)
  const src = buildOpenStreetMapEmbedHref({ coordinates }, 0.015 * 2 ** (INITIAL_ZOOM - zoom))

  return (
    <ClinicLocationMap
      {...placement}
      copy={getClinicLocationMapCopy(locale, placement.clinicName, Boolean(placement.onExpand), zoom, MAX_ZOOM)}
      viewport={
        src ? (
          <iframe
            key={attempt}
            src={src}
            title={
              placement.onExpand ? location.preview(placement.clinicName) : location.interactive(placement.clinicName)
            }
            onError={() => setFailedSrc(src)}
            tabIndex={-1}
            loading="lazy"
            referrerPolicy="no-referrer-when-downgrade"
            className="h-full w-full border-0"
          />
        ) : null
      }
      showCenterMarker={Boolean(placement.onExpand)}
      status={src && failedSrc !== src ? 'ready' : 'error'}
      attribution={
        <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">
          {location.attribution}
        </a>
      }
      zoom={zoom}
      minZoom={MIN_ZOOM}
      maxZoom={MAX_ZOOM}
      onZoom={(step) => setZoom((current) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, current + step)))}
      onRetry={() => {
        setFailedSrc(undefined)
        setAttempt((current) => current + 1)
      }}
    />
  )
}
