import * as React from 'react'
import Image from 'next/image'
import { Expand, MapPin, X } from 'lucide-react'

import { Heading } from '@/components/atoms/Heading'
import { Button } from '@/components/atoms/button'
import { Card, CardContent } from '@/components/atoms/card'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/atoms/dialog'
import {
  buildOpenStreetMapDirectionsHref,
  buildOpenStreetMapEmbedHref,
  buildOpenStreetMapViewHref,
} from '@/utilities/openStreetMap'
import { cn } from '@/utilities/ui'
import { getClinicProfileTranslator } from '@/features/clinicDetail/overviewCopy'
import type { UiCopyLocale } from '@/i18n/requestLocale'

const clinicLocationPlaceholderMapSrc = '/images/clinic-detail/clinic-location-placeholder-map.webp'

type ClinicLocation = {
  fullAddress?: string
  coordinates?: { lat: number; lng: number }
}

type ClinicLocationSectionProps = {
  clinicName: string
  locale?: UiCopyLocale
  location: ClinicLocation
  mapHref?: string
  mapEmbedHref?: string
  isOpenStreetMapAllowed?: boolean
  onContactClick?: (origin: 'location_card' | 'map_overlay') => void
}

function PreviewMapInteractionGuard() {
  return (
    <div
      className="pointer-events-none absolute inset-0"
      aria-hidden="true"
      data-testid="map-preview-interaction-guard"
    >
      <div
        className="pointer-events-auto absolute top-0 right-[72px] left-0 h-[120px] touch-pan-y"
        data-testid="map-preview-interaction-guard-top"
      />
      <div
        className="pointer-events-auto absolute top-[120px] right-0 bottom-0 left-0 touch-pan-y"
        data-testid="map-preview-interaction-guard-body"
      />
    </div>
  )
}

function ClinicLocationPlaceholder({ message }: { message: string }) {
  return (
    <div className="relative flex h-full items-center justify-center overflow-hidden bg-background">
      <Image
        alt=""
        aria-hidden="true"
        data-testid="clinic-location-placeholder-map"
        fill
        loading="eager"
        sizes="100vw"
        src={clinicLocationPlaceholderMapSrc}
        className="object-cover object-center"
      />
      <div className="pointer-events-none absolute inset-0 bg-background/10" aria-hidden="true" />
      <div className="relative mx-4 max-w-md rounded-full border border-primary/15 bg-background/92 px-4 py-3 text-center text-sm text-secondary shadow-brand-soft backdrop-blur-sm">
        {message}
      </div>
    </div>
  )
}

