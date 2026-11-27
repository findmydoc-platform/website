'use client'

import * as React from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronRight,
  CircleCheck,
  ExternalLink,
  Globe2,
  Search,
  ShieldCheck,
  Stethoscope,
  X,
} from 'lucide-react'
import { Button } from '@/components/atoms/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/atoms/dialog'
import { Heading } from '@/components/atoms/Heading'
import { UiLink } from '@/components/molecules/Link'
import { Media } from '@/components/molecules/Media'
import type { ClinicDetailDoctor, ClinicDetailTreatment } from '@/features/clinicDetail/contracts'
import { cn } from '@/utilities/ui'
import { ClinicProfile, type ClinicProfileProps } from './ClinicProfile'
import { clinicTabs, ClinicProfileTabs, type ClinicTab, useClinicProfileTabs } from './ClinicProfileTabs'
import motion from './ClinicProfileMotion.module.css'
import { formatTreatmentPrice, visibleSpecialty } from './clinicProfileDisplay'
import { cancelClinicMotionOnReduce, clinicMotionPreference } from './clinicProfileMotion'

type BrowseAction = (event: React.MouseEvent<HTMLElement>) => void
type ClinicProfileBrowseActions = {
  showTreatments: BrowseAction
  showDoctors: BrowseAction
  showReviews: BrowseAction
}
type InquirySlot = React.ReactNode | ((actions: ClinicProfileBrowseActions) => React.ReactNode)

export type ClinicProfileExperienceProps = Omit<
  ClinicProfileProps,
  'navigation' | 'children' | 'inquiryAside' | 'afterLocation' | 'showDescription'
> & {
  inquiryAside?: InquirySlot
  afterLocation?: InquirySlot
  overviewReviews?: InquirySlot
  selectedDoctorId: string | null
  selectedTreatmentId: string | null
  onDoctorChange: (id: string | null) => void
  onTreatmentChange: (id: string | null) => void
  onInquiry?: () => void
  reviews?: React.ReactNode
}

type PanelDestination =
  | { type: 'doctor' | 'treatment'; id: string }
  | { type: 'about' | 'verification' | 'languages' | 'location' | 'treatments' | 'doctors' | 'reviews' }

type PanelFrame = { destination: PanelDestination; opener: HTMLElement; key: number }

const treatmentCategory = (item: ClinicDetailTreatment | ClinicDetailDoctor | undefined) =>
  item && 'category' in item ? item.category : undefined

