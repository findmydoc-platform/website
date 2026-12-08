import { createLocalReq, type CollectionBeforeOperationHook, type PayloadRequest } from 'payload'
import { TransactionalEmailError } from './errors'
import { isActiveTransaction } from './transactions'

const retirementTransactions = new WeakMap<object, string | number>()

export const guardSuppressionOperation: CollectionBeforeOperationHook = async ({ req, operation }) => {
  const identity: unknown = req.context.transactionalEmailSuppression
  const transactionID = identity && typeof identity === 'object' ? retirementTransactions.get(identity) : undefined
  if (operation !== 'count' || transactionID !== (await req.transactionID) || !isActiveTransaction(req, transactionID))
    throw new TransactionalEmailError('access-denied')
}

/** Keep old suppression digests usable if the release is rolled back. */
export async function countSuppressionVersionReferences(
  req: PayloadRequest,
  environment: 'preview' | 'production',
  version: string,
) {
  const transactionID = await req.transactionID
  if (!isActiveTransaction(req, transactionID) || !/^[A-Za-z0-9_-]{1,128}$/.test(version))
    throw new TransactionalEmailError('access-denied')
  const token = Object.freeze({})
  retirementTransactions.set(token, transactionID)
  try {
    const scoped = await createLocalReq(
      { context: { transactionalEmailSuppression: token }, req: { transactionID: Promise.resolve(transactionID) } },
      req.payload,
    )
    const { totalDocs } = await req.payload.count({
      collection: 'transactionalEmailSuppressions',
      req: scoped,
      where: {
        runtimeEnvironment: { equals: environment },
        recipientDigest: { like: `${version}:%` },
      },
    })
    return totalDocs
  } finally {
    retirementTransactions.delete(token)
  }
}
