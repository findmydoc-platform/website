import { copyCommitPattern, draftIdPattern } from '@/features/uiCopy/author/contract'

export const TEAM_COPY_REVIEW_HEADER = 'x-findmydoc-team-copy-review'
export const TEAM_COPY_REVIEW_ROOT = '/ui-copy-review'

export function teamCopyReviewPath(draft: string, commit: string) {
  return TEAM_COPY_REVIEW_ROOT + '/' + draft + '/' + commit
}

export function teamCopyReviewIdentity(value: string) {
  const [draft = '', commit = '', extra] = value.split('/')
  return extra === undefined && draftIdPattern.test(draft) && copyCommitPattern.test(commit) ? { draft, commit } : null
}