export function ClinicProfileExperience({
  data,
  selectedDoctorId,
  selectedTreatmentId,
  onDoctorChange,
  onTreatmentChange,
  onInquiry,
  reviews,
  overviewReviews,
  inquiryAside,
  afterLocation,
  ...profile
}: ClinicProfileExperienceProps) {
  const id = React.useId()
  const { active, displayed, fade, anchor, activate } = useClinicProfileTabs(id)
  const [directoryEntry, setDirectoryEntry] = React.useState({ treatments: 0, doctors: 0, reviews: 0 })
  const [stack, setStack] = React.useState<PanelFrame[]>([])
  const returnFocus = React.useRef<HTMLElement | null>(null)
  const openTrigger = React.useRef<HTMLElement | null>(null)
  const title = React.useRef<HTMLHeadingElement>(null)
  const locationHeading = React.useRef<HTMLHeadingElement>(null)
  const goToInquiry = React.useRef(false)
  const nextKey = React.useRef(0)
  const current = stack.at(-1)
  const previewTreatments = [...data.treatments].sort((a, b) => a.name.localeCompare(b.name)).slice(0, 4)

  React.useLayoutEffect(() => {
    if (!current) return
    const destination = returnFocus.current || title.current
    returnFocus.current = null
    destination?.focus({ preventScroll: true })
  }, [current])

  const open = (destination: PanelDestination, opener: HTMLElement) => {
    if (!current) openTrigger.current = opener
    setStack([...stack, { destination, opener, key: nextKey.current++ }])
  }

  const openDetail = (type: 'doctor' | 'treatment', itemId: string, element: HTMLElement) =>
    open({ type, id: itemId }, element)

  const browse = (type: 'treatments' | 'doctors' | 'reviews', event: React.MouseEvent<HTMLElement>) => {
    if (active === 'overview' || current) {
      open({ type }, event.currentTarget)
      return
    }
    setDirectoryEntry((entry) => ({ ...entry, [type]: entry[type] + 1 }))
    activate(type, {
      onComplete: () => {
        const panel = document.getElementById(`${id}-panel-${type}`)
        const target = panel?.querySelector('h2') || panel
        target?.setAttribute('tabindex', '-1')
        target?.focus({ preventScroll: true })
      },
    })
  }

  const browseActions: ClinicProfileBrowseActions = {
    showTreatments: (event) => browse('treatments', event),
    showDoctors: (event) => browse('doctors', event),
    showReviews: (event) => browse('reviews', event),
  }

  const selectTreatmentAndInquire = (treatmentId: string) => {
    onTreatmentChange(treatmentId)
    goToInquiry.current = Boolean(onInquiry)
    setStack([])
  }

  const titleFor = (destination: PanelDestination) => {
    switch (destination.type) {
      case 'treatments':
        return 'Find your treatment'
      case 'doctors':
        return 'Meet our specialists'
      case 'reviews':
        return 'Patient experiences'
      case 'about':
        return 'About the clinic'
      case 'languages':
        return 'Clinic languages'
      case 'verification':
        return 'findmydoc verification'
      case 'location':
        return `Location of ${data.clinicName}`
      case 'treatment':
        return data.treatments.find((item) => item.id === destination.id)?.name || 'Treatment'
      case 'doctor':
        return data.doctors.find((item) => item.id === destination.id)?.name || 'Doctor profile'
    }
  }

  const directory = (type: 'doctors' | 'treatments', inPanel = false) =>
    type === 'doctors' ? (
      <Directory
        type={type}
        items={data.doctors}
        selectedId={selectedDoctorId}
        inPanel={inPanel}
        onSelect={(itemId) => {
          onDoctorChange(itemId)
          if (inPanel) setStack([])
        }}
        onOpen={(itemId, element) => openDetail('doctor', itemId, element)}
      />
    ) : (
      <Directory
        type={type}
        items={data.treatments}
        selectedId={selectedTreatmentId}
        inPanel={inPanel}
        onSelect={(itemId) => {
          onTreatmentChange(itemId)
          if (inPanel) setStack([])
        }}
        onOpen={(itemId, element) => openDetail('treatment', itemId, element)}
      />
    )

  const renderPanel = (destination: PanelDestination) => {
    switch (destination.type) {
      case 'treatments':
      case 'doctors':
        return directory(destination.type, true)
      case 'reviews':
        return reviews
      case 'about':
        return (
          <div className="space-y-6">
            {data.galleryImages[1] ? (
              <div className="relative aspect-[2/1] overflow-hidden rounded-2xl">
                <Media
                  htmlElement={null}
                  src={data.galleryImages[1].src}
                  alt={data.galleryImages[1].alt}
                  fill
                  imgClassName="object-cover"
                  size="640px"
                />
              </div>
            ) : null}
            {data.description ? <p className="leading-7 text-secondary/75">{data.description}</p> : null}
            <div className="flex flex-wrap gap-3">
              {data.trust.languages.length ? (
                <Button
                  variant="outline"
                  type="button"
                  onClick={(event) => open({ type: 'languages' }, event.currentTarget)}
                >
                  Clinic languages <ChevronRight aria-hidden="true" />
                </Button>
              ) : null}
              {data.trust.verification !== 'unverified' || data.trust.accreditations.length ? (
                <Button
                  variant="outline"
                  type="button"
                  onClick={(event) => open({ type: 'verification' }, event.currentTarget)}
                >
                  Verification and accreditations <ChevronRight aria-hidden="true" />
                </Button>
              ) : null}
            </div>
          </div>
        )
      case 'languages':
        return (
          <div className="space-y-5 text-sm leading-relaxed text-secondary/75 sm:text-base">
            <p>Languages listed by the clinic.</p>
            <dl className="grid gap-1 border-y border-border py-4 sm:grid-cols-[2fr_3fr] sm:gap-4">
              <dt className="font-semibold text-secondary">Supported clinic languages</dt>
              <dd>{data.trust.languages.join(', ')}</dd>
            </dl>
            {data.doctors.some((item) => item.languages?.length) ? (
              <div className="border-b border-border pb-4">
                <p>Individual doctors' language skills are listed on their profiles.</p>
                <Button
                  variant="link"
                  type="button"
                  className="mt-2 min-h-11 px-0 text-left whitespace-normal"
                  onClick={browseActions.showDoctors}
                >
                  Find a specialist by language <ArrowRight aria-hidden="true" />
                </Button>
              </div>
            ) : null}
          </div>
        )
      case 'verification':
        return (
          <div className="space-y-5 text-sm leading-relaxed text-secondary/75 sm:text-base">
            <p>Verification is a findmydoc profile status. Accreditations are listed separately.</p>
            <dl className="divide-y divide-border border-y border-border">
              <div className="grid gap-1 py-4 sm:grid-cols-[2fr_3fr] sm:gap-4">
                <dt className="font-semibold text-secondary">Verification</dt>
                <dd className="capitalize">
                  {data.trust.verification === 'unverified' ? 'Not verified' : data.trust.verification}
                </dd>
              </div>
              {data.trust.accreditations.length ? (
                <div className="grid gap-1 py-4 sm:grid-cols-[2fr_3fr] sm:gap-4">
                  <dt className="font-semibold text-secondary">Accreditations</dt>
                  <dd>{data.trust.accreditations.join(', ')}</dd>
                </div>
              ) : null}
            </dl>
          </div>
        )
      case 'location':
        return (
          <div className="flex h-full min-h-64 flex-col gap-4">
            {data.location.fullAddress ? <p className="text-secondary/75">{data.location.fullAddress}</p> : null}
            {profile.map.allowed && profile.map.embedHref ? (
              <iframe
                title={`Interactive map of ${data.clinicName}`}
                src={profile.map.embedHref}
                className="min-h-64 w-full flex-1 rounded-2xl border-0"
              />
            ) : (
              <p className="text-secondary/75">
                {profile.map.allowed
                  ? 'Map preview unavailable.'
                  : 'Map is hidden until optional cookies are accepted.'}
              </p>
            )}
          </div>
        )
      case 'treatment': {
        const item = data.treatments.find((treatment) => treatment.id === destination.id)
        if (!item) return null
        return (
          <div className="space-y-6">
            {item.category || item.priceFrom != null ? (
              <div className="space-y-4 rounded-[20px] bg-primary/5 p-5 sm:p-6">
                {item.category ? (
                  <p className="text-[10px] font-semibold tracking-widest text-primary-hover uppercase">
                    {item.category}
                  </p>
                ) : null}
                {item.priceFrom != null ? (
                  <p className="flex flex-wrap items-baseline gap-x-1 text-sm text-secondary/75">
                    From{' '}
                    <strong className="text-3xl font-bold tracking-tight text-secondary sm:text-4xl">
                      {formatTreatmentPrice(item.priceFrom)}
                    </strong>
                  </p>
                ) : null}
              </div>
            ) : null}
            <div
              className={`grid justify-items-start gap-3 ${item.category || item.priceFrom != null ? 'border-t border-border pt-6' : ''}`}
            >
              <Button
                type="button"
                className="min-h-11 w-full rounded-full whitespace-normal"
                onClick={() => selectTreatmentAndInquire(item.id)}
              >
                Choose treatment &amp; inquire <ArrowRight aria-hidden="true" />
              </Button>
              {item.comparisonLink ? (
                <UiLink
                  href={item.comparisonLink.href}
                  appearance="link"
                  className="min-h-11 justify-start gap-2 px-0 text-left text-xs font-semibold whitespace-normal text-primary hover:text-primary-hover"
                >
                  Compare clinics for this treatment <ExternalLink aria-hidden="true" className="size-4" />
                </UiLink>
              ) : null}
            </div>
          </div>
        )
      }
      case 'doctor': {
        const item = data.doctors.find((doctor) => doctor.id === destination.id)
        if (!item) return null
        return (
          <div className="space-y-6 sm:space-y-7">
            <div className="flex items-center gap-[18px] sm:gap-6">
              <div className="relative h-[120px] w-[90px] shrink-0 overflow-hidden rounded-2xl sm:h-[150px] sm:w-[120px]">
                <Media
                  htmlElement={null}
                  src={item.image.src}
                  alt=""
                  fill
                  imgClassName="object-cover object-top"
                  size="(min-width: 640px) 120px, 90px"
                />
              </div>
              <div className="min-w-0 flex-1 space-y-2 text-xs [overflow-wrap:anywhere] text-foreground/75">
                {visibleSpecialty(item.specialty) ? (
                  <p className="text-[10px] font-semibold tracking-widest text-primary-hover uppercase">
                    {visibleSpecialty(item.specialty)}
                  </p>
                ) : null}
                {item.qualifications?.length ? (
                  <p className="text-lg font-bold text-secondary sm:text-xl">{item.qualifications.join(', ')}</p>
                ) : null}
                {item.yearsExperience != null ? <p>{item.yearsExperience} years of experience</p> : null}
                {item.languages?.length ? (
                  <p className="flex items-start gap-1.5">
                    <Globe2 className="size-3.5 shrink-0" aria-hidden="true" />
                    <span>{item.languages.join(', ')}</span>
                  </p>
                ) : null}
              </div>
            </div>
            {item.description ? <p className="leading-7 text-foreground/75">{item.description}</p> : null}
            <div className="border-t border-border pt-6">
              {selectedDoctorId === item.id ? (
                <p className="flex min-h-11 items-center gap-2 text-[13px] text-foreground/75">
                  <CircleCheck className="size-4 shrink-0" aria-hidden="true" />
                  Selected for your inquiry
                </p>
              ) : (
                <Button
                  type="button"
                  className="min-h-11 w-full rounded-full whitespace-normal"
                  onClick={() => {
                    onDoctorChange(item.id)
                    setStack([])
                  }}
                >
                  Choose for inquiry <ArrowRight aria-hidden="true" />
                </Button>
              )}
            </div>
          </div>
        )
      }
    }
  }

  const showLocation = () => {
    const focusLocation = () => {
      const element = locationHeading.current
      if (!element) return
      element.focus({ preventScroll: true })
      element.scrollIntoView({
        block: 'start',
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
      })
    }
    activate('overview', { skipAnchor: true, onComplete: focusLocation })
  }

  const tabContent = (tab: ClinicTab) => {
    if (tab === 'treatments' || tab === 'doctors') return directory(tab)
    if (tab === 'reviews') return reviews
    return (
      <div className="space-y-10 sm:space-y-12">
        {data.description ? (
          <section>
            <Heading as="h2" size="h4" align="left" className="text-[26px] text-secondary lg:text-[32px]">
              About {data.clinicName}
            </Heading>
            <p className="mt-4 text-sm leading-relaxed text-secondary/75 sm:text-base">{data.description}</p>
            <Button
              type="button"
              variant="link"
              className="mt-3 min-h-11 p-0"
              onClick={(event) => open({ type: 'about' }, event.currentTarget)}
            >
              Get to know the clinic <ArrowRight aria-hidden="true" />
            </Button>
          </section>
        ) : null}
        {previewTreatments.length ? (
          <section className="border-t border-border pt-8">
            <p className="text-[10px] font-semibold tracking-widest text-primary uppercase">Find your next step</p>
            <Heading as="h2" size="h4" align="left" className="mt-2 text-[27px] text-secondary lg:text-[32px]">
              Treatments
            </Heading>
            <div className="mt-5 grid grid-cols-2 gap-3 sm:gap-4">
              {previewTreatments.map((item) => (
                <TreatmentPreview
                  key={item.id}
                  item={item}
                  selected={selectedTreatmentId === item.id}
                  onOpen={(element) => openDetail('treatment', item.id, element)}
                />
              ))}
            </div>
            <Button
              type="button"
              variant="outline"
              className="mt-5 min-h-11 rounded-full"
              onClick={browseActions.showTreatments}
            >
              View all treatments <ArrowRight aria-hidden="true" />
            </Button>
          </section>
        ) : null}
        {typeof overviewReviews === 'function' ? overviewReviews(browseActions) : overviewReviews}
        {data.doctors.length ? (
          <section className="border-t border-border pt-8">
            <p className="text-[10px] font-semibold tracking-widest text-primary uppercase">
              The people behind your care
            </p>
            <Heading as="h2" size="h4" align="left" className="mt-2 text-[27px] text-secondary lg:text-[32px]">
              Our doctors
            </Heading>
            <div className="@container mt-5 grid gap-6 sm:gap-7">
              {data.doctors.slice(0, 3).map((item) => (
                <DoctorCard
                  key={item.id}
                  item={item}
                  selected={selectedDoctorId === item.id}
                  onOpen={(element) => openDetail('doctor', item.id, element)}
                  onSelect={() => onDoctorChange(item.id)}
                />
              ))}
            </div>
            <Button
              type="button"
              variant="outline"
              className="mt-5 min-h-11 rounded-full"
              onClick={browseActions.showDoctors}
            >
              Meet all doctors <ArrowRight aria-hidden="true" />
            </Button>
          </section>
        ) : null}
        {data.trust.languages.length || data.trust.verification !== 'unverified' || data.trust.accreditations.length ? (
          <section className="border-t border-border pt-8">
            <p className="text-[10px] font-semibold tracking-widest text-primary uppercase">The practical details</p>
            <Heading as="h2" size="h4" align="left" className="mt-2 text-[27px] text-secondary lg:text-[32px]">
              More about the clinic
            </Heading>
            <div className="mt-4 grid gap-x-7 sm:grid-cols-2">
              {data.trust.languages.length ? (
                <Button
                  type="button"
                  variant="ghost"
                  className="min-h-20 justify-start gap-3 rounded-none border-b border-border px-0 text-left whitespace-normal"
                  onClick={(event) => open({ type: 'languages' }, event.currentTarget)}
                >
                  <Globe2 className="size-5 shrink-0 text-primary" aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <strong className="block text-sm">Languages</strong>
                    <span className="text-xs text-secondary/75">{data.trust.languages.join(', ')}</span>
                  </span>
                  <ChevronRight className="size-4 shrink-0" aria-hidden="true" />
                </Button>
              ) : null}
              {data.trust.verification !== 'unverified' || data.trust.accreditations.length ? (
                <Button
                  type="button"
                  variant="ghost"
                  className="min-h-20 justify-start gap-3 rounded-none border-b border-border px-0 text-left whitespace-normal"
                  onClick={(event) => open({ type: 'verification' }, event.currentTarget)}
                >
                  <ShieldCheck className="size-5 shrink-0 text-primary" aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <strong className="block text-sm">Verification</strong>
                    <span className="text-xs text-secondary/75 capitalize">{data.trust.verification}</span>
                  </span>
                  <ChevronRight className="size-4 shrink-0" aria-hidden="true" />
                </Button>
              ) : null}
            </div>
            <Button
              type="button"
              variant="link"
              className="mt-4 min-h-11 p-0"
              onClick={(event) => open({ type: 'about' }, event.currentTarget)}
            >
              All clinic information <ArrowRight aria-hidden="true" />
            </Button>
          </section>
        ) : null}
      </div>
    )
  }

  return (
    <>
      <ClinicProfile
        {...profile}
        data={data}
        showDescription={false}
        onReviewsClick={(event) => open({ type: 'reviews' }, event.currentTarget)}
        onLanguagesClick={(event) => open({ type: 'languages' }, event.currentTarget)}
        onVerificationClick={(event) => open({ type: 'verification' }, event.currentTarget)}
        onMapClick={(event) => open({ type: 'location' }, event.currentTarget)}
        onAddressClick={showLocation}
        locationHeadingRef={locationHeading}
        showLocation={displayed === 'overview'}
        locationInert={active !== displayed}
        navigation={
          <ClinicProfileTabs
            id={id}
            active={active}
            anchor={anchor}
            counts={{
              treatments: data.treatments.length,
              doctors: data.doctors.length,
              reviews: data.reviews.totalCount,
            }}
            onActivate={activate}
          />
        }
        inquiryAside={typeof inquiryAside === 'function' ? inquiryAside(browseActions) : inquiryAside}
        afterLocation={typeof afterLocation === 'function' ? afterLocation(browseActions) : afterLocation}
      >
        {clinicTabs.map((tab) => (
          <section
            key={tab.id}
            role="tabpanel"
            id={`${id}-panel-${tab.id}`}
            aria-labelledby={`${id}-tab-${tab.id}`}
            hidden={displayed !== tab.id}
            inert={displayed !== active}
            aria-hidden={displayed !== active && displayed === tab.id ? true : undefined}
            tabIndex={
              tab.id === 'overview' ||
              (tab.id === 'treatments' && !data.treatments.length) ||
              (tab.id === 'doctors' && !data.doctors.length) ||
              (tab.id === 'reviews' && !data.reviews.items.length)
                ? 0
                : undefined
            }
            className={displayed === tab.id && fade ? motion.tabEntry : undefined}
          >
            <React.Fragment key={tab.id === 'overview' ? tab.id : directoryEntry[tab.id]}>
              {tabContent(tab.id)}
            </React.Fragment>
          </section>
        ))}
      </ClinicProfile>
      <Dialog
        open={Boolean(current)}
        onOpenChange={(isOpen) => {
          if (!isOpen) setStack([])
        }}
      >
        <DialogContent
          className={`${motion.panel} fixed inset-y-0 right-0 left-auto flex h-dvh max-h-dvh w-full max-w-[min(720px,100vw)] translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden rounded-none border-0 p-0 sm:rounded-none ${current?.destination.type === 'location' ? 'sm:max-w-[min(1200px,calc(100vw-64px))]' : ''}`}
          overlayClassName={`${motion.overlay} backdrop-blur-[2px]`}
          onOpenAutoFocus={(event) => {
            event.preventDefault()
            title.current?.focus({ preventScroll: true })
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            if (goToInquiry.current) {
              goToInquiry.current = false
              onInquiry?.()
            } else {
              openTrigger.current?.focus({ preventScroll: true })
            }
          }}
        >
          <header className="flex min-h-[82px] shrink-0 items-center gap-2 border-b border-border px-6 py-4 pr-20 sm:min-h-[97px] sm:gap-3 sm:px-9 sm:pr-20">
            {stack.length > 1 ? (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Back"
                className="size-11 shrink-0 rounded-full"
                onClick={() => {
                  returnFocus.current = current?.opener || null
                  setStack(stack.slice(0, -1))
                }}
              >
                <ArrowLeft aria-hidden="true" />
              </Button>
            ) : null}
            <div className="min-w-0">
              <p className="mb-1 text-[9px] font-semibold tracking-widest text-secondary/75 uppercase sm:text-[10px]">
                {data.clinicName}
              </p>
              <DialogTitle
                ref={title}
                tabIndex={-1}
                className="text-left text-[22px] leading-tight [overflow-wrap:anywhere] text-secondary outline-none sm:text-[26px]"
              >
                {current ? titleFor(current.destination) : null}
              </DialogTitle>
              <DialogDescription className="sr-only">Information supplied on this clinic profile.</DialogDescription>
            </div>
          </header>
          {stack.map((frame) => (
            <div
              key={frame.key}
              hidden={frame !== current}
              className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 py-6 sm:px-9 sm:py-8"
            >
              {renderPanel(frame.destination)}
            </div>
          ))}
        </DialogContent>
      </Dialog>
    </>
  )
}

