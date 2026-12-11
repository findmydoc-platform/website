import * as React from 'react'
import { ClinicLocationMap, type ClinicLocationMapPlacementProps } from '@/components/molecules/ClinicLocationMap'
import { getClinicLocationMapCopy } from '@/stories/fixtures/clinicProfileCopy'
import { storyClinicLocationMap } from './assets'

export function ClinicLocationMapFixture({
  status = 'ready',
  zoom = 13,
  minZoom = 12,
  maxZoom = 16,
  viewport,
  onZoom,
  onRetry,
  ...placement
}: Omit<ClinicLocationMapPlacementProps, 'coordinates'> &
  Partial<
    Pick<
      React.ComponentProps<typeof ClinicLocationMap>,
      'status' | 'zoom' | 'minZoom' | 'maxZoom' | 'viewport' | 'onZoom' | 'onRetry'
    >
  >) {
  const [currentZoom, setCurrentZoom] = React.useState(zoom)
  const [currentStatus, setCurrentStatus] = React.useState(status)
  return (
    <ClinicLocationMap
      {...placement}
      copy={getClinicLocationMapCopy('en', placement.clinicName, Boolean(placement.onExpand), currentZoom, maxZoom)}
      attribution={
        <>
          <a href="https://www.openstreetmap.org/copyright" className="underline">
            © OpenStreetMap contributors
          </a>{' '}
          ·{' '}
          <a href="https://creativecommons.org/licenses/by-sa/2.0/" className="underline">
            CC BY-SA 2.0
          </a>
        </>
      }
      viewport={
        viewport ?? (
          <div
            className="absolute inset-0 bg-cover bg-center"
            style={{
              backgroundImage: `url(${storyClinicLocationMap})`,
              transform: `scale(${1.32 ** (currentZoom - minZoom)})`,
            }}
          />
        )
      }
      status={currentStatus}
      zoom={currentZoom}
      minZoom={minZoom}
      maxZoom={maxZoom}
      onZoom={(step) => {
        onZoom?.(step)
        setCurrentZoom((current) => Math.max(minZoom, Math.min(maxZoom, current + step)))
      }}
      onRetry={() => {
        onRetry?.()
        setCurrentStatus('ready')
      }}
    />
  )
}
