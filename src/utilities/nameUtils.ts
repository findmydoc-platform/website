export const capitalizeFirstLetter = (string: string | null | undefined): string => {
  if (!string || typeof string !== 'string') return ''
  return string.charAt(0).toUpperCase() + string.slice(1)
}

export const generateFullName = (
  title: string | null | undefined,
  firstName: string | null | undefined,
  lastName: string | null | undefined,
): string => {
  const parts = [title, firstName, lastName]
    .map((value) => capitalizeFirstLetter(value?.trim()))
    .filter((value) => value.length > 0)

  return parts.join(' ')
}