export function ClinicLocationSection({
  clinicName,
  locale = 'en',
  location,
  mapHref,
  mapEmbedHref,
  isOpenStreetMapAllowed = true,
  onContactClick,
}: ClinicLocationSectionProps) {
  const [isMapOverlayOpen, setIsMapOverlayOpen] = React.useState(false)
  const expandMapButtonRef = React.useRef<HTMLButtonElement | null>(null)
  const wasMapOverlayOpen = React.useRef(false)
  const shouldSkipMapOverlayFocusRestore = React.useRef(false)
  const t = getClinicProfileTranslator(locale)
  const overlayAddressText = location.fullAddress ?? t('location.noAddress')
  const openStreetMapViewHref = React.useMemo(
    () => (isOpenStreetMapAllowed ? (mapHref ?? buildOpenStreetMapViewHref(location)) : undefined),
    [isOpenStreetMapAllowed, location, mapHref],
  )
  const openStreetMapEmbedHref = React.useMemo(
    () => (isOpenStreetMapAllowed ? mapEmbedHref?.trim() || buildOpenStreetMapEmbedHref(location) : undefined),
    [isOpenStreetMapAllowed, location, mapEmbedHref],
  )
  const openStreetMapDirectionsHref = React.useMemo(
    () => (isOpenStreetMapAllowed ? buildOpenStreetMapDirectionsHref(location) : undefined),
    [isOpenStreetMapAllowed, location],
  )

  const renderMapFrame = React.useCallback(
    (interactive: boolean, embedHref?: string) => {
      if (!isOpenStreetMapAllowed) {
        return <ClinicLocationPlaceholder message={t('location.consent')} />
      }

      if (embedHref) {
        const iframeTitle = t(interactive ? 'location.interactive' : 'location.preview', { clinic: clinicName })

        return (
          <>
            <iframe
              title={iframeTitle}
              src={embedHref}
              className={cn(
                'h-full w-full border-0 contrast-90 saturate-75 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary',
                interactive ? 'touch-pan-x touch-pan-y' : 'select-none',
              )}
              loading="lazy"
              referrerPolicy="no-referrer-when-downgrade"
              tabIndex={interactive ? -1 : 0}
            />
            {interactive ? null : <PreviewMapInteractionGuard />}
            <div
              className="pointer-events-none absolute inset-0 bg-linear-to-b from-primary/7 via-transparent to-primary/10 mix-blend-multiply"
              aria-hidden="true"
            />
          </>
        )
      }

      return (
        <div className="flex h-full items-center justify-center bg-linear-to-br from-primary/12 via-background to-primary/20">
          <div className="inline-flex items-center gap-2 rounded-full bg-background/90 px-4 py-2 text-sm font-medium text-secondary">
            <MapPin className="size-4 text-primary" aria-hidden="true" />
            {t('location.unavailable')}
          </div>
        </div>
      )
    },
    [clinicName, isOpenStreetMapAllowed, t],
  )

  React.useEffect(() => {
    if (!isOpenStreetMapAllowed) {
      setIsMapOverlayOpen(false)
    }
  }, [isOpenStreetMapAllowed])

  React.useEffect(() => {
    if (wasMapOverlayOpen.current && !isMapOverlayOpen && isOpenStreetMapAllowed) {
      if (shouldSkipMapOverlayFocusRestore.current) {
        shouldSkipMapOverlayFocusRestore.current = false
      } else {
        expandMapButtonRef.current?.focus()
      }
    }

    wasMapOverlayOpen.current = isMapOverlayOpen
  }, [isMapOverlayOpen, isOpenStreetMapAllowed])

  if (!openStreetMapViewHref && !location.fullAddress) return null

  const previewMapFrame = renderMapFrame(false, openStreetMapEmbedHref)
  const expandedMapFrame = renderMapFrame(true, openStreetMapEmbedHref)
  const handleMapOverlayContactClick = () => {
    shouldSkipMapOverlayFocusRestore.current = true
    setIsMapOverlayOpen(false)
    window.setTimeout(() => onContactClick?.('map_overlay'), 0)
  }

  return (
    <Dialog open={isMapOverlayOpen} onOpenChange={setIsMapOverlayOpen}>
      <section className="space-y-4" aria-label={t('location.heading')}>
        <div className="space-y-1">
          <Heading as="h2" align="left" size="content-section" variant="navy">
            {t('location.heading')}
          </Heading>
        </div>

        <div className="relative">
          <Card className="overflow-hidden">
            <CardContent className={cn('relative h-[27rem] p-0 lg:h-[30rem]')}>{previewMapFrame}</CardContent>
          </Card>

          <Card className="absolute right-6 bottom-6 left-6 z-10 border-primary/25 bg-background/94 backdrop-blur-sm lg:left-auto lg:w-96">
            <CardContent className="space-y-3 p-4">
              <p className="text-xs tracking-[0.12em] text-secondary/55 uppercase">{t('location.address')}</p>
              <p className="text-sm font-medium text-secondary">{overlayAddressText}</p>

              <div className="flex flex-wrap gap-2">
                {isOpenStreetMapAllowed && (openStreetMapDirectionsHref || openStreetMapViewHref) ? (
                  <Button asChild size="sm" className="min-h-11 md:min-h-0">
                    <a
                      href={openStreetMapDirectionsHref ?? openStreetMapViewHref}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {t('location.directions')}
                    </a>
                  </Button>
                ) : null}
                {onContactClick ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    className="min-h-11 md:min-h-0"
                    onClick={() => onContactClick('location_card')}
                  >
                    {t('location.contact')}
                  </Button>
                ) : null}
                {isOpenStreetMapAllowed ? (
                  <Button
                    ref={expandMapButtonRef}
                    type="button"
                    size="sm"
                    variant="secondary"
                    className="min-h-11 md:min-h-0"
                    onClick={() => setIsMapOverlayOpen(true)}
                  >
                    <Expand className="size-3.5" aria-hidden="true" />
                    {t('location.expand')}
                  </Button>
                ) : null}
              </div>
            </CardContent>
          </Card>
        </div>

        <DialogContent
          closeLabel={t('location.closeDialog')}
          className="flex h-[min(88dvh,900px)] max-h-[calc(100dvh-1rem)] w-[calc(100vw-1rem)] max-w-[1400px] flex-col overflow-hidden border-primary/25 bg-background/96 p-0 shadow-brand-soft sm:max-h-[calc(100dvh-4rem)] sm:w-[min(calc(100vw-4rem),1400px)]"
          overlayClassName="bg-secondary/35 backdrop-blur-sm"
          onCloseAutoFocus={(event) => {
            if (shouldSkipMapOverlayFocusRestore.current) {
              event.preventDefault()
            }
          }}
        >
          <DialogHeader className="gap-4 space-y-0 border-b border-primary/15 p-4 text-left sm:flex-row sm:items-start sm:justify-between sm:p-6">
            <div className="space-y-1">
              <DialogTitle asChild>
                <Heading as="h3" align="left" size="h5" className="text-secondary">
                  {t('location.expanded')}
                </Heading>
              </DialogTitle>
              <DialogDescription asChild>
                <p className="text-sm text-secondary/70">{overlayAddressText}</p>
              </DialogDescription>
            </div>

            <div className="flex w-full flex-wrap gap-2 pr-10 sm:w-auto sm:justify-end">
              {isOpenStreetMapAllowed && openStreetMapViewHref ? (
                <Button asChild size="sm" className="min-h-11 md:min-h-0" variant="secondary">
                  <a
                    href={openStreetMapViewHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={t('location.openStreetMap')}
                  >
                    {t('location.view')}
                  </a>
                </Button>
              ) : null}
              {isOpenStreetMapAllowed && (openStreetMapDirectionsHref || openStreetMapViewHref) ? (
                <Button asChild size="sm" className="min-h-11 md:min-h-0">
                  <a
                    href={openStreetMapDirectionsHref ?? openStreetMapViewHref}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {t('location.directions')}
                  </a>
                </Button>
              ) : null}
              {onContactClick ? (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  className="min-h-11 md:min-h-0"
                  onClick={handleMapOverlayContactClick}
                >
                  {t('location.contact')}
                </Button>
              ) : null}
              {isOpenStreetMapAllowed ? (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  className="min-h-11 md:min-h-0"
                  onClick={() => setIsMapOverlayOpen(false)}
                >
                  <X className="size-3.5" aria-hidden="true" />
                  {t('location.close')}
                </Button>
              ) : null}
            </div>
          </DialogHeader>

          <div className="relative min-h-0 flex-1 p-3 sm:p-6">
            <div className="relative h-full min-h-0 overflow-hidden rounded-lg border border-primary/20 sm:rounded-2xl">
              {expandedMapFrame}
            </div>
          </div>

          <div className="px-3 pb-3 sm:px-6 sm:pb-6">
            <p className="text-xs text-secondary/55">{t('location.attribution')}</p>
          </div>
        </DialogContent>

        <p className="text-xs text-secondary/55">{t('location.attribution')}</p>
      </section>
    </Dialog>
  )
}
