import { clinicReviewDirectory, type ReviewRouteContext } from '../clinicReviewDirectory'

export async function POST(request: Request, context: ReviewRouteContext) {
  return clinicReviewDirectory(request, context, 'de')
}
