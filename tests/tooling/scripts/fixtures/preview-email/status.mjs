// The serving deployment still has an empty allowlist.
globalThis.fetch = async (url, request) => {
  if (
    url !== 'https://preview.findmydoc.eu/api/internal/transactional-email/preview-recipients' ||
    request.method !== 'POST' ||
    request.headers.get('authorization') !== 'Bearer ' + 'synthetic'.repeat(5)
  )
    throw new Error()
  const { recipients, address } = JSON.parse(request.body)
  return Response.json({
    deploymentId: 'dpl_test',
    matches: recipients.length === 0,
    unresolvedLegacyCount: 0,
    activeUnresolvedLegacyCount: 0,
    ...(address ? { active: false, configured: recipients.includes(address), legacyBlocked: false } : {}),
  })
}
