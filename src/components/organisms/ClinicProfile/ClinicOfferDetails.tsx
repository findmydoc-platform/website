import { CircleCheck } from 'lucide-react'
import type { ReactNode } from 'react'
import { Heading } from '@/components/atoms/Heading'
import type { ClinicDetailTreatment } from '@/features/clinicDetail/contracts'
import { useClinicProfileCopy } from './clinicProfileCopy'
import motion from './ClinicProfileMotion.module.css'

function OfferSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-4 border-t border-border pt-6 [overflow-wrap:anywhere]">
      <Heading as="h3" size="h5" align="left" variant="navy" className="text-lg min-[600px]:text-xl">
        {title}
      </Heading>
      {children}
    </section>
  )
}

export function ClinicOfferDetails({ details }: { details: NonNullable<ClinicDetailTreatment['offerDetails']> }) {
  const { treatments: copy } = useClinicProfileCopy()
  const planning = (['duration', 'careCoordination', 'aftercare'] as const).filter((key) => details[key])
  return (
    <>
      {details.summary ? (
        <p
          className={`${motion.quietText} text-sm leading-[1.8] [overflow-wrap:anywhere] whitespace-pre-line min-[600px]:text-base`}
        >
          {details.summary}
        </p>
      ) : null}
      {details.includedServices?.length ? (
        <OfferSection title={copy.includedServices}>
          <ul className="grid gap-4 text-[13px] leading-[1.7] min-[600px]:text-sm">
            {details.includedServices.map((text, index) => (
              <li key={index} className="flex items-start gap-3">
                <CircleCheck
                  aria-hidden="true"
                  strokeWidth={1.7}
                  className="mt-0.5 size-[18px] shrink-0 text-emerald-700"
                />
                <span>{text}</span>
              </li>
            ))}
          </ul>
        </OfferSection>
      ) : null}
      {details.processSteps?.length ? (
        <OfferSection title={copy.processSteps}>
          <ol className="grid gap-4">
            {details.processSteps.map((step, index) => (
              <li key={index} className="flex items-start gap-3.5">
                <span
                  aria-hidden="true"
                  className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary/5 text-xs font-medium text-primary-hover"
                >
                  {index + 1}
                </span>
                <p className={`${motion.quietText} text-sm leading-[1.8]`}>{step}</p>
              </li>
            ))}
          </ol>
        </OfferSection>
      ) : null}
      {planning.length || details.exclusions ? (
        <OfferSection title={copy.visitPlanning}>
          {planning.length ? (
            <dl className="divide-y divide-border text-xs leading-[1.8] min-[600px]:text-[13px]">
              {planning.map((key) => (
                <div
                  key={key}
                  className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] gap-x-[15px] py-[15px] first:pt-0 last:pb-0 min-[600px]:gap-x-6"
                >
                  <dt className={motion.quietText}>{copy[key]}</dt>
                  <dd className="font-medium whitespace-pre-line text-secondary">{details[key]}</dd>
                </div>
              ))}
            </dl>
          ) : null}
          {details.exclusions ? (
            <div className={`${motion.quietText} text-sm leading-[1.8]`}>
              <strong className="font-medium text-secondary">{copy.exclusions}</strong>
              <p className="whitespace-pre-line">{details.exclusions}</p>
            </div>
          ) : null}
        </OfferSection>
      ) : null}
    </>
  )
}
