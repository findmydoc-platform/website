// Match the Website's mailbox contract without loading application code into the operator process.
const localPart = /^[a-z0-9!#$%&'+/=_^`{|}~.-]+$/
const domainLabel = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/

export function normalizePreviewRecipients(input, mode = 'stored') {
  if (!Array.isArray(input)) throw new Error()
  const recipients = new Set()
  for (const value of input) {
    if (typeof value !== 'string') throw new Error()
    const address = value.trim().toLowerCase()
    const [local, domain, extra] = address.split('@')
    const labels = domain?.split('.')
    if (
      extra !== undefined ||
      !localPart.test(local) ||
      local.startsWith('.') ||
      local.endsWith('.') ||
      local.includes('..') ||
      !labels ||
      labels.length < 2 ||
      !labels.every((label) => domainLabel.test(label)) ||
      (mode === 'stored' && recipients.has(address))
    )
      throw new Error()
    recipients.add(address)
  }
  return [...recipients]
}

export function validatePreviewDigests(input) {
  if (
    !Array.isArray(input) ||
    new Set(input).size !== input.length ||
    !input.every((value) => typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}:[a-f0-9]{64}$/.test(value))
  )
    throw new Error()
  return input
}
