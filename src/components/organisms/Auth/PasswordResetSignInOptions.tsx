import Link from '@/components/molecules/Link/NavigationLink'

const linkClassName =
  'inline-flex min-h-11 items-center rounded-sm text-sm text-primary underline underline-offset-4 hover:text-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'

export function PasswordResetSignInOptions({
  label,
  patient,
  staff,
}: {
  label: string
  patient: { href: string; label: string }
  staff: { href?: string; label: string }
}) {
  return (
    <nav aria-label={label} className="mt-4 flex flex-wrap gap-x-4 border-t border-site-divider pt-1">
      <Link href={patient.href} className={linkClassName}>
        {patient.label}
      </Link>
      {staff.href ? (
        <Link href={staff.href} className={linkClassName}>
          {staff.label}
        </Link>
      ) : (
        <span className="inline-flex min-h-11 items-center text-sm text-primary">{staff.label}</span>
      )}
    </nav>
  )
}
