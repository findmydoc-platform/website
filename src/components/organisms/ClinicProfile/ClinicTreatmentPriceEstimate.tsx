import { cn } from '@/utilities/ui'
import { useClinicProfileCopy } from './clinicProfileCopy'

export function ClinicTreatmentPriceEstimate({
  value,
  id,
  amountClassName,
}: {
  value: number
  id?: string
  amountClassName?: string
}) {
  const copy = useClinicProfileCopy()
  return (
    <div id={id} role="group" aria-label={copy.treatments.estimatedPrice} className="space-y-1.5">
      <strong className={cn('block text-sm font-semibold break-words text-secondary', amountClassName)}>
        {copy.treatmentsPrice(value)}
      </strong>
      <p className="text-xs leading-relaxed text-foreground/80 sm:text-sm">{copy.treatments.priceEstimateNote}</p>
    </div>
  )
}
