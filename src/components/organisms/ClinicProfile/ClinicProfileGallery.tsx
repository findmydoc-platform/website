'use client'

import * as React from 'react'
import Image from 'next/image'
import { ChevronLeft, ChevronRight, Grid2X2, ImageOff } from 'lucide-react'
import { Button } from '@/components/atoms/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/atoms/dialog'
import { Media } from '@/components/molecules/Media'
import type { ClinicDetailGalleryImage } from '@/features/clinicDetail/contracts'
import { DEFAULT_IMAGE_QUALITY } from '@/imageConfig'
import { useClinicProfileCopy } from './clinicProfileCopy'
import motion from './ClinicProfileMotion.module.css'

type PhotoSlot = 'lead' | 'side' | 'half-side'

const profileWidths = [
  { minWidth: '96rem', width: 'min(100vw, 1620px) - 16rem' },
  { minWidth: '80rem', width: '100vw - 10rem' },
  { minWidth: '64rem', width: '100vw - 6rem' },
  { minWidth: '48rem', width: '100vw - 4rem' },
  { minWidth: '40rem', width: '100vw - 4rem', compactGrid: true },
  { minWidth: '600px', width: '100vw - 3rem', compactGrid: true },
]

function photoSizes(slot: PhotoSlot, photoCount: number) {
  const widths = profileWidths.map(({ minWidth, width, compactGrid }) => {
    const condition = `(min-width: ${minWidth})`
    if (photoCount === 1) return `${condition} calc(${width})`

    const leadFraction = compactGrid && photoCount > 2 ? 1.8 : 1.65
    const side = `(${width} - 0.5rem) / ${leadFraction + 1}`
    if (slot === 'lead') return `${condition} calc(${side} * ${leadFraction})`
    if (slot === 'half-side') return `${condition} calc((${side} - 0.5rem) / 2)`
    return `${condition} calc(${side})`
  })
  return [...widths, slot === 'lead' ? 'calc(100vw - 3rem)' : '1px'].join(', ')
}

function PhotoFallback() {
  const { gallery } = useClinicProfileCopy()
  return (
    <span
      role="img"

      aria-label={gallery.unavailable}
      className="flex h-full w-full flex-col items-center justify-center gap-2 bg-muted p-4 text-center text-sm text-secondary/75"
    >
      <ImageOff aria-hidden="true" />
      {gallery.unavailable}
    </span>
  )
}

function Photo({
  image,
  sizes,
  preload,
  thumbnail = false,
}: {
  image: ClinicDetailGalleryImage
  sizes: string
  preload?: boolean
  thumbnail?: boolean
}) {
  const [failed, setFailed] = React.useState(false)
  if (failed) return <PhotoFallback />
  return (
    <Media
      htmlElement={null}
      src={image.src}
      alt={thumbnail ? '' : image.alt}
      fill
      preload={preload}
      onError={() => setFailed(true)}
      imgClassName={thumbnail ? 'object-cover' : `${motion.galleryTileImage} object-cover`}
      size={sizes}
    />
  )
}

