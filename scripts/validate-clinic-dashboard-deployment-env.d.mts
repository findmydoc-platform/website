export type DeploymentEnv = Readonly<Record<string, string | undefined>>

export const CLINIC_DASHBOARD_ORIGIN_BY_ENVIRONMENT: Readonly<{
  preview: 'https://clinics.preview.findmydoc.eu'
  production: 'https://clinics.findmydoc.eu'
}>

export function validateClinicDashboardDeploymentEnv(env?: DeploymentEnv): {
  environment: string
  status: 'skipped' | 'validated'
}
