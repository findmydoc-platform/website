import { clinicReviewDirectory, type ReviewRouteContext } from '@/app/(frontend)/clinics/[slug]/clinicReviewDirectory'

export async function POST(request: Request, context: ReviewRouteContext) {
  return clinicReviewDirectory(request, context, 'en')
}