export function ClinicProfileGallery({
  clinicName,
  images,
  evidence,
}: {
  clinicName: string
  images: ClinicDetailGalleryImage[]
  evidence: React.ReactNode
}) {
  const copy = useClinicProfileCopy()
  const [index, setIndex] = React.useState<number | null>(null)
  const trigger = React.useRef<HTMLButtonElement | null>(null)
  const title = React.useRef<HTMLHeadingElement>(null)
  const visible = images.slice(0, 5)
  const single = visible.length === 1
  const open = (event: React.MouseEvent<HTMLButtonElement>, next: number) => {
    trigger.current = event.currentTarget
    setIndex(next)
  }
  if (!images.length)
    return evidence ? (
      <section aria-label={copy.tabs.information} className="overflow-hidden rounded-[18px] sm:rounded-3xl">
        {evidence}
      </section>
    ) : null

  return (
    <>
      <section
        aria-label={copy.gallery.region}
        className="relative overflow-hidden rounded-[18px] min-[600px]:rounded-3xl"
      >
        <div
          className={`grid h-[310px] grid-cols-1 grid-rows-[minmax(0,1fr)] gap-2 ${
            single
              ? 'min-[600px]:h-[360px]'
              : `min-[600px]:h-[330px] md:h-[360px] lg:h-[410px] ${visible.length === 2 ? 'min-[600px]:grid-cols-[1.65fr_1fr]' : 'min-[600px]:grid-cols-[1.8fr_1fr] md:grid-cols-[1.65fr_1fr]'}`
          }`}
        >
          <div className="relative min-w-0 overflow-hidden">
            <button
              type="button"
              className={`${motion.galleryTile} absolute inset-0 w-full cursor-pointer focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-inset`}
              aria-label={copy.gallery.open}
              onClick={(event) => open(event, 0)}
            >
              <Photo key={visible[0]!.src} image={visible[0]!} sizes={photoSizes('lead', visible.length)} preload />
            </button>
            <div className="absolute inset-x-0 bottom-0 z-10">{evidence}</div>
          </div>
          {!single ? (
            <div
              className={`hidden min-w-0 gap-2 min-[600px]:grid ${visible.length === 2 ? 'grid-cols-1 grid-rows-1' : visible.length === 3 ? 'grid-cols-1 grid-rows-2' : 'grid-cols-2 grid-rows-2'}`}
            >
              {visible.slice(1).map((image, i) => {
                const spansSide = visible.length === 4 && i === 2
                const slot = visible.length < 4 || spansSide ? 'side' : 'half-side'
                return (
                  <button
                    key={image.id}
                    type="button"
                    className={`${motion.galleryTile} relative min-h-0 cursor-pointer overflow-hidden focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-inset ${spansSide ? 'col-span-2' : ''}`}
                    aria-label={copy.gallery.openImage(image.alt)}
                    onClick={(event) => open(event, i + 1)}
                  >
                    <Photo key={image.src} image={image} sizes={photoSizes(slot, visible.length)} />
                  </button>
                )
              })}
            </div>
          ) : null}
        </div>
        <Button
          type="button"
          variant="outline"
          className={`absolute top-3 right-3 z-20 min-h-11 gap-2 rounded-full border-white/75 bg-background px-3 text-[10px] font-bold text-foreground hover:bg-[#edf4ff] hover:text-foreground motion-reduce:transition-none md:right-5 md:px-4 md:text-xs ${single ? 'md:top-5' : 'md:top-auto md:bottom-5'}`}
          onClick={(event) => open(event, 0)}
        >
          <Grid2X2 aria-hidden="true" className="size-4" />
          {single ? copy.gallery.action(1) : copy.gallery.viewAll}
        </Button>
      </section>
      <Dialog
        open={index !== null}
        onOpenChange={(isOpen) => {
          if (!isOpen) setIndex(null)
        }}
      >
        <DialogContent
          closeLabel={copy.gallery.close}
          aria-modal="true"
          className={`${motion.gallery} inset-0 m-auto flex h-dvh max-h-dvh w-full max-w-[1100px] translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden rounded-none border-0 p-0 min-[600px]:h-[90dvh] min-[600px]:w-[96vw] min-[600px]:rounded-[22px] sm:rounded-[22px]`}
          overlayClassName={`${motion.overlay} backdrop-blur-[2px]`}
          onOpenAutoFocus={(event) => {
            event.preventDefault()
            title.current?.focus({ preventScroll: true })
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            trigger.current?.focus({ preventScroll: true })
          }}
        >
          <header className="shrink-0 border-b border-border px-6 py-[18px] pr-16 sm:px-9 sm:py-5">
            <p className="mb-1 text-[9px] font-semibold tracking-[0.18em] text-foreground/80 uppercase sm:text-[10px]">
              {clinicName}
            </p>
            <DialogTitle
              ref={title}
              tabIndex={-1}
              className="text-left text-[22px] leading-tight text-secondary outline-none sm:text-[26px]"
            >
              {copy.gallery.dialogTitle}
            </DialogTitle>
            <DialogDescription className="sr-only">{copy.gallery.instructions}</DialogDescription>
          </header>
          {index !== null ? <GalleryViewer initial={index} images={images} /> : null}
        </DialogContent>
      </Dialog>
    </>
  )
}

