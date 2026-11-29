'use client'

import { useState } from 'react'

import { ClinicLocationMap, type ClinicLocationMapPlacementProps } from '@/components/molecules/ClinicLocationMap'
import { getClinicProfileTranslator } from '@/features/clinicDetail/overviewCopy'
import { useClinicProfileLocale } from '@/components/organisms/ClinicProfile/clinicProfileLocale'
import { buildOpenStreetMapEmbedHref } from '@/utilities/openStreetMap'

const INITIAL_ZOOM = 15
const MIN_ZOOM = 6
const MAX_ZOOM = 17

export function ClinicProfileOpenStreetMap({ coordinates, ...placement }: ClinicLocationMapPlacementProps) {
  const t = getClinicProfileTranslator(useClinicProfileLocale())
  const [zoom, setZoom] = useState(INITIAL_ZOOM)
  const [failedSrc, setFailedSrc] = useState<string>()
  const [attempt, setAttempt] = useState(0)
  const src = buildOpenStreetMapEmbedHref({ coordinates }, 0.015 * 2 ** (INITIAL_ZOOM - zoom))

  return (
    <ClinicLocationMap
      {...placement}
      viewport={
        src ? (
          <iframe
            key={attempt}
            src={src}
            title={t(placement.onExpand ? 'location.preview' : 'location.interactive', {
              clinic: placement.clinicName,
            })}
            onError={() => setFailedSrc(src)}
            tabIndex={-1}
            loading="lazy"
            referrerPolicy="no-referrer-when-downgrade"
            className="h-full w-full border-0"
          />
        ) : null
      }
      status={src && failedSrc !== src ? 'ready' : 'error'}
      attribution={
        <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">
          {t('location.attribution')}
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
