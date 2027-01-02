export function formatDate(isoDate: string | Date, locale = 'de-DE'): string {
  const date = typeof isoDate === 'string' ? new Date(isoDate) : isoDate

  if (Number.isNaN(date.getTime())) {
    return ''
  }

  return new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(date)
}
