'use client'

import { ArrowRight, Check } from 'lucide-react'
import { Button } from '@/components/atoms/button'
import { Heading } from '@/components/atoms/Heading'
import { Media } from '@/components/molecules/Media'
import type { ClinicDetailDoctor } from '@/features/clinicDetail/contracts'
import { cn } from '@/utilities/ui'
import motion from './ClinicProfileMotion.module.css'
import { useClinicProfileCopy } from './clinicProfileCopy'
import { visibleSpecialty } from './clinicProfileDisplay'

export function ClinicProfileDoctorCard({
  item,
  selected,
  incompatible,
  compact = false,
  onOpen,
  onSelect,
}: {
  item: ClinicDetailDoctor
  selected: boolean
  incompatible?: boolean
  compact?: boolean
  onOpen: (element: HTMLElement) => void
  onSelect: () => void
}) {
  const copy = useClinicProfileCopy()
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
        aria-label={copy.doctors.openPortrait(item.name)}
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
                {[
                  item.qualifications?.join(', '),
                  item.yearsExperience != null ? copy.doctors.years(item.yearsExperience) : '',
                ]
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
            aria-label={copy.doctors.viewProfileFor(item.name)}
            onClick={(event) => onOpen(event.currentTarget)}
          >
            {copy.doctors.viewProfile}{' '}
            <ArrowRight className="size-[18px] shrink-0" strokeWidth={1.7} aria-hidden="true" />
          </Button>
          {incompatible ? (
            <p className="max-w-56 py-2 text-xs leading-relaxed text-foreground/80">
              {copy.directory.incompatibleDoctor}
            </p>
          ) : (
            <Button
              type="button"
              variant="ghost"
              className={cn(
                'min-h-11 px-0 text-left whitespace-normal motion-reduce:transition-none',
                'h-auto gap-1.5 py-0 text-[13px] font-normal hover:bg-transparent',
                selected ? 'text-foreground/75 hover:text-foreground/75' : 'text-secondary hover:underline',
              )}
              aria-label={selected ? copy.inquiry.selectedFor(item.name) : copy.inquiry.chooseForName(item.name)}
              aria-pressed={selected}
              onClick={onSelect}
            >
              {selected ? (
                <>
                  <Check className={compact ? undefined : 'size-4 shrink-0'} aria-hidden="true" />
                  {copy.inquiry.selected}
                </>
              ) : (
                copy.inquiry.chooseFor
              )}
            </Button>
          )}
        </div>
      </div>
    </article>
  )
}
