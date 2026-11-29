import { Heading } from '@/components/atoms/Heading'

export function ClinicProfileSectionHeading({ label, children }: { label: string; children: string }) {
  return (
    <>
      <p className="text-[10px] font-semibold tracking-widest text-primary uppercase">{label}</p>
      <Heading as="h2" size="h4" align="left" className="mt-2 text-[27px] leading-[1.2] text-secondary lg:text-[32px]">
        {children}
      </Heading>
    </>
  )
}