type PhotoLayer = { index: number; key: number }

function GalleryViewer({ initial, images }: { initial: number; images: ClinicDetailGalleryImage[] }) {
  const copy = useClinicProfileCopy()
  const sequence = React.useRef(0)
  const requested = React.useRef(initial)
  const pendingKey = React.useRef(0)
  const [shown, setShown] = React.useState<PhotoLayer>({ index: initial, key: 0 })
  const [previous, setPrevious] = React.useState<PhotoLayer | null>(null)
  const [pending, setPending] = React.useState<PhotoLayer | null>(null)
  const [initialReady, setInitialReady] = React.useState(false)
  const [failedKey, setFailedKey] = React.useState<number | null>(null)
  const thumbnailStrip = React.useRef<HTMLDivElement>(null)

  const releaseFadedPhoto = React.useCallback((layer: HTMLDivElement | null) => {
    if (!layer) return
    const release = (event: AnimationEvent) => {
      if (event.target === layer) setPrevious(null)
    }
    layer.addEventListener('animationend', release)
    layer.addEventListener('animationcancel', release)
    return () => {
      layer.removeEventListener('animationend', release)
      layer.removeEventListener('animationcancel', release)
    }
  }, [])

  const watchPhotoMotion = React.useCallback((viewer: HTMLDivElement | null) => {
    if (!viewer) return
    const motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)')
    const releasePreviousPhoto = () => {
      if (motionPreference.matches) setPrevious(null)
    }
    motionPreference.addEventListener('change', releasePreviousPhoto)
    return () => motionPreference.removeEventListener('change', releasePreviousPhoto)
  }, [])

  React.useLayoutEffect(() => {
    const strip = thumbnailStrip.current
    const thumbnail = strip?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')
    if (!strip || !thumbnail) return
    const left = thumbnail.offsetLeft
    const right = left + thumbnail.offsetWidth
    if (left < strip.scrollLeft + 4) strip.scrollLeft = left - 4
    if (right > strip.scrollLeft + strip.clientWidth - 4) strip.scrollLeft = right - strip.clientWidth + 4
  }, [shown.index])

  const choose = (index: number) => {
    if (requested.current === index) return
    requested.current = index
    const key = ++sequence.current
    pendingKey.current = key
    setPrevious(null)
    setPending(shown.index === index ? null : { index, key })
  }

  const ready = (layer: PhotoLayer, failed: boolean) => {
    if (pendingKey.current !== layer.key) return
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    setPrevious(!reduced && !failed && initialReady && failedKey !== shown.key ? shown : null)
    setShown(layer)
    setPending(null)
    setFailedKey(failed ? layer.key : null)
    setInitialReady(true)
  }

  const move = (direction: number) => choose((requested.current + direction + images.length) % images.length)
  const layers = [previous, shown, pending].filter((layer): layer is PhotoLayer => layer !== null)
  const current = images[shown.index]
  const failed = failedKey === shown.key

  const listenForGalleryNavigation = (stage: HTMLDivElement | null) => {
    const dialog = stage?.closest('[role="dialog"]')
    if (!dialog) return
    const navigate = (event: Event) => {
      if (!(event instanceof KeyboardEvent) || event.altKey || event.ctrlKey || event.metaKey) return
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
      event.preventDefault()
      move(event.key === 'ArrowRight' ? 1 : -1)
    }
    dialog.addEventListener('keydown', navigate)
    return () => dialog.removeEventListener('keydown', navigate)
  }

  return (
    <div ref={watchPhotoMotion} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 py-6 sm:px-9 sm:py-8">
      <div
        ref={images.length > 1 ? listenForGalleryNavigation : undefined}
        aria-busy={!initialReady || Boolean(pending)}
        className="relative h-[50dvh] min-h-24 overflow-hidden rounded-xl bg-site-canvas min-[600px]:h-[52dvh]"
      >
        {layers.map((layer) => {
          const image = images[layer.index]
          if (!image) return null
          const currentLayer = layer.key === shown.key
          return (
            <div
              key={layer.key}
              ref={currentLayer && previous ? releaseFadedPhoto : undefined}
              aria-hidden={!currentLayer || failed}
              className={`absolute inset-0 bg-site-canvas ${layer.key === pending?.key ? 'opacity-0' : ''} ${currentLayer && previous ? motion.photoEntry : ''}`}
            >
              <ViewerPhoto
                image={image}
                onReady={(failed) => {
                  if (layer.key === pending?.key) ready(layer, failed)
                  else if (currentLayer && layer.key === 0) {
                    setInitialReady(true)
                    if (failed) setFailedKey(layer.key)
                  }
                }}
              />
            </div>
          )
        })}
      </div>
      <div className="my-3 flex min-h-11 items-center justify-between gap-2 sm:mt-4">
        {images.length > 1 ? (
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className={`${motion.softHover} size-11 shrink-0 rounded-full text-foreground hover:text-foreground motion-reduce:transition-none`}
            onClick={() => move(-1)}
            aria-label={copy.gallery.previous}
          >
            <ChevronLeft aria-hidden="true" />
          </Button>
        ) : null}
        <div role="status" className="mx-auto min-w-0 text-center text-[11px] leading-relaxed text-foreground/80">
          <span className="sr-only">{copy.gallery.position(shown.index + 1, images.length)}. </span>
          <p>
            <span aria-hidden="true">
              {copy.number(shown.index + 1)} / {copy.number(images.length)}
            </span>
            {!failed && (current?.caption || current?.alt) ? <> · {current.caption || current.alt}</> : null}
          </p>
          {failed ? (
            <p className="mt-1 text-secondary">
              {copy.gallery.loadFailure} {images.length > 1 ? copy.gallery.tryAnother : copy.gallery.closeInstruction}
            </p>
          ) : null}
        </div>
        {images.length > 1 ? (
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className={`${motion.softHover} size-11 shrink-0 rounded-full text-foreground hover:text-foreground motion-reduce:transition-none`}
            onClick={() => move(1)}
            aria-label={copy.gallery.next}
          >
            <ChevronRight aria-hidden="true" />
          </Button>
        ) : null}
      </div>
      {images.length > 1 ? (
        <div
          ref={thumbnailStrip}
          className="relative mx-auto flex w-fit max-w-full items-center gap-2.5 overflow-x-auto px-1 py-1.5"
        >
          {images.map((image, photoIndex) => (
            <button
              key={image.id}
              type="button"
              className={`${motion.thumbnail} relative h-11 w-12 shrink-0 cursor-pointer overflow-hidden rounded-lg opacity-65 outline-2 outline-offset-2 outline-transparent hover:opacity-100 focus-visible:outline-primary aria-pressed:opacity-100 aria-pressed:outline-primary min-[600px]:h-[52px] min-[600px]:w-[72px]`}
              aria-label={copy.gallery.thumbnail(photoIndex + 1, image.alt)}
              aria-pressed={shown.index === photoIndex}
              onClick={() => choose(photoIndex)}
            >
              <Photo key={image.src} image={image} sizes="(min-width: 600px) 72px, 48px" thumbnail />
            </button>
          ))}
        </div>
      ) : null}
    </div>
  )
}

function ViewerPhoto({ image, onReady }: { image: ClinicDetailGalleryImage; onReady: (failed: boolean) => void }) {
  const [failed, setFailed] = React.useState(false)
  if (failed) return <PhotoFallback />
  return (
    <Image
      src={image.src}
      alt={image.alt}
      fill
      sizes="(max-width: 1100px) 96vw, 1100px"
      quality={DEFAULT_IMAGE_QUALITY}
      loading="eager"
      className="object-contain"
      onLoad={(event) => {
        const image = event.currentTarget
        const show = () => onReady(false)
        void image.decode().then(show, () => {
          if (image.naturalWidth) show()
          else {
            setFailed(true)
            onReady(true)
          }
        })
      }}
      onError={() => {
        setFailed(true)
        onReady(true)
      }}
    />
  )
}