function TreatmentPreview({
  item,
  selected,
  onOpen,
}: {
  item: ClinicDetailTreatment
  selected: boolean
  onOpen: (element: HTMLElement) => void
}) {
  return (
    <article>
      <Button
        type="button"
        variant="outline"
        className={`flex h-full min-h-48 w-full flex-col items-start justify-between gap-3 rounded-2xl p-4 text-left whitespace-normal shadow-sm motion-safe:transition-colors motion-safe:duration-160 motion-reduce:transition-none sm:p-6 ${selected ? 'border-primary/25 bg-primary/5' : 'border-transparent bg-card'}`}
        onClick={(event) => onOpen(event.currentTarget)}
      >
        <span className="flex size-11 items-center justify-center rounded-full border border-primary/30 text-primary">
          <Stethoscope className="size-5" aria-hidden="true" />
        </span>
        {item.category ? <span className="text-xs text-secondary/75">{item.category}</span> : null}
        <span className="max-w-full text-base leading-tight font-semibold [overflow-wrap:anywhere] sm:text-lg">
          {item.name}
        </span>
        {selected ? <span className="text-xs text-primary">Selected for your inquiry</span> : null}
        <span className="flex w-full flex-wrap items-center justify-between gap-x-2 gap-y-1">
          {item.priceFrom != null ? <span>From {formatTreatmentPrice(item.priceFrom)}</span> : <span />}
          <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground">
            <ArrowRight aria-hidden="true" className="size-4" />
          </span>
        </span>
      </Button>
    </article>
  )
}

