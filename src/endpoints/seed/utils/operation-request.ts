import type { PayloadRequest } from 'payload'

export function cloneSeedOperationRequest(req: Partial<PayloadRequest> = {}): Partial<PayloadRequest> {
  const operationReq = {
    ...req,
    context: { ...req.context },
  }
  delete operationReq.payloadDataLoader
  return operationReq
}
