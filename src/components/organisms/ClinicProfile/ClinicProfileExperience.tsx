'use client'

import { useClinicProfileCopy } from './clinicProfileCopy'
import * as React from 'react'
import {
  Accessibility,
  ArrowLeft,
  ArrowRight,
  Bone,
  ChevronRight,
  CircleCheck,
  Clock,
  Ear,
  Eye,
  ExternalLink,
  Globe2,
  MessageCircle,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  UsersRound,
  type LucideIcon,
} from 'lucide-react'
import { Button } from '@/components/atoms/button'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '@/components/atoms/dialog'
import { Heading } from '@/components/atoms/Heading'
import { UiLink } from '@/components/molecules/Link'
import { Media } from '@/components/molecules/Media'
import { clinicDetailWeekdays, type ClinicDetailTreatment } from '@/features/clinicDetail/contracts'
import { cn } from '@/utilities/ui'
import { ClinicProfile, type ClinicProfileProps } from './ClinicProfile'
import { ClinicMatchContext, useClinicMatches } from './ClinicMatchFilter'
import { ClinicProfileDirectory } from './ClinicProfileDirectory'
import { ClinicProfileDoctorCard } from './ClinicProfileDoctorCard'
import { clinicTabs, ClinicProfileTabs, type ClinicTab, useClinicProfileTabs } from './ClinicProfileTabs'
import motion from './ClinicProfileMotion.module.css'
import { selectTreatmentPreview, verificationTone, visibleSpecialty } from './clinicProfileDisplay'
import { ClinicProfileSectionHeading } from './ClinicProfileSectionHeading'
import { ClinicTreatmentPriceEstimate } from './ClinicTreatmentPriceEstimate'
import { ClinicOfferDetails } from './ClinicOfferDetails'

type BrowseAction = (event: React.MouseEvent<HTMLElement>) => void
type ClinicProfileBrowseActions = {
  showTreatments: BrowseAction
  showDoctors: BrowseAction
  showReviews: BrowseAction
  showPrivacy: BrowseAction
  openDetail: (type: 'doctor' | 'treatment', id: string, opener: HTMLElement) => void
}
type ProfileSlot = React.ReactNode | ((actions: ClinicProfileBrowseActions) => React.ReactNode)

export type ClinicProfileExperienceProps = Omit<
  ClinicProfileProps,
  'navigation' | 'children' | 'inquiryAside' | 'afterLocation' | 'showDescription'
> & {
  inquiryAside?: ProfileSlot
  afterLocation?: ProfileSlot
  overviewReviews?: ProfileSlot
  selectedDoctorId: string | null
  selectedTreatmentId: string | null
  onDoctorChange: (id: string | null) => void
  onTreatmentChange: (id: string | null) => void
  onInquiry?: () => void
  privacyPolicyHref?: string
  profileNotice?: React.ReactNode
  reviews?: React.ReactNode | ((actions: ClinicProfileBrowseActions & { inPanel: boolean }) => React.ReactNode)
  reviewSubmission?: React.ReactNode
}

type PanelDestination =
  | { type: 'doctor' | 'treatment'; id: string }
  | { type: 'doctors' | 'treatments'; matchId?: string }
  | {
      type:
        | 'about'
        | 'verification'
        | 'accreditations'
        | 'languages'
        | 'facilities'
        | 'openingHours'
        | 'location'
        | 'reviews'
        | 'privacy'
    }

