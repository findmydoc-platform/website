import { useClinicProfileCopy } from './clinicProfileCopy'
import { Fragment } from 'react'
import { ChevronLeft, ChevronRight, Ellipsis } from 'lucide-react'
import { Button } from '@/components/atoms/button'

type Props = {
  page: number
  pageCount: number
  label: string
  onChange: (page: number) => void
}

const pageControlClass =
  'h-11 min-w-11 gap-1.5 rounded-full px-3 font-normal text-secondary hover:bg-primary/10 motion-reduce:transition-none'

export function ClinicProfilePagination({ page, pageCount, label, onChange }: Props) {
  const copy = useClinicProfileCopy()
  if (pageCount <= 1) return null

  const pages = [...new Set([1, page - 1, page, page + 1, pageCount])]
    .filter((number) => number >= 1 && number <= pageCount)
    .sort((a, b) => a - b)

  return (
    <nav
      aria-label={label}
      className="mt-7 grid grid-cols-2 items-center gap-y-1 min-[600px]:flex min-[600px]:flex-wrap min-[600px]:justify-center min-[600px]:gap-2"
    >
      <Button
        type="button"
        variant="ghost"
        size="clear"
        aria-label={copy.directory.previousPage}
        className={`${pageControlClass} col-start-1 row-start-2 justify-self-start`}
        disabled={page === 1}
        onClick={() => onChange(page - 1)}
      >
        <ChevronLeft aria-hidden="true" className="size-[18px]" strokeWidth={1.7} />
        <span className="hidden md:inline">{copy.listing.previousPage}</span>
      </Button>
      <div className="col-span-2 row-start-1 flex flex-wrap items-center justify-center min-[600px]:gap-2">
        {pages.map((number, index) => (
          <Fragment key={copy.number(number)}>
            {index > 0 && number - (pages[index - 1] ?? number) > 1 ? (
              <Ellipsis aria-hidden="true" className="size-3.5 shrink-0 md:size-[18px]" strokeWidth={1.7} />
            ) : null}
            <Button
              type="button"
              variant={number === page ? 'secondary' : 'ghost'}
              size="clear"
              aria-label={copy.directory.page(number)}
              aria-current={number === page ? 'page' : undefined}
              className={`${pageControlClass} ${number === page ? 'border-primary text-primary' : ''}`}
              onClick={() => {
                if (number !== page) onChange(number)
              }}
            >
              {copy.number(number)}
            </Button>
          </Fragment>
        ))}
      </div>
      <Button
        type="button"
        variant="ghost"
        size="clear"
        aria-label={copy.directory.nextPage}
        className={`${pageControlClass} col-start-2 row-start-2 justify-self-end`}
        disabled={page === pageCount}
        onClick={() => onChange(page + 1)}
      >
        <span className="hidden md:inline">{copy.listing.nextPage}</span>
        <ChevronRight aria-hidden="true" className="size-[18px]" strokeWidth={1.7} />
      </Button>
    </nav>
  )
}
