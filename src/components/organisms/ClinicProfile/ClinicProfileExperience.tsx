'use client'

import * as React from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Bone,
  Check,
  ChevronsUpDown,
  ChevronRight,
  CircleCheck,
  Ear,
  Eye,
  ExternalLink,
  Globe2,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Stethoscope,
  UsersRound,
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
import { ClinicProfilePagination } from './ClinicProfilePagination'
import { clinicTabs, ClinicProfileTabs, type ClinicTab, useClinicProfileTabs } from './ClinicProfileTabs'
import motion from './ClinicProfileMotion.module.css'
import { formatTreatmentPrice, verificationTone, visibleSpecialty } from './clinicProfileDisplay'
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
  | {
      type:
        'about' | 'verification' | 'accreditations' | 'languages' | 'location' | 'treatments' | 'doctors' | 'reviews'
    }

type PanelFrame = { destination: PanelDestination; opener: HTMLElement; key: number }

const treatmentCategory = (item: ClinicDetailTreatment | ClinicDetailDoctor | undefined) =>
  item && 'category' in item ? item.category : undefined

const specialtyIcons = new Map([
  ['Dental care', Stethoscope],
  ['Eye care', Eye],
  ['Orthopaedics', Bone],
  ['Dermatology', Sparkles],
  ['Ear, nose & throat', Ear],
])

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
      case 'accreditations':
        return 'Accreditations'
      case 'location':
        return 'Location'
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
              <div className="relative h-44 overflow-hidden rounded-2xl sm:h-60">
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
            {data.doctors.length ? (
              <dl className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] gap-3 text-[13px]">
                <dt className="text-foreground/80">Listed specialists</dt>
                <dd className="text-secondary">{data.doctors.length}</dd>
              </dl>
            ) : null}
            <div className="grid justify-items-start gap-4 border-t border-border pt-6">
              {data.trust.languages.length ? (
                <Button
                  variant="link"
                  type="button"
                  className="min-h-11 p-0"
                  onClick={(event) => open({ type: 'languages' }, event.currentTarget)}
                >
                  Clinic languages <ArrowRight aria-hidden="true" />
                </Button>
              ) : null}
              {data.trust.verification !== 'unverified' || data.trust.accreditations.length ? (
                <Button
                  variant="link"
                  type="button"
                  className="min-h-11 p-0"
                  onClick={(event) => open({ type: 'verification' }, event.currentTarget)}
                >
                  Verification and accreditations <ArrowRight aria-hidden="true" />
                </Button>
              ) : null}
            </div>
          </div>
        )
      case 'languages':
        return (
          <div className="space-y-6">
            <p className={`${motion.quietText} text-sm leading-[1.8] min-[600px]:text-base`}>
              Languages listed by the clinic.
            </p>
            <dl className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] gap-x-[15px] text-xs leading-[1.8] [overflow-wrap:anywhere] min-[600px]:gap-x-6 min-[600px]:text-[13px]">
              <dt className={motion.quietText}>Supported clinic languages</dt>
              <dd className="font-medium text-secondary">{data.trust.languages.join(', ')}</dd>
            </dl>
            {data.doctors.some((item) => item.languages?.length) ? (
              <div className="space-y-4 border-t border-border pt-6">
                <p className={`${motion.quietText} text-sm leading-[1.8]`}>
                  Individual doctors' language skills are listed on their profiles.
                </p>
                <Button
                  variant="link"
                  type="button"
                  className="h-auto min-h-11 items-center justify-start gap-2.5 p-0 text-left font-bold whitespace-normal motion-reduce:transition-none"
                  onClick={browseActions.showDoctors}
                >
                  Find a specialist by language{' '}
                  <ArrowRight aria-hidden="true" strokeWidth={1.7} className="size-4 shrink-0" />
                </Button>
              </div>
            ) : null}
          </div>
        )
      case 'verification': {
        const status = data.trust.verification
        return (
          <div className="space-y-6">
            {status !== 'unverified' ? (
              <div className="flex items-center gap-5">
                <span
                  className={`flex h-[52px] w-12 shrink-0 items-center justify-center rounded-lg ${verificationTone[status]}`}
                >
                  <ShieldCheck aria-hidden="true" strokeWidth={1.7} className="size-[30px]" />
                </span>
                <span className="min-w-0">
                  <strong className="block text-[28px] leading-[1.8] font-bold text-secondary capitalize">
                    {status}
                  </strong>
                  <span className={`${motion.quietText} block text-xs leading-[1.8]`}>findmydoc verification</span>
                </span>
              </div>
            ) : (
              <p className="text-lg font-bold text-secondary">Not verified</p>
            )}
            <p className={`${motion.quietText} text-sm leading-[1.8]`}>
              Verification describes profile checks. It is separate from patient reviews and external accreditation, and
              does not guarantee a medical outcome.
            </p>
            {data.trust.accreditations.length ? (
              <div className="border-t border-border pt-6">
                <Button
                  type="button"
                  variant="link"
                  className="h-auto min-h-11 items-center justify-start gap-2.5 p-0 text-left font-bold whitespace-normal motion-reduce:transition-none"
                  onClick={(event) => open({ type: 'accreditations' }, event.currentTarget)}
                >
                  Explore accreditations <ArrowRight aria-hidden="true" strokeWidth={1.7} className="size-4 shrink-0" />
                </Button>
              </div>
            ) : null}
          </div>
        )
      }
      case 'accreditations':
        return (
          <ul className="space-y-3 text-sm leading-[1.8] text-secondary">
            {data.trust.accreditations.map((accreditation, index) => (
              <li key={`${accreditation}-${index}`} className="flex items-start gap-2.5">
                <CircleCheck
                  aria-hidden="true"
                  strokeWidth={1.7}
                  className="mt-0.5 size-[18px] shrink-0 text-primary"
                />
                <span>{accreditation}</span>
              </li>
            ))}
          </ul>
        )
      case 'location':
        return (
          <div className="flex min-w-0 flex-col gap-5 min-[900px]:h-full min-[900px]:min-h-[360px] min-[900px]:gap-6">
            {data.location.fullAddress ? (
              <p className={`${motion.quietText} text-sm leading-[1.8] [overflow-wrap:anywhere]`}>
                {data.location.fullAddress}
              </p>
            ) : null}
            {profile.map.allowed && profile.map.embedHref ? (
              <div className="h-[clamp(360px,46dvh,400px)] w-[calc(100%+3rem)] shrink-0 self-center overflow-hidden bg-muted min-[600px]:w-[calc(100%+4.5rem)] min-[900px]:h-auto min-[900px]:min-h-64 min-[900px]:w-full min-[900px]:flex-1 min-[900px]:rounded-3xl">
                <iframe
                  title={`Interactive map of ${data.clinicName}`}
                  src={profile.map.embedHref}
                  className="block h-full w-full border-0"
                />
              </div>
            ) : (
              <p className={`${motion.quietText} text-sm leading-[1.8]`}>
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
                  <p className="flex min-h-[46px] flex-wrap items-baseline gap-x-1 pt-1 text-sm text-foreground/80 sm:min-h-[57px]">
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
                className={`${motion.primaryAction} min-h-11 w-full gap-3 rounded-full text-xs font-bold whitespace-normal motion-reduce:transition-none sm:text-sm`}
                onClick={() => selectTreatmentAndInquire(item.id)}
              >
                Choose treatment &amp; inquire{' '}
                <ArrowRight aria-hidden="true" strokeWidth={1.7} className="size-[17px] shrink-0" />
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
                  <p className="text-lg leading-[1.2] font-bold text-secondary sm:text-xl">
                    {item.qualifications.join(', ')}
                  </p>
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
            {item.description ? (
              <p className="text-sm leading-[1.8] text-foreground/75 sm:text-base">{item.description}</p>
            ) : null}
            <div className="border-t border-border pt-6">
              {selectedDoctorId === item.id ? (
                <p className="flex min-h-11 items-center gap-2 text-[13px] text-foreground/75">
                  <CircleCheck className="size-4 shrink-0" aria-hidden="true" />
                  Selected for your inquiry
                </p>
              ) : (
                <Button
                  type="button"
                  className={`${motion.primaryAction} min-h-11 w-full gap-3 rounded-full text-xs font-bold whitespace-normal motion-reduce:transition-none sm:text-sm`}
                  onClick={() => {
                    onDoctorChange(item.id)
                    setStack([])
                  }}
                >
                  Choose for inquiry{' '}
                  <ArrowRight aria-hidden="true" strokeWidth={1.7} className="size-[17px] shrink-0" />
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
            <Heading as="h2" size="h4" align="left" className="text-[26px] leading-[1.2] text-secondary lg:text-[32px]">
              About {data.clinicName}
            </Heading>
            <p className="mt-4 text-sm leading-[1.8] text-foreground/75 sm:text-[15px]">{data.description}</p>
            {data.doctors.length ? (
              <p className={`${motion.quietText} mt-[18px] flex items-center gap-1.5 text-[10px] sm:text-[11px]`}>
                <UsersRound aria-hidden="true" strokeWidth={1.7} className="size-[15px] shrink-0" />
                {data.doctors.length} {data.doctors.length === 1 ? 'specialist' : 'specialists'}
              </p>
            ) : null}
            <Button
              type="button"
              variant="link"
              className="mt-2 min-h-11 items-center gap-2.5 p-0 font-bold motion-reduce:transition-none"
              onClick={(event) => open({ type: 'about' }, event.currentTarget)}
            >
              Get to know the clinic <ArrowRight aria-hidden="true" strokeWidth={1.7} className="size-4 shrink-0" />
            </Button>
          </section>
        ) : null}
        {previewTreatments.length ? (
          <section className="border-t border-border pt-8">
            <p className="text-[10px] font-semibold tracking-widest text-primary uppercase">Find your next step</p>
            <Heading
              as="h2"
              size="h4"
              align="left"
              className="mt-2 text-[27px] leading-[1.2] text-secondary lg:text-[32px]"
            >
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
              variant="secondary"
              size="lg"
              className="mt-6 gap-3 rounded-full motion-reduce:transition-none"
              onClick={browseActions.showTreatments}
            >
              View all treatments <ArrowRight aria-hidden="true" strokeWidth={1.7} className="size-[17px] shrink-0" />
            </Button>
          </section>
        ) : null}
        {typeof overviewReviews === 'function' ? overviewReviews(browseActions) : overviewReviews}
        {data.doctors.length ? (
          <section className="border-t border-border pt-8">
            <p className="text-[10px] font-semibold tracking-widest text-primary uppercase">
              The people behind your care
            </p>
            <Heading
              as="h2"
              size="h4"
              align="left"
              className="mt-2 text-[27px] leading-[1.2] text-secondary lg:text-[32px]"
            >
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
              variant="secondary"
              size="lg"
              className="mt-6 gap-3 rounded-full motion-reduce:transition-none"
              onClick={browseActions.showDoctors}
            >
              Meet all doctors <ArrowRight aria-hidden="true" strokeWidth={1.7} className="size-[17px] shrink-0" />
            </Button>
          </section>
        ) : null}
        {data.trust.languages.length || data.trust.verification !== 'unverified' || data.trust.accreditations.length ? (
          <section className="border-t border-border pt-8">
            <p className="text-[10px] font-semibold tracking-widest text-primary uppercase">The practical details</p>
            <Heading
              as="h2"
              size="h4"
              align="left"
              className="mt-2 text-[27px] leading-[1.2] text-secondary lg:text-[32px]"
            >
              More about the clinic
            </Heading>
            <div className="mt-3 grid gap-x-7 min-[600px]:grid-cols-2">
              {data.trust.languages.length ? (
                <Button
                  type="button"
                  variant="ghost"
                  className="h-auto min-h-[88px] justify-start gap-3.5 rounded-none border-b border-border px-0 text-left whitespace-normal hover:bg-transparent motion-reduce:transition-none min-[600px]:min-h-[100px]"
                  onClick={(event) => open({ type: 'languages' }, event.currentTarget)}
                >
                  <Globe2 className="size-[21px] shrink-0 text-primary" strokeWidth={1.7} aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <strong className="block text-[13px] text-secondary">Languages</strong>
                    <span className={`${motion.quietText} mt-1 block text-[11px] font-normal`}>
                      {data.trust.languages.join(', ')}
                    </span>
                  </span>
                  <ChevronRight
                    className={`${motion.quietText} size-4 shrink-0`}
                    strokeWidth={1.7}
                    aria-hidden="true"
                  />
                </Button>
              ) : null}
              {data.trust.verification !== 'unverified' || data.trust.accreditations.length ? (
                <Button
                  type="button"
                  variant="ghost"
                  className="h-auto min-h-[88px] justify-start gap-3.5 rounded-none border-b border-border px-0 text-left whitespace-normal hover:bg-transparent motion-reduce:transition-none min-[600px]:min-h-[100px]"
                  onClick={(event) => open({ type: 'verification' }, event.currentTarget)}
                >
                  <ShieldCheck className="size-[21px] shrink-0 text-primary" strokeWidth={1.7} aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <strong className="block text-[13px] text-secondary">Verification</strong>
                    <span className={`${motion.quietText} mt-1 block text-[11px] font-normal capitalize`}>
                      {data.trust.verification}
                    </span>
                  </span>
                  <ChevronRight
                    className={`${motion.quietText} size-4 shrink-0`}
                    strokeWidth={1.7}
                    aria-hidden="true"
                  />
                </Button>
              ) : null}
            </div>
            <Button
              type="button"
              variant="link"
              className="mt-4 min-h-11 items-center gap-2.5 p-0 font-bold motion-reduce:transition-none"
              onClick={(event) => open({ type: 'about' }, event.currentTarget)}
            >
              All clinic information <ArrowRight aria-hidden="true" strokeWidth={1.7} className="size-4 shrink-0" />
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
          className={cn(
            motion.panel,
            'fixed inset-y-0 right-0 left-auto flex h-dvh max-h-dvh w-full translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden rounded-none border-0 p-0 sm:rounded-none',
            current?.destination.type === 'location'
              ? 'max-w-full min-[900px]:max-w-[min(1200px,calc(100vw-64px))]'
              : 'max-w-full min-[600px]:max-w-[min(720px,95vw)]',
          )}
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
          <header className="flex shrink-0 items-center gap-2 border-b border-border py-[18px] pr-[64px] pl-6 min-[600px]:pt-6 min-[600px]:pr-[72px] min-[600px]:pb-[22px] min-[600px]:pl-9">
            {stack.length > 1 ? (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Back"
                className={`${motion.softHover} -ml-4 size-11 shrink-0 rounded-full text-foreground hover:text-foreground motion-reduce:transition-none`}
                onClick={() => {
                  returnFocus.current = current?.opener || null
                  setStack(stack.slice(0, -1))
                }}
              >
                <ArrowLeft aria-hidden="true" strokeWidth={1.7} className="size-[22px]" />
              </Button>
            ) : null}
            <div className="min-w-0">
              <p
                className={`${motion.quietText} mb-[7px] text-[8px] leading-[1.5] font-bold tracking-[1px] [overflow-wrap:anywhere] uppercase min-[600px]:tracking-[2px]`}
              >
                {data.clinicName}
              </p>
              <DialogTitle
                ref={title}
                tabIndex={-1}
                aria-label={current?.destination.type === 'location' ? `Location of ${data.clinicName}` : undefined}
                className="text-left text-[22px] leading-[1.2] font-bold tracking-[-0.03em] [overflow-wrap:anywhere] text-secondary outline-none min-[600px]:text-[26px]"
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
              className={cn(
                'min-h-0 flex-1 [scrollbar-gutter:stable] overflow-x-hidden overflow-y-auto overscroll-contain px-6 pt-6 min-[600px]:px-9 min-[600px]:pt-[30px]',
                frame.destination.type === 'location'
                  ? 'pb-[calc(1.875rem+env(safe-area-inset-bottom))] min-[900px]:pb-[30px]'
                  : 'pb-[calc(2.25rem+env(safe-area-inset-bottom))] min-[600px]:pb-[50px]',
              )}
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
  const Icon = specialtyIcons.get(item.category ?? '') ?? Stethoscope
  return (
    <article>
      <Button
        type="button"
        variant="outline"
        className={`${motion.treatmentCard} flex h-full min-h-48 w-full flex-col items-start gap-1.5 rounded-2xl px-3.5 py-4 text-left whitespace-normal shadow-[0_8px_24px_rgb(0_78_165/0.08)] motion-safe:transition-colors motion-safe:duration-160 motion-reduce:transition-none sm:px-6 sm:py-6 ${selected ? 'border-primary/25 bg-primary/5 hover:bg-primary/5' : 'border-transparent bg-card'}`}
        onClick={(event) => onOpen(event.currentTarget)}
      >
        <span className="mb-2 flex size-10 items-center justify-center rounded-full border border-primary/30 text-primary sm:size-12">
          <Icon className="size-5 sm:size-6" aria-hidden="true" />
        </span>
        {item.category ? <span className="text-[10px] font-normal text-foreground/80">{item.category}</span> : null}
        <span className="max-w-full text-base leading-tight font-bold [overflow-wrap:anywhere] text-secondary sm:text-lg">
          {item.name}
        </span>
        {selected ? <span className="text-xs text-primary">Selected for your inquiry</span> : null}
        <span className="mt-auto flex w-full items-center justify-between gap-x-1 pt-4 sm:gap-x-2">
          {item.priceFrom != null ? (
            <span className="min-w-0 text-[10px] font-normal text-foreground/80 sm:text-xs">
              From{' '}
              <strong className="text-base leading-none font-bold whitespace-nowrap text-secondary sm:text-xl">
                {formatTreatmentPrice(item.priceFrom)}
              </strong>
            </span>
          ) : (
            <span />
          )}
          <span
            className={`${motion.treatmentArrow} flex size-7 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground sm:size-8`}
          >
            <ArrowRight aria-hidden="true" strokeWidth={1.7} className="size-[15px] min-[600px]:size-[18px]" />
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
      className={cn(
        compact
          ? 'grid grid-cols-[72px_minmax(0,1fr)] items-start gap-x-4 gap-y-1.5 border-b border-border px-3 py-4 first:border-t @min-[480px]:grid-cols-[80px_minmax(0,1fr)] @min-[480px]:gap-x-[18px] @min-[480px]:px-0 @min-[480px]:py-[18px]'
          : 'grid min-w-0 grid-cols-[6rem_minmax(0,1fr)] grid-rows-[1rem_auto] sm:grid-cols-[minmax(0,33%)_minmax(0,1fr)] sm:grid-rows-[1.25rem_auto]',
        compact && selected && 'bg-primary/5',
      )}
    >
      <button
        type="button"
        aria-label={`Open portrait of ${item.name}`}
        onClick={(event) => onOpen(event.currentTarget)}
        className={`group relative shrink-0 cursor-pointer overflow-hidden focus-visible:ring-2 focus-visible:ring-primary ${compact ? 'col-start-1 row-start-1 mt-0.5 aspect-[4/5] w-full rounded-xl' : 'z-20 col-start-1 row-span-2 row-start-1 aspect-[4/5] w-full min-w-0 self-start rounded-2xl sm:z-auto sm:aspect-square sm:max-h-[44cqw] sm:self-stretch'}`}
      >
        <Media
          htmlElement={null}
          src={item.image.src}
          alt=""
          fill
          imgClassName={`object-cover motion-safe:transition-transform motion-safe:duration-180 motion-safe:ease-in-out [@media(hover:hover)_and_(pointer:fine)]:motion-safe:group-hover:scale-[1.015] ${compact ? '' : 'object-top'}`}
          size={compact ? '80px' : '(min-width: 640px) 33vw, 96px'}
        />
      </button>
      <div
        className={cn(
          'relative min-w-0 motion-safe:transition-colors motion-safe:duration-160 motion-reduce:transition-none',
          compact
            ? 'contents @min-[480px]:col-start-2 @min-[480px]:row-start-1 @min-[480px]:grid @min-[480px]:content-start @min-[600px]:grid-cols-[minmax(0,1fr)_minmax(184px,36%)] @min-[600px]:gap-x-6'
            : 'z-10 col-span-2 col-start-1 row-start-2 flex flex-col rounded-2xl p-4 shadow-md sm:col-span-1 sm:col-start-2 sm:-ml-5 sm:p-6',
          !compact && (selected ? 'bg-[color-mix(in_oklab,var(--primary)_5%,var(--card))]' : 'bg-card'),
        )}
      >
        <div
          className={
            compact
              ? 'col-start-2 row-start-1 min-w-0 @min-[480px]:col-start-1'
              : 'ml-24 min-h-[5.25rem] sm:ml-0 sm:min-h-0'
          }
        >
          <Heading
            as="h3"
            size="h5"
            align="left"
            className={`leading-snug [overflow-wrap:anywhere] ${compact ? 'flex min-h-8 items-center text-[19px] text-secondary md:text-[19px] lg:text-[19px]' : 'text-xl text-secondary sm:flex sm:min-h-11 sm:items-center sm:text-2xl'}`}
          >
            <Button
              type="button"
              variant="ghost"
              size="clear"
              className={`${motion.detailName} max-w-full justify-start text-left whitespace-normal text-secondary hover:bg-transparent hover:underline hover:underline-offset-4 ${compact ? 'min-h-8' : 'min-h-11'}`}
              onClick={(event) => onOpen(event.currentTarget)}
            >
              {item.name}
            </Button>
          </Heading>
          {visibleSpecialty(item.specialty) ? (
            <p
              className={
                compact
                  ? 'text-sm [overflow-wrap:anywhere] text-secondary'
                  : 'mt-0.5 text-[15px] text-secondary sm:text-base'
              }
            >
              {visibleSpecialty(item.specialty)}
            </p>
          ) : null}
        </div>
        {item.qualifications?.length || item.yearsExperience != null || item.languages?.length ? (
          <div
            className={`[overflow-wrap:anywhere] ${compact ? 'col-span-full space-y-0.5 text-[13px] leading-relaxed text-foreground/75 @min-[480px]:col-span-1 @min-[480px]:col-start-1 @min-[480px]:mt-1' : 'mt-2 text-sm text-foreground/75 sm:mt-3 sm:space-y-1'}`}
          >
            {item.qualifications?.length || item.yearsExperience != null ? (
              <p>
                {[item.qualifications?.join(', '), item.yearsExperience != null ? `${item.yearsExperience} years` : '']
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            ) : null}
            {item.languages?.length ? <p>{item.languages.join(' · ')}</p> : null}
          </div>
        ) : null}
        <div
          className={
            compact
              ? 'col-span-full flex flex-col flex-wrap items-start @min-[370px]:flex-row @min-[370px]:items-center @min-[370px]:gap-x-[18px] @min-[480px]:pt-1 @min-[600px]:col-span-1 @min-[600px]:col-start-2 @min-[600px]:row-span-2 @min-[600px]:row-start-1 @min-[600px]:flex-col @min-[600px]:items-start @min-[600px]:gap-0 @min-[600px]:pt-0'
              : 'mt-auto flex flex-col items-start pt-1 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-x-5 sm:pt-4'
          }
        >
          <Button
            type="button"
            variant="link"
            className={`h-auto min-h-11 items-center p-0 font-bold ${compact ? 'gap-2 text-[13px]' : 'gap-2.5'}`}
            aria-label={`View profile for ${item.name}`}
            onClick={(event) => onOpen(event.currentTarget)}
          >
            View profile <ArrowRight className="size-[18px] shrink-0" strokeWidth={1.7} aria-hidden="true" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            className={cn(
              'min-h-11 px-0 text-left whitespace-normal motion-reduce:transition-none',
              'h-auto gap-1.5 py-0 text-[13px] font-normal hover:bg-transparent',
              selected ? 'text-foreground/75 hover:text-foreground/75' : 'text-secondary hover:underline',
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
  const currentPage = Math.min(page, Math.max(1, pages))
  const shown = inPanel ? filtered : filtered.slice((currentPage - 1) * 6, currentPage * 6)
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
        <Heading
          as="h2"
          size="h3"
          align="left"
          tabIndex={-1}
          className="text-[27px] leading-[1.2] text-secondary md:text-[32px] lg:text-[32px]"
        >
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
                  className="h-12 w-full appearance-none rounded-full border border-input bg-transparent pr-12 pl-12 text-sm font-normal text-secondary outline-primary placeholder:text-foreground/65 [&::-webkit-search-cancel-button]:hidden"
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
                  className="absolute top-0.5 right-1 size-11 rounded-full text-foreground hover:bg-transparent hover:text-foreground"
                  aria-label="Clear search"
                  onClick={() => {
                    setQuery('')
                    setPage(1)
                    setFilterCue(0)
                    searchRef.current?.focus({ preventScroll: true })
                  }}
                >
                  <X aria-hidden="true" strokeWidth={1.7} className="size-4" />
                </Button>
              ) : null}
            </div>
            <label className="relative w-full max-w-60 shrink-0 sm:w-48">
              <span className="sr-only">Filter by specialty</span>
              <SlidersHorizontal
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-foreground/75"
              />
              <select
                value={category}
                className="block h-12 w-full appearance-none rounded-full border border-input bg-transparent pr-9 pl-10 text-sm font-normal text-secondary outline-primary"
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
              <ChevronsUpDown
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 right-3 size-3.5 -translate-y-1/2 text-secondary"
              />
            </label>
          </div>
          <p
            ref={resultsRef}
            tabIndex={-1}
            role="status"
            className="mt-4 text-[11px] leading-relaxed text-foreground/80"
          >
            <span key={filterCue} className={filterCue ? `rounded ${motion.filterUpdated}` : undefined}>
              {filtered.length
                ? inPanel
                  ? filtered.length
                  : `${(currentPage - 1) * 6 + 1}–${Math.min(currentPage * 6, filtered.length)} of ${filtered.length}`
                : '0'}{' '}
              {label.toLowerCase()}
            </span>
          </p>
          {shown.length ? (
            <div className="@container mt-4">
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
                      <Heading
                        as="h3"
                        size="h6"
                        align="left"
                        className="mt-5 flex items-center gap-2 px-3 text-sm font-semibold text-foreground/80 md:text-sm lg:text-sm @min-[480px]:px-0"
                      >
                        <Stethoscope aria-hidden="true" className="size-4 shrink-0 text-primary" /> {item.category}
                      </Heading>
                    ) : null}
                    <article
                      className={`border-b border-border px-3 py-4 motion-safe:transition-colors motion-safe:duration-160 motion-reduce:transition-none @min-[480px]:min-h-[120px] @min-[480px]:px-0 @min-[480px]:py-[18px] ${selectedId === item.id ? 'bg-primary/5' : ''}`}
                    >
                      <div className="grid gap-y-1 @min-[480px]:grid-cols-[minmax(0,1fr)_auto] @min-[480px]:gap-x-5">
                        <div className="min-w-0">
                          <Heading
                            as={item.category ? 'h4' : 'h3'}
                            size="h5"
                            align="left"
                            className="mt-1 text-[19px] leading-tight break-words text-secondary md:text-[19px] lg:text-[19px]"
                          >
                            <Button
                              type="button"
                              variant="ghost"
                              size="clear"
                              className={`${motion.detailName} min-h-8 max-w-full justify-start text-left whitespace-normal text-secondary hover:bg-transparent hover:underline hover:underline-offset-4`}
                              onClick={(event) => onOpen(item.id, event.currentTarget)}
                            >
                              {item.name}
                            </Button>
                          </Heading>
                        </div>
                        {item.priceFrom != null ? (
                          <strong className="text-sm text-secondary @min-[480px]:pt-2 @min-[480px]:text-[15px]">
                            From {formatTreatmentPrice(item.priceFrom)}
                          </strong>
                        ) : null}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-6">
                        <Button
                          type="button"
                          variant="link"
                          className="h-auto min-h-11 items-center gap-2 p-0 text-[13px] font-bold"
                          aria-label={`Treatment details for ${item.name}`}
                          onClick={(event) => onOpen(item.id, event.currentTarget)}
                        >
                          Treatment details{' '}
                          <ArrowRight aria-hidden="true" strokeWidth={1.7} className="size-4 shrink-0" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          className="h-auto min-h-11 px-0 py-0 text-[13px] font-normal hover:bg-transparent motion-reduce:transition-none"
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
          {!inPanel ? (
            <ClinicProfilePagination
              page={currentPage}
              pageCount={pages}
              label={`${label} pages`}
              onChange={(nextPage) => {
                setPage(nextPage)
                requestAnimationFrame(() => resultsRef.current?.focus())
              }}
            />
          ) : null}
        </>
      )}
    </div>
  )
}
