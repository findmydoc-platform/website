import { APIError, commitTransaction, initTransaction, killTransaction, type PayloadRequest } from 'payload'
import { requireCurrentPlatformStaff } from '@/access/requireCurrentPlatformStaff'
import { requireNotificationTransaction } from '@/collections/clinicNotifications/common'
import { guardClinicAuthorizationKeys, notificationClinicAuthorizationKey } from './authorizationBarrier'

/** Own the native clinic transaction before reading the records that a platform command will change. */
export async function runPlatformClinicWrite<Result>(
  req: PayloadRequest,
  clinicId: number | string,
  command: () => Promise<Result>,
): Promise<Result> {
  if (req.transactionID !== undefined)
    throw new APIError('A platform clinic write cannot join another transaction.', 503)
  const callerContext = req.context
  req.context = { ...callerContext }
  try {
    if (!(await initTransaction(req))) throw new APIError('A platform clinic transaction could not be started.', 503)
    const transactionID = await req.transactionID
    await guardClinicAuthorizationKeys(req, [notificationClinicAuthorizationKey(clinicId)])
    await requireCurrentPlatformStaff(req, { propagateDatabaseFailure: true })
    const result = await command()
    await requireCurrentPlatformStaff(req, { propagateDatabaseFailure: true })
    if ((await req.transactionID) !== transactionID) throw new Error('The platform clinic write lost its transaction.')
    requireNotificationTransaction(req, transactionID)
    await commitTransaction(req)
    return result
  } catch (error) {
    await killTransaction(req)
    throw error
  } finally {
    req.context = callerContext
  }
}