type PanelFrame = { destination: PanelDestination; opener: HTMLElement; key: number }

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
  privacyPolicyHref = '/privacy-policy',
  profileNotice,
  reviews,
  reviewSubmission,
  overviewReviews,
  inquiryAside,
  afterLocation,
  ...profile
}: ClinicProfileExperienceProps) {
  const copy = useClinicProfileCopy()
  const LocationMap = profile.map.allowed ? profile.map.Component : null
  const id = React.useId()
  const { active, displayed, fade, anchor, activate } = useClinicProfileTabs(id)
  const [directoryEntry, setDirectoryEntry] = React.useState({ treatments: 0, doctors: 0, reviews: 0 })
  const [stack, setStack] = React.useState<PanelFrame[]>([])
  const returnFocus = React.useRef<HTMLElement | null>(null)
  const openTrigger = React.useRef<HTMLElement | null>(null)
  const title = React.useRef<HTMLHeadingElement>(null)
  const panelScroll = React.useRef<HTMLDivElement>(null)
  const panelScrollPositions = React.useRef(new Map<number, number>())
  const locationHeading = React.useRef<HTMLHeadingElement>(null)
  const pendingPanelSelection = React.useRef<(() => void) | null>(null)
  const goToInquiry = React.useRef(false)
  const nextKey = React.useRef(0)
  const current = stack.at(-1)
  const isDetailPanel =
    current?.destination.type === 'doctor' ||
    current?.destination.type === 'treatment' ||
    current?.destination.type === 'facilities'
  const selectedTreatment = data.treatments.find((item) => item.id === selectedTreatmentId)
  const matches = useClinicMatches(
    data.treatments,
    data.doctors.find((item) => item.id === selectedDoctorId),
    selectedTreatment,
  )
  const previewTreatments = selectTreatmentPreview(data.treatments, copy.locale)

  React.useLayoutEffect(() => {
    if (!current) return
    if (panelScroll.current) panelScroll.current.scrollTop = panelScrollPositions.current.get(current.key) ?? 0
    const opener = returnFocus.current
    returnFocus.current = null
    if (opener) {
      opener.focus({ preventScroll: true })
      opener.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' })
    } else {
      title.current?.focus({ preventScroll: true })
    }
  }, [current])

  const open = (destination: PanelDestination, opener: HTMLElement) => {
    if (!current) openTrigger.current = opener
    else if (panelScroll.current) panelScrollPositions.current.set(current.key, panelScroll.current.scrollTop)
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
    showPrivacy: (event) => open({ type: 'privacy' }, event.currentTarget),
    openDetail,
  }
  const reviewContent = (inPanel: boolean) =>
    typeof reviews === 'function' ? reviews({ ...browseActions, inPanel }) : reviews

  const selectFromPanel = (select: () => void) => {
    pendingPanelSelection.current = select
    setStack([])
  }

  const selectTreatmentAndInquire = (treatmentId: string) => {
    goToInquiry.current = Boolean(onInquiry)
    selectFromPanel(() => onTreatmentChange(treatmentId))
  }

  const titleFor = (destination: PanelDestination) => {
    switch (destination.type) {
      case 'treatments':
        return copy.treatments.find
      case 'doctors':
        return copy.doctors.find
      case 'reviews':
        return copy.reviews.experiences
      case 'about':
        return copy.overview.about
      case 'languages':
        return data.internationalCare?.length ? copy.support.panelTitle : copy.trust.clinicLanguages
      case 'openingHours':
        return copy.location.openingHours
      case 'facilities':
        return copy.facilities.title
      case 'verification':
        return copy.overview.findmydocVerification
      case 'accreditations':
        return copy.trust.accreditations
      case 'location':
        return data.arrival?.length ? copy.arrival.panelTitle : copy.location.panelTitle
      case 'privacy':
        return copy.privacy.title
      case 'treatment':
        return data.treatments.find((item) => item.id === destination.id)?.name || copy.form.treatment
      case 'doctor':
        return data.doctors.find((item) => item.id === destination.id)?.name || copy.doctors.profile
    }
  }

  const directory = (type: 'doctors' | 'treatments', inPanel = false) =>
    type === 'doctors' ? (
      <ClinicProfileDirectory
        type={type}
        items={data.doctors}
        selectedId={selectedDoctorId}
        inPanel={inPanel}
        onSelect={(itemId) => {
          if (inPanel) selectFromPanel(() => onDoctorChange(itemId))
          else onDoctorChange(itemId)
        }}
        onOpen={(itemId, element) => openDetail('doctor', itemId, element)}
      />
    ) : (
      <ClinicProfileDirectory
        type={type}
        items={data.treatments}
        selectedId={selectedTreatmentId}
        inPanel={inPanel}
        onSelect={(itemId) => {
          if (inPanel) selectFromPanel(() => onTreatmentChange(itemId))
          else onTreatmentChange(itemId)
        }}
        onOpen={(itemId, element) => openDetail('treatment', itemId, element)}
      />
    )

  const renderPanel = (destination: PanelDestination) => {
    switch (destination.type) {
      case 'treatments':
      case 'doctors':
        return destination.matchId ? (
          <MatchingDirectory data={data} type={destination.type} matchId={destination.matchId}>
            {directory(destination.type, true)}
          </MatchingDirectory>
        ) : (
          directory(destination.type, true)
        )
      case 'reviews':
        return reviewContent(true)
      case 'privacy':
        return (
          <div
            className={`${motion.quietText} space-y-5 text-sm leading-[1.8] [&_section]:space-y-2 [&_section]:border-t [&_section]:border-border [&_section]:pt-5`}
          >
            <p>{copy.privacy.intro}</p>
            <section>
              <Heading as="h3" size="h6" align="left" className="text-secondary">
                {copy.inquiry.heading}
              </Heading>
              <p>{copy.privacy.inquiry(data.clinicName)}</p>
            </section>
            <section>
              <Heading as="h3" size="h6" align="left" className="text-secondary">
                {copy.privacy.messages}
              </Heading>
              <p>{copy.privacy.messagesDescription}</p>
            </section>
            <section>
              <Heading as="h3" size="h6" align="left" className="text-secondary">
                {copy.privacy.choice}
              </Heading>
              <p>{copy.privacy.choiceDescription}</p>
            </section>
            <UiLink
              href={privacyPolicyHref}
              appearance="link"
              label={copy.privacy.policy}
              newTab
              className="h-auto min-h-11 justify-start gap-2.5 p-0 text-left font-bold whitespace-normal"
            >
              <span className="sr-only">{copy.privacy.policyNewTab}</span>
              <ExternalLink aria-hidden="true" strokeWidth={1.7} className="size-4 shrink-0" />
            </UiLink>
          </div>
        )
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
                <dt className="text-foreground/80">{copy.overview.listedSpecialists}</dt>
                <dd className="text-secondary">{copy.number(data.doctors.length)}</dd>
              </dl>
            ) : null}
            <div className="grid justify-items-start gap-4 border-t border-border pt-6">
              {data.trust.languages.length || data.internationalCare?.length ? (
                <Button
                  variant="link"
                  type="button"
                  className="min-h-11 p-0"
                  onClick={(event) => open({ type: 'languages' }, event.currentTarget)}
                >
                  {data.internationalCare?.length ? copy.support.panelTitle : copy.trust.clinicLanguages}{' '}
                  <ArrowRight aria-hidden="true" />
                </Button>
              ) : null}
              {data.trust.verification !== 'unverified' || data.trust.accreditations.length ? (
                <Button
                  variant="link"
                  type="button"
                  className="min-h-11 p-0"
                  onClick={(event) => open({ type: 'verification' }, event.currentTarget)}
                >
                  {copy.overview.verificationAndAccreditations} <ArrowRight aria-hidden="true" />
                </Button>
              ) : null}
              {data.openingHours ? (
                <Button
                  variant="link"
                  type="button"
                  className="min-h-11 p-0"
                  onClick={(event) => open({ type: 'openingHours' }, event.currentTarget)}
                >
                  {copy.location.openingHours} <ArrowRight aria-hidden="true" />
                </Button>
              ) : null}
              {data.facilities?.length ? (
                <Button
                  type="button"
                  variant="link"
                  className="h-auto min-h-11 p-0 text-left whitespace-normal"
                  onClick={(event) => open({ type: 'facilities' }, event.currentTarget)}
                >
                  {copy.facilities.title} <ArrowRight aria-hidden="true" />
                </Button>
              ) : null}
            </div>
          </div>
        )
      case 'facilities': {
        if (!data.facilities?.length) return null
        return (
          <div className="space-y-6">
            <p className={`${motion.quietText} text-sm leading-[1.8] min-[600px]:text-base`}>{copy.facilities.intro}</p>
            <dl className="divide-y divide-border text-xs leading-[1.8] [overflow-wrap:anywhere] min-[600px]:text-[13px]">
              {data.facilities.map(({ label, value }) => (
                <div
                  key={label}
                  className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] gap-x-[15px] py-3.5 first:pt-0 last:pb-0 min-[600px]:gap-x-6"
                >
                  <dt className={motion.quietText}>{label}</dt>
                  <dd className="font-medium text-secondary">{value}</dd>
                </div>
              ))}
            </dl>
            {onInquiry && (data.treatments.length > 0 || data.doctors.length > 0) ? (
              <>
                <p className={`${motion.quietText} text-sm leading-[1.8]`}>{copy.facilities.note}</p>
                <div className="border-t border-border pt-6">
                  <Button
                    shape="pill"
                    type="button"
                    className={`${motion.primaryAction} h-auto min-h-[46px] w-full gap-3 text-xs font-bold whitespace-normal motion-reduce:transition-none`}
                    onClick={() => {
                      goToInquiry.current = true
                      setStack([])
                    }}
                  >
                    {copy.facilities.action}{' '}
                    <ArrowRight aria-hidden="true" strokeWidth={1.7} className="size-4 shrink-0" />
                  </Button>
                </div>
              </>
            ) : null}
          </div>
        )
      }
      case 'openingHours': {
        const hours = data.openingHours
        if (!hours) return null
        return (
          <div className="space-y-4">
            <p className={`${motion.quietText} text-sm leading-relaxed`}>{copy.location.hoursHint}</p>
            <dl className="divide-y divide-border text-sm">
              {clinicDetailWeekdays.map((weekday) => {
                const day = hours[weekday]
                return (
                  <div key={weekday} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-3">
                    <dt className="font-medium text-secondary">{copy.weekdays[weekday]}</dt>
                    {day.isClosed ? (
                      <dd className={motion.quietText}>{copy.location.closed}</dd>
                    ) : (
                      <dd className="text-secondary tabular-nums">
                        {copy.location.hoursRange(
                          day.opensAt,
                          day.closesAt,
                          (text) => (
                            <time dateTime={day.opensAt}>{text}</time>
                          ),
                          (text) => (
                            <time dateTime={day.closesAt}>{text}</time>
                          ),
                        )}
                      </dd>
                    )}
                  </div>
                )
              })}
            </dl>
          </div>
        )
      }
      case 'languages':
        return (
          <div className="space-y-6">
            {data.trust.languages.length ? (
              <>
                <p className={`${motion.quietText} text-sm leading-[1.8] min-[600px]:text-base`}>
                  {copy.overview.languagesHelp}
                </p>
                <dl className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] gap-x-[15px] text-xs leading-[1.8] [overflow-wrap:anywhere] min-[600px]:gap-x-6 min-[600px]:text-[13px]">
                  <dt className={motion.quietText}>{copy.overview.supportedClinicLanguages}</dt>
                  <dd className="font-medium text-secondary">{data.trust.languages.join(', ')}</dd>
                </dl>
              </>
            ) : null}
            {data.internationalCare?.length ? (
              <section className="space-y-4 border-t border-border pt-6 first:border-0 first:pt-0">
                <Heading as="h3" size="h6" align="left" className="text-secondary">
                  {copy.support.heading}
                </Heading>
                <dl className="divide-y divide-border text-xs leading-[1.8] [overflow-wrap:anywhere] min-[600px]:text-[13px]">
                  {data.internationalCare.map(({ label, value }) => (
                    <div
                      key={label}
                      className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] gap-x-[15px] py-3.5 first:pt-0 last:pb-0 min-[600px]:gap-x-6"
                    >
                      <dt className={motion.quietText}>{label}</dt>
                      <dd className="font-medium whitespace-pre-line text-secondary">{value}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            ) : null}
            {data.doctors.some((item) => item.languages?.length) ? (
              <div className="space-y-4 border-t border-border pt-6">
                <p className={`${motion.quietText} text-sm leading-[1.8]`}>{copy.overview.doctorLanguagesHelp}</p>
                <Button
                  variant="link"
                  type="button"
                  className="h-auto min-h-11 items-center justify-start gap-2.5 p-0 text-left font-bold whitespace-normal motion-reduce:transition-none"
                  onClick={browseActions.showDoctors}
                >
                  {copy.overview.findDoctorByLanguage}{' '}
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
                    {copy.trust[status]}
                  </strong>
                  <span className={`${motion.quietText} block text-xs leading-[1.8]`}>
                    {copy.overview.findmydocVerification}
                  </span>
                </span>
              </div>
            ) : (
              <p className="text-lg font-bold text-secondary">{copy.trust.notVerified}</p>
            )}
            <p className={`${motion.quietText} text-sm leading-[1.8]`}>{copy.overview.verificationHelp}</p>
            {data.trust.accreditations.length ? (
              <div className="border-t border-border pt-6">
                <Button
                  type="button"
                  variant="link"
                  className="h-auto min-h-11 items-center justify-start gap-2.5 p-0 text-left font-bold whitespace-normal motion-reduce:transition-none"
                  onClick={(event) => open({ type: 'accreditations' }, event.currentTarget)}
                >
                  {copy.overview.exploreAccreditations}{' '}
                  <ArrowRight aria-hidden="true" strokeWidth={1.7} className="size-4 shrink-0" />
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
          <div
            className={cn(
              'flex min-w-0 flex-col gap-5 min-[900px]:min-h-full min-[900px]:gap-6',
              data.arrival?.length &&
                LocationMap &&
                data.location.coordinates &&
                'min-[900px]:grid min-[900px]:grid-cols-[minmax(0,1fr)_260px] min-[900px]:grid-rows-[auto_1fr_auto]',
            )}
          >
            {data.location.fullAddress ? (
              <p className={`${motion.quietText} text-sm leading-[1.8] [overflow-wrap:anywhere]`}>
                {data.location.fullAddress}
              </p>
            ) : null}
            {LocationMap && data.location.coordinates ? (
              <LocationMap
                coordinates={data.location.coordinates}
                clinicName={data.clinicName}
                className="h-[clamp(360px,46dvh,400px)] w-[calc(100%+3rem)] shrink-0 self-center rounded-none min-[600px]:w-[calc(100%+4.5rem)] min-[900px]:col-start-1 min-[900px]:row-span-3 min-[900px]:row-start-1 min-[900px]:h-auto min-[900px]:min-h-64 min-[900px]:w-full min-[900px]:flex-1 min-[900px]:self-stretch min-[900px]:rounded-3xl"
              />
            ) : (
              <p className={`${motion.quietText} text-sm leading-[1.8]`}>
                {profile.map.allowed ? copy.location.previewUnavailable : copy.location.consentPlaceholder}
              </p>
            )}
            {data.arrival?.length ? (
              <section className="space-y-4 min-[900px]:border-t min-[900px]:border-border min-[900px]:pt-6">
                <Heading as="h3" size="h6" align="left" className="text-secondary">
                  {copy.arrival.heading}
                </Heading>
                <dl className="space-y-5 text-sm leading-[1.8] [overflow-wrap:anywhere]">
                  {data.arrival.map(({ label, value }) => (
                    <div key={label}>
                      <dt className={motion.quietText}>{label}</dt>
                      <dd className="whitespace-pre-line text-secondary">{value}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            ) : null}
            {profile.locationActions}
          </div>
        )
      case 'treatment': {
        const item = data.treatments.find((treatment) => treatment.id === destination.id)
        if (!item) return null
        const doctors = data.doctors.filter((doctor) => item.doctorIds?.includes(doctor.id))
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
                  <ClinicTreatmentPriceEstimate
                    value={item.priceFrom}
                    amountClassName="text-3xl font-bold tracking-tight sm:text-4xl"
                  />
                ) : null}
              </div>
            ) : null}
            {item.offerDetails ? <ClinicOfferDetails details={item.offerDetails} /> : null}
            <RelatedClinicDetails
              title={copy.doctors.team}
              items={doctors.map((doctor) => ({
                id: doctor.id,
                name: doctor.name,
                detail: [
                  visibleSpecialty(doctor.specialty),
                  doctor.yearsExperience != null ? copy.doctors.years(doctor.yearsExperience) : undefined,
                ]
                  .filter(Boolean)
                  .join(' · '),
                image: doctor.image,
                selectionLabel: doctor.id === selectedDoctorId ? copy.inquiry.selected : undefined,
              }))}
              onOpen={(id, opener) => openDetail('doctor', id, opener)}
            />
            <div
              className={`grid justify-items-start gap-3 ${item.category || item.priceFrom != null || doctors.length ? 'border-t border-border pt-6' : ''}`}
            >
              <Button
                shape="pill"
                type="button"
                className={`${motion.primaryAction} min-h-11 w-full gap-3 text-xs font-bold whitespace-normal motion-reduce:transition-none sm:text-sm`}
                onClick={() => selectTreatmentAndInquire(item.id)}
              >
                {copy.inquiry.chooseTreatmentAndInquire}{' '}
                <ArrowRight aria-hidden="true" strokeWidth={1.7} className="size-[17px] shrink-0" />
              </Button>
              {item.comparisonLink ? (
                <UiLink
                  href={item.comparisonLink.href}
                  label={copy.treatments.comparisonAction}
                  ariaLabel={copy.treatments.comparisonActionFor(item.name)}
                  variant="content"
                  className="inline-flex min-h-11 items-center gap-2 text-left text-xs font-semibold whitespace-normal"
                >
                  <ExternalLink aria-hidden="true" className="size-4" />
                </UiLink>
              ) : null}
            </div>
          </div>
        )
      }
      case 'doctor': {
        const item = data.doctors.find((doctor) => doctor.id === destination.id)
        if (!item) return null
        const conflict = selectedTreatment && !matches.doctor?.matches(item.id)
        const treatments = data.treatments.filter((treatment) => treatment.doctorIds?.includes(item.id))
        return (
          <div className="space-y-6 sm:space-y-7">
            <div className="flex items-center gap-[18px] sm:gap-6">
              <div className="relative h-[120px] w-[90px] shrink-0 overflow-hidden rounded-2xl sm:h-[150px] sm:w-[120px]">
                <Media
                  htmlElement={null}
                  src={item.image.src}
                  alt={item.image.alt}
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
                {item.yearsExperience != null ? <p>{copy.doctors.experience(item.yearsExperience)}</p> : null}
                {item.languages?.length ? (
                  <p className="flex items-start gap-1.5">
                    <Globe2 className="size-3.5 shrink-0" aria-hidden="true" />
                    <span>{item.languages.join(', ')}</span>
                  </p>
                ) : null}
              </div>
            </div>
            {conflict ? (
              <div className="grid gap-3">
                <p className="flex items-start gap-3 rounded-2xl bg-amber-50 p-4 text-sm leading-relaxed [overflow-wrap:anywhere] text-amber-950">
                  <MessageCircle className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
                  {copy.directory.doctorConflict(item.name, selectedTreatment.name)}
                </p>
                <div className="grid gap-2 sm:grid-cols-2">
                  <Button
                    type="button"
                    shape="pill"
                    className="h-auto min-h-12 whitespace-normal"
                    onClick={(event) => open({ type: 'treatments', matchId: item.id }, event.currentTarget)}
                  >
                    {copy.inquiry.changeTreatment}
                    <ArrowRight aria-hidden="true" />
                  </Button>
                  <Button
                    type="button"
                    shape="pill"
                    variant="outline"
                    className="h-auto min-h-12 whitespace-normal"
                    onClick={(event) => open({ type: 'doctors', matchId: selectedTreatment.id }, event.currentTarget)}
                  >
                    {copy.directory.showMatchingDoctors}
                  </Button>
                </div>
              </div>
            ) : null}
            {item.description ? (
              <p className="text-sm leading-[1.8] text-foreground/75 sm:text-base">{item.description}</p>
            ) : null}
            <RelatedClinicDetails
              title={copy.treatments.offered}
              items={treatments.map((treatment) => ({
                id: treatment.id,
                name: treatment.name,
                detail: treatment.priceFrom != null ? copy.treatmentsPrice(treatment.priceFrom) : undefined,
              }))}
              onOpen={(id, opener) => openDetail('treatment', id, opener)}
            />
            {!conflict && (
              <div className="border-t border-border pt-6">
                {selectedDoctorId === item.id ? (
                  <p className="flex min-h-11 items-center gap-2 text-[13px] text-foreground/75">
                    <CircleCheck className="size-4 shrink-0" aria-hidden="true" />
                    {copy.inquiry.selected}
                  </p>
                ) : (
                  <Button
                    shape="pill"
                    type="button"
                    className={`${motion.primaryAction} min-h-11 w-full gap-3 text-xs font-bold whitespace-normal motion-reduce:transition-none sm:text-sm`}
                    onClick={() => selectFromPanel(() => onDoctorChange(item.id))}
                  >
                    {copy.inquiry.chooseFor}{' '}
                    <ArrowRight aria-hidden="true" strokeWidth={1.7} className="size-[17px] shrink-0" />
                  </Button>
                )}
              </div>
            )}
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
    if (tab === 'reviews') {
      return (
        <div className="space-y-8">
          {reviewContent(false)}
          {reviewSubmission}
        </div>
      )
    }
    return (
      <div className="space-y-10 sm:space-y-12">
        {data.description ? (
          <section>
            <Heading as="h2" size="h4" align="left" className="text-[26px] leading-[1.2] text-secondary lg:text-[32px]">
              {copy.overview.aboutFor(data.clinicName)}
            </Heading>
            <p className="mt-4 text-sm leading-[1.8] text-foreground/75 sm:text-[15px]">{data.description}</p>
            {data.doctors.length ? (
              <p className={`${motion.quietText} mt-[18px] flex items-center gap-1.5 text-[10px] sm:text-[11px]`}>
                <UsersRound aria-hidden="true" strokeWidth={1.7} className="size-[15px] shrink-0" />
                {copy.overview.specialistCount(data.doctors.length)}
              </p>
            ) : null}
            <Button
              type="button"
              variant="link"
              className="mt-2 min-h-11 items-center gap-2.5 p-0 font-bold motion-reduce:transition-none"
              onClick={(event) => open({ type: 'about' }, event.currentTarget)}
            >
              {copy.overview.explore} <ArrowRight aria-hidden="true" strokeWidth={1.7} className="size-4 shrink-0" />
            </Button>
          </section>
        ) : null}
        {previewTreatments.length ? (
          <section className="border-t border-border pt-8">
            <ClinicProfileSectionHeading label={copy.treatments.teaser}>
              {copy.treatments.heading}
            </ClinicProfileSectionHeading>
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
              shape="pill"
              type="button"
              variant="secondary"
              size="lg"
              className="mt-6 h-auto min-h-12 max-w-full gap-3 whitespace-normal motion-reduce:transition-none"
              onClick={browseActions.showTreatments}
            >
              {previewTreatments.length === data.treatments.length
                ? copy.treatments.choose
                : copy.treatments.viewAllCount(data.treatments.length)}{' '}
              <ArrowRight aria-hidden="true" strokeWidth={1.7} className="size-[17px] shrink-0" />
            </Button>
          </section>
        ) : null}
        {typeof overviewReviews === 'function' ? overviewReviews(browseActions) : overviewReviews}
        {data.doctors.length ? (
          <section className="border-t border-border pt-8">
            <ClinicProfileSectionHeading label={copy.doctors.teaser}>
              {copy.doctors.heading}
            </ClinicProfileSectionHeading>
            <div className="@container mt-5 grid gap-6 sm:gap-7">
              {data.doctors.slice(0, 3).map((item) => (
                <ClinicProfileDoctorCard
                  key={item.id}
                  item={item}
                  incompatible={matches.doctor && !matches.doctor.matches(item.id)}
                  selected={selectedDoctorId === item.id}
                  onOpen={(element) => openDetail('doctor', item.id, element)}
                  onSelect={() => onDoctorChange(item.id)}
                />
              ))}
            </div>
            <Button
              shape="pill"
              type="button"
              variant="secondary"
              size="lg"
              className="mt-6 h-auto min-h-12 max-w-full gap-3 whitespace-normal motion-reduce:transition-none"
              onClick={browseActions.showDoctors}
            >
              {copy.doctors.viewAll}{' '}
              <ArrowRight aria-hidden="true" strokeWidth={1.7} className="size-[17px] shrink-0" />
            </Button>
          </section>
        ) : null}
        {data.trust.languages.length ||
        data.internationalCare?.length ||
        data.trust.verification !== 'unverified' ||
        data.trust.accreditations.length ||
        data.facilities?.length ||
        data.openingHours ? (
          <section className="border-t border-border pt-8">
            <ClinicProfileSectionHeading label={copy.overview.practicalDetails}>
              {copy.overview.moreAbout}
            </ClinicProfileSectionHeading>
            <div className="mt-3 grid gap-x-7 min-[600px]:grid-cols-2">
              {data.trust.languages.length || data.internationalCare?.length ? (
                <PracticalDetail
                  icon={Globe2}
                  label={copy.overview.shortLanguages}
                  subtitle={data.trust.languages.join(', ') || copy.support.heading}
                  onClick={(event) => open({ type: 'languages' }, event.currentTarget)}
                />
              ) : null}
              {data.openingHours ? (
                <PracticalDetail
                  icon={Clock}
                  label={copy.location.openingHours}
                  subtitle={copy.location.localTime}
                  onClick={(event) => open({ type: 'openingHours' }, event.currentTarget)}
                />
              ) : null}
              {data.trust.verification !== 'unverified' || data.trust.accreditations.length ? (
                <PracticalDetail
                  icon={ShieldCheck}
                  label={copy.trust.verification}
                  subtitle={
                    <span className="capitalize">
                      {data.trust.verification === 'unverified'
                        ? copy.trust.notVerified
                        : copy.trust[data.trust.verification]}
                    </span>
                  }
                  onClick={(event) => open({ type: 'verification' }, event.currentTarget)}
                />
              ) : null}
              {data.facilities?.length ? (
                <PracticalDetail
                  icon={Accessibility}
                  label={copy.facilities.label}
                  subtitle={copy.facilities.subtitle}
                  onClick={(event) => open({ type: 'facilities' }, event.currentTarget)}
                />
              ) : null}
            </div>
            <Button
              type="button"
              variant="link"
              className="mt-4 min-h-11 items-center gap-2.5 p-0 font-bold motion-reduce:transition-none"
              onClick={(event) => open({ type: 'about' }, event.currentTarget)}
            >
              {copy.overview.allInformation}{' '}
              <ArrowRight aria-hidden="true" strokeWidth={1.7} className="size-4 shrink-0" />
            </Button>
          </section>
        ) : null}
      </div>
    )
  }

  const panelHeading = (
    <header
      className={cn(
        motion.panelHeading,
        'flex shrink-0 items-center border-b border-border py-[18px] pr-[64px] pl-6 min-[600px]:pt-6 min-[600px]:pr-[72px] min-[600px]:pb-[22px] min-[600px]:pl-9',
        isDetailPanel && 'relative',
        stack.length > 1 && [motion.panelHeadingWithBack, 'pl-[60px] min-[600px]:pl-[72px]'],
      )}
    >
      <div className={cn(motion.panelHeadingCopy, 'min-w-0')}>
        <p
          className={`${motion.panelClinicName} ${motion.quietText} mb-[7px] text-[8px] leading-[1.5] font-bold tracking-[1px] [overflow-wrap:anywhere] uppercase min-[600px]:tracking-[2px]`}
        >
          {data.clinicName}
        </p>
        <DialogTitle
          ref={title}
          tabIndex={-1}
          aria-label={current?.destination.type === 'location' ? copy.location.titleFor(data.clinicName) : undefined}
          className={cn(
            motion.panelTitle,
            'text-left text-[22px] leading-[1.2] font-bold tracking-[-0.03em] [overflow-wrap:anywhere] text-secondary outline-none min-[600px]:text-[26px]',
          )}
        >
          {current ? titleFor(current.destination) : null}
        </DialogTitle>
        <DialogDescription className="sr-only">{copy.overview.profileInformation}</DialogDescription>
      </div>
      {isDetailPanel ? <DialogClose className={motion.panelClose} label={copy.location.closeDialog} /> : null}
    </header>
  )

  return (
    <ClinicMatchContext value={matches}>
      <ClinicProfile
        profileNotice={profileNotice}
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
          closeLabel={copy.location.closeDialog}
          showCloseButton={!isDetailPanel}
          aria-modal="true"
          className={cn(
            motion.panel,
            isDetailPanel && motion.detailPanel,
            'fixed inset-y-0 right-0 left-auto flex h-dvh max-h-dvh w-full translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden rounded-none border-0 p-0 transition-none sm:rounded-none',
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
            panelScrollPositions.current.clear()
            const select = pendingPanelSelection.current
            pendingPanelSelection.current = null
            select?.()
            if (goToInquiry.current) {
              goToInquiry.current = false
              onInquiry?.()
            } else {
              openTrigger.current?.focus({ preventScroll: true })
            }
          }}
        >
          {!isDetailPanel ? <div aria-hidden="true" className={motion.panelToolbar} /> : null}
          {stack.length > 1 ? (
            <Button
              shape="pill"
              type="button"
              variant="ghost"
              size="icon"
              aria-label={copy.overview.back}
              className={`${motion.panelBack} ${motion.softHover} absolute top-[18px] left-2 z-10 size-11 bg-background text-foreground hover:text-foreground motion-reduce:transition-none min-[600px]:top-[26px] min-[600px]:left-5`}
              onClick={() => {
                returnFocus.current = current?.opener || null
                if (current) panelScrollPositions.current.delete(current.key)
                setStack(stack.slice(0, -1))
              }}
            >
              <ArrowLeft aria-hidden="true" strokeWidth={1.7} className="size-[22px]" />
            </Button>
          ) : null}
          {isDetailPanel ? panelHeading : null}
          <div
            ref={panelScroll}
            className="flex min-h-0 flex-1 scroll-py-1 flex-col overflow-x-hidden overflow-y-auto overscroll-contain"
          >
            {!isDetailPanel ? panelHeading : null}
            {stack.map((frame) => (
              <div
                key={frame.key}
                data-review-scroll={frame.destination.type === 'reviews' ? true : undefined}
                hidden={frame !== current}
                className={cn(
                  motion.panelBody,
                  'min-h-24 flex-1 scroll-py-1 [scrollbar-gutter:stable] overflow-x-hidden overflow-y-auto px-6 pt-6 min-[600px]:px-9 min-[600px]:pt-[30px]',
                  frame.destination.type === 'location'
                    ? 'pb-[calc(1.875rem+env(safe-area-inset-bottom))] min-[900px]:pb-[30px]'
                    : 'pb-[calc(2.25rem+env(safe-area-inset-bottom))] min-[600px]:pb-[50px]',
                )}
              >
                {renderPanel(frame.destination)}
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </ClinicMatchContext>
  )
}

function MatchingDirectory({
  data,
  type,
  matchId,
  children,
}: {
  data: ClinicProfileExperienceProps['data']
  type: 'doctors' | 'treatments'
  matchId: string
  children: React.ReactNode
}) {
  const matches = useClinicMatches(
    data.treatments,
    type === 'treatments' ? data.doctors.find((item) => item.id === matchId) : undefined,
    type === 'doctors' ? data.treatments.find((item) => item.id === matchId) : undefined,
  )
  return <ClinicMatchContext value={matches}>{children}</ClinicMatchContext>
}

function RelatedClinicDetails({
  title,
  items,
  onOpen,
}: {
  title: string
  items: { id: string; name: string; detail?: string; image?: { src: string }; selectionLabel?: string }[]
  onOpen: (id: string, opener: HTMLElement) => void
}) {
  if (!items.length) return null

  return (
    <section className="space-y-1 border-t border-border pt-5">
      <Heading as="h3" size="h5" align="left" variant="navy" className="lg:text-xl">
        {title}
      </Heading>
      <ul className="divide-y divide-border">
        {items.map((item) => (
          <li key={item.id}>
            <Button
              type="button"
              variant="ghost"
              size="clear"
              aria-haspopup="dialog"
              className="h-auto min-h-11 w-full justify-start gap-3 rounded-none py-2.5 text-left whitespace-normal hover:bg-primary/5"
              onClick={(event) => onOpen(item.id, event.currentTarget)}
            >
              {item.image ? (
                <span className="relative size-12 shrink-0 overflow-hidden rounded-lg bg-muted">
                  <Media
                    htmlElement={null}
                    src={item.image.src}
                    alt=""
                    fill
                    size="48px"
                    imgClassName="object-cover object-top"
                  />
                </span>
              ) : null}
              <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                <strong className="block text-sm text-secondary">{item.name}</strong>
                {item.detail ? (
                  <span className="block text-xs leading-normal text-supporting-foreground">{item.detail}</span>
                ) : null}
                {item.selectionLabel ? (
                  <span
                    data-testid="inquiry-selection-marker"
                    className="mt-1 flex items-start gap-1.5 text-xs leading-normal text-primary-hover"
                  >
                    <CircleCheck aria-hidden="true" className="size-4 shrink-0" />
                    {item.selectionLabel}
                  </span>
                ) : null}
              </span>
              <ChevronRight aria-hidden="true" strokeWidth={1.7} className={`${motion.quietText} size-4 shrink-0`} />
            </Button>
          </li>
        ))}
      </ul>
    </section>
  )
}

function PracticalDetail({
  icon: Icon,
  label,
  subtitle,
  onClick,
}: {
  icon: LucideIcon
  label: string
  subtitle: React.ReactNode
  onClick: React.MouseEventHandler<HTMLButtonElement>
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      aria-haspopup="dialog"
      className="h-auto min-h-[88px] justify-start gap-3.5 rounded-none border-b border-border px-0 text-left whitespace-normal hover:bg-transparent motion-reduce:transition-none min-[600px]:min-h-[100px]"
      onClick={onClick}
    >
      <Icon className="size-[21px] shrink-0 text-primary" strokeWidth={1.7} aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <strong className="block text-[13px] text-secondary">{label}</strong>
        <span className={`${motion.quietText} mt-1 block text-[11px] font-normal`}>{subtitle}</span>
      </span>
      <ChevronRight className={`${motion.quietText} size-4 shrink-0`} strokeWidth={1.7} aria-hidden="true" />
    </Button>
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
  const copy = useClinicProfileCopy()
  return (
    <article>
      <Button
        type="button"
        variant="outline"
        className={`${motion.treatmentCard} flex h-full min-h-48 w-full flex-col items-start gap-0 rounded-[20px] px-3.5 py-[17px] text-left whitespace-normal shadow-[0_8px_24px_rgb(0_78_165/0.08)] motion-safe:transition-colors motion-safe:duration-160 motion-reduce:transition-none min-[600px]:p-6 ${selected ? 'border-primary/25 bg-primary/5 hover:bg-primary/5' : 'border-transparent bg-card'}`}
        onClick={(event) => onOpen(event.currentTarget)}
      >
        <span className="mb-3.5 flex size-10 items-center justify-center rounded-full border border-primary/30 text-primary min-[600px]:mb-4 min-[600px]:size-[50px]">
          <Icon className="size-5 min-[600px]:size-6" aria-hidden="true" />
        </span>
        {item.category ? (
          <span className="mb-1.5 max-w-full text-[9px] font-normal [overflow-wrap:anywhere] hyphens-auto text-foreground/80 min-[600px]:text-[10px]">
            {item.category}
          </span>
        ) : null}
        <span className="max-w-full text-[15px] leading-[1.3] font-bold text-balance [overflow-wrap:anywhere] hyphens-auto text-secondary min-[375px]:text-base min-[600px]:text-[19px]">
          {item.name}
        </span>
        {item.offerDetails?.summary ? (
          <span
            className={`${motion.quietText} mt-2.5 hidden max-w-full text-xs leading-[1.6] font-normal [overflow-wrap:anywhere] min-[600px]:line-clamp-3`}
          >
            {item.offerDetails.summary}
          </span>
        ) : null}
        {selected ? <span className="mt-1.5 text-xs text-primary">{copy.inquiry.selected}</span> : null}
        <span className="mt-auto flex w-full flex-wrap items-center justify-between gap-1.5 pt-[22px] min-[600px]:gap-4 min-[600px]:pt-5">
          {item.priceFrom != null ? (
            <strong className="max-w-full min-w-0 indent-[3px] text-[17px] leading-[1.6] font-bold [overflow-wrap:anywhere] text-secondary min-[600px]:text-[19px]">
              {copy.treatmentsPrice(item.priceFrom)}
            </strong>
          ) : (
            <span />
          )}
          <span
            className={`${motion.treatmentArrow} flex size-[27px] shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground min-[600px]:size-8`}
          >
            <ArrowRight aria-hidden="true" strokeWidth={1.7} className="size-[15px] min-[600px]:size-[18px]" />
          </span>
        </span>
      </Button>
    </article>
  )
}
