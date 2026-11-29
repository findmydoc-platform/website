import { cn } from '@/utilities/ui'
import { formatTreatmentPrice, treatmentPriceCopy } from './clinicProfileDisplay'

export function ClinicTreatmentPriceEstimate({
  value,
  locale = 'en',
  id,
  amountClassName,
}: {
  value: number
  locale?: keyof typeof treatmentPriceCopy
  id?: string
  amountClassName?: string
}) {
  return (
    <div
      id={id}
      role="group"
      aria-label={locale === 'de' ? 'Geschätzter Behandlungspreis' : 'Estimated treatment price'}
      className="space-y-1.5"
    >
      <strong className={cn('block text-sm font-semibold break-words text-secondary', amountClassName)}>
        {formatTreatmentPrice(value, locale)}
      </strong>
      <p className="text-xs leading-relaxed text-foreground/80 sm:text-sm">{treatmentPriceCopy[locale].note}</p>
    </div>
  )
}