function DoctorCard({
  item,
  selected,
  compact = false,
  onOpen,
  onSelect,
}: {
  item: ClinicDetailDoctor
  selected: boolean
  compact?: boolean
  onOpen: (element: HTMLElement) => void
  onSelect: () => void
}) {
  return (
    <article
      className={
        compact
          ? 'grid grid-cols-[auto_minmax(0,1fr)] items-start gap-3 border-b border-border py-4 sm:gap-4'
          : 'grid min-w-0 grid-cols-[6rem_minmax(0,1fr)] grid-rows-[1rem_auto] sm:grid-cols-[minmax(0,33%)_minmax(0,1fr)] sm:grid-rows-[1.25rem_auto]'
      }
    >
      <button
        type="button"
        aria-label={`Open portrait of ${item.name}`}
        onClick={(event) => onOpen(event.currentTarget)}
        className={`group relative shrink-0 overflow-hidden focus-visible:ring-2 focus-visible:ring-primary ${compact ? 'my-2 aspect-square w-16 rounded-xl sm:w-20' : 'z-20 col-start-1 row-span-2 row-start-1 aspect-[4/5] w-full min-w-0 self-start rounded-2xl sm:z-auto sm:aspect-square sm:max-h-[44cqw] sm:self-stretch'}`}
      >
        <Media
          htmlElement={null}
          src={item.image.src}
          alt=""
          fill
          imgClassName={`object-cover motion-safe:transition-transform motion-safe:duration-180 [@media(hover:hover)_and_(pointer:fine)]:motion-safe:group-hover:scale-[1.015] ${compact ? '' : 'object-top'}`}
          size={compact ? '80px' : '(min-width: 640px) 33vw, 96px'}
        />
      </button>
      <div
        className={cn(
          'relative min-w-0 motion-safe:transition-colors motion-safe:duration-160 motion-reduce:transition-none',
          compact
            ? 'rounded-xl p-2 sm:p-3'
            : 'z-10 col-span-2 col-start-1 row-start-2 flex flex-col rounded-2xl p-4 shadow-md sm:col-span-1 sm:col-start-2 sm:-ml-5 sm:p-6',
          compact && selected && 'bg-primary/5',
          !compact && (selected ? 'bg-[color-mix(in_oklab,var(--primary)_5%,var(--card))]' : 'bg-card'),
        )}
      >
        <div className={compact ? undefined : 'ml-24 min-h-[5.25rem] sm:ml-0 sm:min-h-0'}>
          <Heading
            as="h3"
            size="h5"
            align="left"
            className={`leading-snug [overflow-wrap:anywhere] ${compact ? 'text-base sm:text-lg' : 'text-xl text-secondary sm:flex sm:min-h-11 sm:items-center sm:text-2xl'}`}
          >
            {item.name}
          </Heading>
          {visibleSpecialty(item.specialty) ? (
            <p
              className={compact ? 'mt-1 text-sm text-secondary/75' : 'mt-0.5 text-[15px] text-secondary sm:text-base'}
            >
              {visibleSpecialty(item.specialty)}
            </p>
          ) : null}
        </div>
        {item.qualifications?.length || item.yearsExperience != null || item.languages?.length ? (
          <div
            className={`mt-2 text-sm [overflow-wrap:anywhere] ${compact ? '' : 'text-foreground/75 sm:mt-3 sm:space-y-1'}`}
          >
            {item.qualifications?.length || item.yearsExperience != null ? (
              <p>
                {[item.qualifications?.join(', '), item.yearsExperience != null ? `${item.yearsExperience} years` : '']
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            ) : null}
            {item.languages?.length ? (
              <p className={compact ? 'mt-1 text-secondary/75' : undefined}>{item.languages.join(' · ')}</p>
            ) : null}
          </div>
        ) : null}
        <div
          className={
            compact
              ? 'mt-2 flex flex-wrap items-center gap-x-4'
              : 'mt-auto flex flex-col items-start pt-1 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-x-5 sm:pt-4'
          }
        >
          <Button
            type="button"
            variant="link"
            className={`min-h-11 p-0 ${compact ? '' : 'h-auto items-center gap-2.5 font-bold'}`}
            aria-label={`View profile for ${item.name}`}
            onClick={(event) => onOpen(event.currentTarget)}
          >
            View profile <ArrowRight className={compact ? undefined : 'size-[18px] shrink-0'} aria-hidden="true" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            className={cn(
              'min-h-11 px-0 text-left whitespace-normal motion-reduce:transition-none',
              !compact && 'h-auto gap-1.5 py-0 text-[13px] font-normal hover:bg-transparent',
              !compact && (selected ? 'text-foreground/75 hover:text-foreground/75' : 'text-secondary hover:underline'),
            )}
            aria-label={selected ? `${item.name}, selected for your inquiry` : `Choose ${item.name} for inquiry`}
            aria-pressed={selected}
            onClick={onSelect}
          >
            {selected ? (
              <>
                <Check className={compact ? undefined : 'size-4 shrink-0'} aria-hidden="true" />
                Selected for your inquiry
              </>
            ) : (
              'Choose for inquiry'
            )}
          </Button>
        </div>
      </div>
    </article>
  )
}

type DirectoryProps = {
  selectedId: string | null
  inPanel?: boolean
  onSelect: (id: string) => void
  onOpen: (id: string, element: HTMLElement) => void
} & ({ type: 'treatments'; items: ClinicDetailTreatment[] } | { type: 'doctors'; items: ClinicDetailDoctor[] })
function Directory(props: DirectoryProps) {
  const [query, setQuery] = React.useState('')
  const [category, setCategory] = React.useState('all')
  const [page, setPage] = React.useState(1)
  const [filterCue, setFilterCue] = React.useState(0)
  const searchRef = React.useRef<HTMLInputElement>(null)
  const resultsRef = React.useRef<HTMLParagraphElement>(null)
  React.useEffect(() => cancelClinicMotionOnReduce(() => setFilterCue(0)), [])
  const { type, items, selectedId, onSelect, onOpen, inPanel } = props
  const categories = [
    ...new Set(
      items
        .map((item) => ('specialty' in item ? visibleSpecialty(item.specialty) : item.category || ''))
        .filter(Boolean),
    ),
  ].sort((a, b) => a.localeCompare(b))
  const filtered = items.filter((item) => {
    const field = 'specialty' in item ? visibleSpecialty(item.specialty) : item.category || ''
    const languages = 'languages' in item ? item.languages?.join(' ') || '' : ''
    return (
      (category === 'all' || category === field) &&
      `${item.name} ${field} ${languages}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())
    )
  })
  const pages = Math.ceil(filtered.length / 6)
  const shown = inPanel ? filtered : filtered.slice((page - 1) * 6, page * 6)
  const label = type === 'doctors' ? 'Doctors' : 'Treatments'
  const confirmFilter = () => {
    if (!clinicMotionPreference().matches) setFilterCue((cue) => cue + 1)
  }
  const reset = () => {
    setQuery('')
    setCategory('all')
    setPage(1)
    confirmFilter()
    searchRef.current?.focus({ preventScroll: true })
  }
  return (
    <div>
      {!inPanel ? (
        <Heading as="h2" size="h3" align="left" tabIndex={-1} className="text-secondary">
          {label}
        </Heading>
      ) : null}
      {!items.length ? (
        <p className="mt-6 text-secondary/75">
          {type === 'doctors'
            ? 'Doctor profiles have not been added to this profile yet.'
            : 'Treatment information has not been added to this profile.'}
        </p>
      ) : (
        <>
          <div className={`flex flex-col gap-3 sm:flex-row ${inPanel ? '' : 'mt-6'}`}>
            <div className="relative flex-1">
              <label>
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute top-3.5 left-4 size-5 text-secondary/75"
                />
                <span className="sr-only">
                  {type === 'doctors' ? 'Search name, specialty or language' : 'Search treatments'}
                </span>
                <input
                  ref={searchRef}
                  type="search"
                  value={query}
                  placeholder={type === 'doctors' ? 'Search name, specialty or language' : 'Search treatments'}
                  className="min-h-12 w-full rounded-full border border-input bg-background pr-12 pl-12 outline-primary placeholder:text-secondary/75 [&::-webkit-search-cancel-button]:hidden"
                  onChange={(event) => {
                    setQuery(event.target.value)
                    setPage(1)
                    setFilterCue(0)
                  }}
                />
              </label>
              {query ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="absolute top-0.5 right-1 size-11 rounded-full"
                  aria-label="Clear search"
                  onClick={() => {
                    setQuery('')
                    setPage(1)
                    setFilterCue(0)
                    searchRef.current?.focus({ preventScroll: true })
                  }}
                >
                  <X aria-hidden="true" />
                </Button>
              ) : null}
            </div>
            <label>
              <span className="sr-only">Filter by specialty</span>
              <select
                value={category}
                className="min-h-12 w-full rounded-full border border-input bg-background px-4 sm:w-auto"
                onChange={(event) => {
                  setCategory(event.target.value)
                  setPage(1)
                  confirmFilter()
                }}
              >
                <option value="all">All specialties</option>
                {categories.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <p ref={resultsRef} tabIndex={-1} role="status" className="mt-4 text-sm text-secondary/75">
            <span key={filterCue} className={filterCue ? `rounded ${motion.filterUpdated}` : undefined}>
              {filtered.length
                ? inPanel
                  ? filtered.length
                  : `${(page - 1) * 6 + 1}–${Math.min(page * 6, filtered.length)} of ${filtered.length}`
                : '0'}{' '}
              {label.toLowerCase()}
            </span>
          </p>
          {shown.length ? (
            <div className="mt-4">
              {shown.map((item, index) =>
                'specialty' in item ? (
                  <DoctorCard
                    key={item.id}
                    item={item}
                    compact
                    selected={selectedId === item.id}
                    onOpen={(element) => onOpen(item.id, element)}
                    onSelect={() => onSelect(item.id)}
                  />
                ) : (
                  <React.Fragment key={item.id}>
                    {item.category && (index === 0 || treatmentCategory(shown[index - 1]) !== item.category) ? (
                      <Heading as="h3" size="h6" align="left" className="mt-6 text-sm text-secondary/75">
                        {item.category}
                      </Heading>
                    ) : null}
                    <article
                      className={`border-b border-border px-2 py-4 motion-safe:transition-colors motion-safe:duration-160 motion-reduce:transition-none sm:-mx-3 sm:px-3 ${selectedId === item.id ? 'bg-primary/5' : ''}`}
                    >
                      <div className="flex flex-wrap justify-between gap-3">
                        <div className="min-w-0">
                          <Heading
                            as={item.category ? 'h4' : 'h3'}
                            size="h5"
                            align="left"
                            className="mt-1 break-words text-secondary"
                          >
                            {item.name}
                          </Heading>
                        </div>
                        {item.priceFrom != null ? <strong>From {formatTreatmentPrice(item.priceFrom)}</strong> : null}
                      </div>
                      <div className="mt-2 flex flex-wrap gap-x-4">
                        <Button
                          type="button"
                          variant="link"
                          className="min-h-11 p-0"
                          aria-label={`Treatment details for ${item.name}`}
                          onClick={(event) => onOpen(item.id, event.currentTarget)}
                        >
                          Treatment details <ArrowRight aria-hidden="true" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          className="min-h-11 px-2 motion-reduce:transition-none"
                          aria-label={
                            selectedId === item.id
                              ? `${item.name}, selected for your inquiry`
                              : `Select ${item.name} for inquiry`
                          }
                          aria-pressed={selectedId === item.id}
                          onClick={() => onSelect(item.id)}
                        >
                          {selectedId === item.id ? (
                            <>
                              <Check aria-hidden="true" />
                              Selected
                            </>
                          ) : (
                            'Select treatment'
                          )}
                        </Button>
                      </div>
                    </article>
                  </React.Fragment>
                ),
              )}
            </div>
          ) : (
            <div className="py-10 text-center">
              <p>No {label.toLowerCase()} match your search and filters.</p>
              <Button type="button" variant="outline" className="mt-4 min-h-11" onClick={reset}>
                Reset filters
              </Button>
            </div>
          )}
          {!inPanel && pages > 1 ? (
            <nav aria-label={`${label} pages`} className="mt-6 flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={page === 1}
                onClick={() => {
                  setPage(page - 1)
                  requestAnimationFrame(() => resultsRef.current?.focus())
                }}
              >
                Previous
              </Button>
              <span className="px-2 text-sm">
                {page} / {pages}
              </span>
              <Button
                type="button"
                variant="outline"
                disabled={page === pages}
                onClick={() => {
                  setPage(page + 1)
                  requestAnimationFrame(() => resultsRef.current?.focus())
                }}
              >
                Next
              </Button>
            </nav>
          ) : null}
        </>
      )}
    </div>
  )
}
