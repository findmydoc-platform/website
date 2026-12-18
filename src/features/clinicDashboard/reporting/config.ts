export type ReportingCaptureStarts = {
  clinic_profile_viewed: string | null
  clinic_search_result_viewed: string | null
}

export const REPORTING_CAPTURE_STARTS_BY_PROJECT: Readonly<
  Record<string, Readonly<ReportingCaptureStarts> | undefined>
> = {}
